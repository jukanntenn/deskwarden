//! Tauri commands for the vault domain (spec 03 §5.4, 07 §5.5).
//!
//! All commands return [`AppResult`]. `vault_get_password` is intentionally
//! absent: passwords only flow through `autofill_inject` (spec 06 §3.5) and
//! never reach the WebView.

use tauri::{AppHandle, Manager};

use crate::error::{AppError, AppResult};
use crate::secrets::zero::Zeroizing;
use crate::vault::{
    cache, cli, diagnose, emit_state_changed,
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

/// Fetch the vault summaries and refresh the cache.
///
/// Thin wrapper so the command layer does not repeat the `bw` path lookup.
async fn refresh_cache(app: &AppHandle) -> AppResult<Vec<CipherSummary>> {
    let bw = bw_path(app)?;
    cache::refresh(&bw).await
}

/// Keep the cache warm while the vault is unlocked.
///
/// `bw sync` + `bw list items` cost several seconds, so the refresh runs in
/// the background and the overlay keeps serving the cached list meanwhile
/// (stale-while-revalidate). Started at most once per process.
pub fn spawn_refresher(app: &AppHandle) {
    if !cache::claim_refresher_slot() {
        return;
    }
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        loop {
            tokio::time::sleep(cache::REFRESH_CHECK_INTERVAL).await;
            if !crate::vault::session::is_set() {
                continue;
            }
            if cache::is_fresh() {
                continue;
            }
            if let Err(e) = refresh_cache(&app).await {
                tracing::warn!(error = %e, "background vault refresh failed");
            }
        }
    });
}

#[tauri::command]
pub async fn vault_status(app: AppHandle) -> AppResult<VaultStatus> {
    crate::telemetry::run_command("vault_status", async {
        let bw = bw_path(&app)?;
        cli::status(&bw).await
    })
    .await
}

/// Environment report for the login screen: which `bw` was found, which
/// server it talks to, whether that server answers, whether its certificate
/// is trusted and how far its clock is from this machine.
#[tauri::command]
pub async fn vault_diagnose(
    state: tauri::State<'_, std::sync::Mutex<crate::config::DeskwardenConfig>>,
) -> AppResult<diagnose::VaultDiagnostics> {
    let (bw_override, ca) = {
        let cfg = state.lock().expect("config mutex poisoned");
        let bw_override =
            (!cfg.vault.bw_path.is_empty()).then(|| std::path::PathBuf::from(&cfg.vault.bw_path));
        (bw_override, cfg.effective_ca_cert_path())
    };
    Ok(diagnose::diagnose(bw_override, ca).await)
}

/// Point the CLI at a server (`bw config server <url>`): the in-app way to
/// fix a profile that was never configured (cloud default) or configured
/// with the wrong URL. Returns the status after the switch so the caller can
/// re-render without a second round trip. Refused with
/// `VAULT_SERVER_CHANGE_NEEDS_LOGOUT` while an account is still logged in.
#[tauri::command]
pub async fn vault_set_server(app: AppHandle, url: String) -> AppResult<VaultStatus> {
    let url = normalize_server_url(&url)?;
    let bw = bw_path(&app)?;
    cli::config_server(&bw, &url).await?;
    cli::status(&bw).await
}

/// Validate a user-entered server URL: http(s) only, a host, no trailing
/// slash, no path/query (the CLI concatenates `/api/...` itself).
fn normalize_server_url(raw: &str) -> AppResult<String> {
    let trimmed = raw.trim();
    let parsed = reqwest::Url::parse(trimmed).map_err(|_| AppError::ConfigInvalidServerUrl {
        url: trimmed.to_string(),
    })?;
    if !matches!(parsed.scheme(), "http" | "https") || parsed.host_str().is_none() {
        return Err(AppError::ConfigInvalidServerUrl {
            url: trimmed.to_string(),
        });
    }
    let mut url = parsed;
    url.set_path("");
    url.set_query(None);
    url.set_fragment(None);
    Ok(url.as_str().trim_end_matches('/').to_string())
}

