//! Tauri commands for the vault domain (spec 03 §5.4, 07 §5.5).
//!
//! All commands return [`AppResult`]. `vault_get_password` is intentionally
//! absent: passwords only flow through `autofill_inject` (spec 06 §3.5) and
//! never reach the WebView.

use tauri::{AppHandle, Manager};

use crate::error::AppResult;
use crate::secrets::zero::Zeroizing;
use crate::vault::{
    cache, cli, emit_state_changed,
    models::{CipherSummary, VaultState, VaultStatus},
};

/// Resolve the bw.exe path. Prefers the managed config override, then
/// auto-detects (spec 03 §3.3). Shared with `commands::autofill`.
pub fn bw_path(app: &AppHandle) -> AppResult<std::path::PathBuf> {
    if let Some(cfg) = app.try_state::<std::sync::Mutex<crate::config::DeskwardenConfig>>() {
        let cfg = cfg.lock().expect("config mutex poisoned");
        if !cfg.vault.bw_path.is_empty() {
            let p = std::path::PathBuf::from(&cfg.vault.bw_path);
            if p.is_file() {
                return Ok(p);
            }
        }
    }
    cli::find_bw_program()
}

#[tauri::command]
pub async fn vault_status(app: AppHandle) -> AppResult<VaultStatus> {
    let bw = bw_path(&app)?;
    cli::status(&bw).await
}

#[tauri::command]
pub async fn vault_login(
    app: AppHandle,
    email: String,
    password: String,
    totp: Option<String>,
) -> AppResult<()> {
    let bw = bw_path(&app)?;
    let pw = Zeroizing::new(password);
    cli::login(&bw, &email, &pw, totp.as_deref()).await?;
    // Probe the actual post-login state (a fresh login lands in the "locked"
    // state until unlock) and notify the frontend.
    let new_state = match cli::status(&bw).await {
        Ok(s) => s.state,
        Err(_) => VaultState::Locked,
    };
    emit_state_changed(&app, new_state);
    Ok(())
}

#[tauri::command]
pub async fn vault_unlock(app: AppHandle, password: String) -> AppResult<()> {
    let bw = bw_path(&app)?;
    let pw = Zeroizing::new(password);
    cli::unlock(&bw, &pw).await?;
    emit_state_changed(&app, VaultState::Unlocked);
    // Warm up the cache in the background (spec 07 §3.2). Best-effort.
    let bw_clone = bw.clone();
    tauri::async_runtime::spawn(async move {
        if let Err(e) = cache::warmup_after_unlock(&bw_clone).await {
            tracing::warn!(error = %e, "background warmup failed");
        }
    });
    Ok(())
}

#[tauri::command]
pub async fn vault_lock(app: AppHandle) -> AppResult<()> {
    let bw = bw_path(&app)?;
    cli::lock(&bw).await?;
    cache::clear();
    emit_state_changed(&app, VaultState::Locked);
    Ok(())
}

#[tauri::command]
pub async fn vault_logout(app: AppHandle) -> AppResult<()> {
    let bw = bw_path(&app)?;
    cli::logout(&bw).await?;
    cache::clear();
    emit_state_changed(&app, VaultState::Unauthenticated);
    Ok(())
}

#[tauri::command]
pub async fn vault_sync(app: AppHandle) -> AppResult<()> {
    let bw = bw_path(&app)?;
    cache::clear();
    cli::sync(&bw).await?;
    // Refresh the cache eagerly.
    cache::warmup_after_unlock(&bw).await?;
    Ok(())
}

#[tauri::command]
pub async fn vault_list_items(app: AppHandle) -> AppResult<Vec<CipherSummary>> {
    // The overlay is only ever shown when the session is set (the summon flow
    // enforces that gate), but its hidden webview runs this query at startup.
    // Serve an empty list instead of failing so a locked vault never spawns
    // bw.exe or surfaces an error toast from an invisible window; the
    // `overlay:opened` event refetches on every summon (spec 07 §3.6).
    if !crate::vault::session::is_set() {
        return Ok(Vec::new());
    }
    let start = std::time::Instant::now();
    crate::telemetry::metrics::incr_vault_list_total();
    // Cache hit (within TTL) → instant return.
    if let Some(cached) = cache::get()? {
        crate::telemetry::metrics::incr_vault_list_cache_hits();
        crate::telemetry::metrics::record_vault_list_duration(start.elapsed().as_millis() as u64);
        return Ok(cached);
    }
    let bw = bw_path(&app)?;
    let items = cli::list_items(&bw).await?;
    let summaries: Vec<CipherSummary> = items.into_iter().map(|c| c.into_summary()).collect();
    cache::set(summaries.clone());
    crate::telemetry::metrics::record_vault_list_duration(start.elapsed().as_millis() as u64);
    Ok(summaries)
}
