//! Deskwarden — Bitwarden quick-fill menu (Tauri 2 backend).
//!
//! Modules are organized by Bitwarden domain (`vault`, `secrets`, `autofill`,
//! `overlay`, `hotkey`, `tray`, `config`, `telemetry`, `commands`). See
//! `specs/deskwarden/` for the authoritative design.
//!
//! Startup sequence (spec 15 §3.1):
//! 1. Load + migrate + validate config (`DeskwardenConfig::load` does all
//!    three; logging needs the resolved log dir first).
//! 2. Create the log dir, then `init_logging` + expired-log cleanup.
//! 3. hardening (feature gate, default no-op).
//! 4. Expose config as managed state.
//! 5. Register global hotkey (read from the store; default Ctrl+Alt+\).
//! 6. Build the tray (i18n labels).
//! 7. Background: probe `bw status` and warm the vault cache if unlocked.
//!
//! Plugins are registered on the Builder before `.setup`.

pub mod autofill;
pub mod commands;
pub mod config;
pub mod error;
pub mod hardening;
pub mod hotkey;
pub mod i18n;
pub mod overlay;
pub mod secrets;
pub mod telemetry;
pub mod tray;
pub mod vault;
pub mod win;

use std::sync::Mutex;

use tauri::{Manager, WindowEvent};

use config::DeskwardenConfig;

/// Entry point. Wires plugins, setup, tray, and the invoke handler.
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(crate::hotkey::handle_shortcut)
                .build(),
        )
        .plugin(tauri_plugin_store::Builder::default().build())
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            None,
        ))
        .plugin(tauri_plugin_updater::Builder::new().build())
        .setup(|app| {
            // 1. Config first. `load()` migrates + validates internally, so we
            //    do NOT repeat those steps here (an earlier version did, which
            //    ran migration twice — harmless but redundant).
            let config = DeskwardenConfig::load()?;
            let log_dir = config.log_dir_absolute()?;
            std::fs::create_dir_all(&log_dir).ok();

            // 1b. The CA bundle every `bw` spawn trusts (self-hosted servers
            //     on a private CA). Resolved once here; `config_reload`
            //     refreshes it.
            vault::cli::set_ca_cert(config.effective_ca_cert_path());
            if let Some(ca) = vault::cli::ca_cert() {
                tracing::info!(ca = %ca.display(), "extra CA bundle for bw enabled");
            }

            // 2. Logging.
            telemetry::init_logging(&config.telemetry, &log_dir);

            // The first line of every log file: what ran, where it writes,
            // and which config it loaded. Without it a log file found on a
            // user's machine cannot be tied to a build or a configuration.
            tracing::info!(
                event = "app.start",
                version = env!("CARGO_PKG_VERSION"),
                pid = std::process::id(),
                log_dir = %log_dir.display(),
                log_level = %config.telemetry.log_level,
                config_path = %DeskwardenConfig::config_path()
                    .map(|p| p.display().to_string())
                    .unwrap_or_else(|_| "<unavailable>".to_string()),
                key_present = vault::session::is_set(),
                "deskwarden started"
            );

            // Best-effort expired-log cleanup at startup.
            telemetry::cleanup::run(&log_dir, config.telemetry.log_retention_days);

            // 3. Hardening (feature gate, default off).
            hardening::init();

            // Expose the config to commands via managed state.
            app.manage(Mutex::new(config));

            // 4-5. Hotkey (from store, default Ctrl+Alt+\).
            let hotkey = hotkey::read_hotkey(app.handle());
            if let Err(e) = hotkey::register(app.handle(), &hotkey) {
                tracing::warn!(error = %e.error_code(), hotkey = %hotkey, "hotkey register failed");
            }

            // 6. Tray.
            if let Err(e) = tray::build(app.handle()) {
                tracing::warn!(error = %e.error_code(), "tray build failed");
            }

            // 8. If the vault is already unlocked (bw persisted a session-less
            //    unlock is impossible without BW_SESSION, so this branch is
            //    normally a no-op until the user logs in — but we still probe
            //    status to seed the frontend). Warm-up runs in the background.
            let app_handle = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                if let Ok(bw) = commands::vault::bw_path(&app_handle) {
                    tracing::info!(
                        event = "bw.path",
                        path = %bw.display(),
                        "bw.exe path resolved"
                    );
                    match vault::cli::status(&bw).await {
                        Ok(status) if status.state == vault::models::VaultState::Unlocked => {
                            if let Err(e) = vault::cache::refresh(&bw).await {
                                tracing::warn!(error = %e.error_code(), "startup warmup failed");
                            }
                            commands::vault::spawn_refresher(&app_handle);
                        }
                        Ok(status) => {
                            tracing::info!(state = ?status.state, "vault initial state");
                        }
                        Err(e) => {
                            tracing::warn!(error = %e.error_code(), "startup status probe failed");
                        }
                    }
                }
            });

            Ok(())
        })
        .on_window_event(|window, event| {
            // Hide-on-close for the main window (keep process alive via tray).
            if let WindowEvent::CloseRequested { api, .. } = event {
                if window.label() == crate::overlay::MAIN_LABEL {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
            // Overlay loses focus → hide (spec 05 §3.4).
            if let WindowEvent::Focused(false) = event {
                if window.label() == crate::overlay::OVERLAY_LABEL {
                    if crate::overlay::in_summon_grace() {
                        // Transient focus change inside the freshly summoned
                        // overlay (window ↔ webview ↔ search input): do not
                        // close it yet, but make sure it really owns the
                        // focus once the grace period is over.
                        tracing::info!("overlay focus loss ignored inside summon grace");
                        crate::overlay::hide_if_unfocused_after_grace(window.clone());
                    } else {
                        let _ = window.hide();
                    }
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            commands::vault::vault_status,
            commands::vault::vault_diagnose,
            commands::vault::vault_set_server,
            commands::vault::vault_probe_server,
            commands::vault::vault_login,
            commands::vault::vault_unlock,
            commands::vault::vault_lock,
            commands::vault::vault_logout,
            commands::vault::vault_sync,
            commands::vault::vault_list_items,
            commands::overlay::overlay_summon,
            commands::overlay::overlay_hide,
            commands::autofill::autofill_inject,
            commands::settings::settings_get,
            commands::settings::settings_update,
            commands::settings::config_reload,
            commands::updater::updater_check,
            commands::updater::updater_install,
            commands::updater::updater_relaunch,
            commands::updater::app_version,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