/// Probe a candidate server URL without saving it (`<url>/api/config`).
///
/// Lets the login screen show "server reachable · 20 ms" while the user types
/// a self-hosted address, before committing it to the CLI profile. The URL is
/// validated with the same rules as [`vault_set_server`]; the probe carries no
/// credentials and hits only the public config endpoint.
#[tauri::command]
pub async fn vault_probe_server(
    state: tauri::State<'_, std::sync::Mutex<crate::config::DeskwardenConfig>>,
    url: String,
) -> AppResult<diagnose::ServerProbe> {
    let url = normalize_server_url(&url)?;
    let ca = {
        let cfg = state.lock().expect("config mutex poisoned");
        cfg.effective_ca_cert_path()
    };
    Ok(diagnose::probe_server(&url, ca.as_deref()).await)
}

/// Log in, optionally answering a two-step challenge.
///
/// `method` selects the two-step provider (0 = Authenticator/TOTP,
/// 1 = Email, 2 = Duo, 3 = YubiKey) and `code` carries the code the user
/// produced. Both are forwarded to `bw login` verbatim (spec 03 §3.5).
///
/// A pending challenge is reported as the structured
/// `AppError::VaultTwoFactorRequired` error, whose context carries the
/// provider list the frontend renders (spec 08 §3.3); a method the account
/// does not use comes back as `VaultTwoFactorMethodUnavailable`. Requesting
/// an email code is *not* an error: it returns `LoginOutcome::TwoFactorCodeSent`
/// so the UI can state it explicitly.
#[tauri::command]
pub async fn vault_login(
    app: AppHandle,
    email: String,
    password: String,
    method: Option<u8>,
    code: Option<String>,
) -> AppResult<cli::LoginOutcome> {
    crate::telemetry::run_command("vault_login", async {
        let bw = bw_path(&app)?;
        let pw = Zeroizing::new(password);
        let outcome = match cli::login(&bw, &email, &pw, method, code.as_deref()).await {
            Ok(outcome) => outcome,
            Err(AppError::VaultAuthFailed) => {
                // `bw login` reports "invalid credentials" both for a wrong
                // password and for an unconfigured profile that silently
                // targeted Bitwarden cloud. Ask `bw status` which one it is.
                let status = cli::status(&bw).await.ok();
                return Err(cli::refine_login_error(
                    AppError::VaultAuthFailed,
                    status.as_ref(),
                ));
            }
            Err(e) => return Err(e),
        };

        match outcome {
            cli::LoginOutcome::LoggedIn => {
                // A successful login hands Deskwarden the session key
                // (`data.raw`), so the app is unlocked from here on. The CLI's
                // own `bw status` is NOT a valid probe for this: the CLI is
                // stateless by design and keeps reporting "locked" until a
                // caller passes the session key back through `BW_SESSION`
                // (live probe 2026-12-26, `bw 2026.7.0`) — trusting it would
                // throw away the session we just obtained and ask for the
                // master password a second time.
                if let Err(e) = cache::refresh(&bw).await {
                    tracing::warn!(error = %e, "vault warmup after login failed");
                }
                emit_state_changed(&app, VaultState::Unlocked);
                spawn_refresher(&app);
                Ok(cli::LoginOutcome::LoggedIn)
            }
            // Requesting an email code is not an error: the user still has to
            // type the code, so the UI states that it was requested.
            cli::LoginOutcome::TwoFactorCodeSent { method } => {
                Ok(cli::LoginOutcome::TwoFactorCodeSent { method })
            }
        }
    })
    .await
}

#[tauri::command]
pub async fn vault_unlock(app: AppHandle, password: String) -> AppResult<()> {
    crate::telemetry::run_command("vault_unlock", async {
        let bw = bw_path(&app)?;
        let pw = Zeroizing::new(password);
        cli::unlock(&bw, &pw).await?;
        // Warm the cache BEFORE reporting the unlocked state. The overlay's hot
        // path reads the cache, and a cold cache would make the first summon pay
        // the full `bw sync` + `bw list items` cost (8+ s measured). The user
        // waits on the unlock screen during this (spec 07 §3.2).
        if let Err(e) = cache::refresh(&bw).await {
            tracing::warn!(error = %e, "vault warmup after unlock failed");
        }
        emit_state_changed(&app, VaultState::Unlocked);
        spawn_refresher(&app);
        Ok(())
    })
    .await
}

#[tauri::command]
pub async fn vault_lock(app: AppHandle) -> AppResult<()> {
    crate::telemetry::run_command("vault_lock", async {
        let bw = bw_path(&app)?;
        cli::lock(&bw).await?;
        cache::clear();
        emit_state_changed(&app, VaultState::Locked);
        Ok(())
    })
    .await
}

#[tauri::command]
pub async fn vault_logout(app: AppHandle) -> AppResult<()> {
    crate::telemetry::run_command("vault_logout", async {
        let bw = bw_path(&app)?;
        cli::logout(&bw).await?;
        cache::clear();
        emit_state_changed(&app, VaultState::Unauthenticated);
        Ok(())
    })
    .await
}

#[tauri::command]
pub async fn vault_sync(app: AppHandle) -> AppResult<()> {
    crate::telemetry::run_command("vault_sync", async {
        cache::clear();
        // `refresh` syncs and re-lists, so the cache reflects the server again.
        refresh_cache(&app).await?;
        Ok(())
    })
    .await
}

#[tauri::command]
pub async fn vault_list_items(app: AppHandle) -> AppResult<Vec<CipherSummary>> {
    crate::telemetry::run_command("vault_list_items", async {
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

        // Hot path: the cache already holds the summaries → return them without
        // spawning `bw` (spec 07 §3.2). Entries are served even when they are
        // stale (stale-while-revalidate): a `bw` spawn costs 3-6 s and must
        // never block the overlay.
        if let Some(cached) = cache::get()? {
            crate::telemetry::metrics::incr_vault_list_cache_hits();
            let elapsed = start.elapsed().as_millis() as u64;
            crate::telemetry::metrics::record_vault_list_duration(elapsed);
            tracing::info!(
                duration_ms = elapsed,
                items = cached.len(),
                fresh = cache::is_fresh(),
                "vault list served from cache"
            );

            if !cache::is_fresh() {
                // Refresh in the background; the overlay keeps the stale list.
                let app2 = app.clone();
                tauri::async_runtime::spawn(async move {
                    if let Err(e) = refresh_cache(&app2).await {
                        tracing::warn!(error = %e, "background vault refresh failed");
                    }
                });
            }
            return Ok(cached);
        }

        // Cold path: nothing cached yet (first unlock whose warmup failed, or a
        // vault that is genuinely empty). A spawn is unavoidable here, so block
        // for it — the overlay shows a loading state meanwhile.
        let summaries = refresh_cache(&app).await?;
        crate::telemetry::metrics::record_vault_list_duration(start.elapsed().as_millis() as u64);
        Ok(summaries)
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalize_server_url_keeps_only_the_origin() {
        assert_eq!(
            normalize_server_url("https://vault.example.com/").unwrap(),
            "https://vault.example.com"
        );
        assert_eq!(
            normalize_server_url("  https://vault.example.com:8443/path?x=1#frag ").unwrap(),
            "https://vault.example.com:8443"
        );
        assert_eq!(
            normalize_server_url("http://localhost:8080").unwrap(),
            "http://localhost:8080"
        );
        // The URL parser drops the default port for the scheme.
        assert_eq!(
            normalize_server_url("http://localhost:80").unwrap(),
            "http://localhost"
        );
    }

    #[test]
    fn normalize_server_url_rejects_non_http_and_malformed_input() {
        for raw in [
            "",
            "   ",
            "not a url",
            "ftp://vault.example.com",
            "https://",
        ] {
            let err = normalize_server_url(raw).unwrap_err();
            assert_eq!(
                err.error_code(),
                "CONFIG_INVALID_SERVER_URL",
                "{raw:?} must be rejected"
            );
        }
    }
}
