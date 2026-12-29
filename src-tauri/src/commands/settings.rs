//! Tauri commands for the dynamic settings layer (spec 09 §5.4, 02 §3.6).
//!
//! These read/write the `tauri-plugin-store` JSON store
//! (`deskwarden-settings.json`). The store plugin must be registered in
//! `lib.rs` (batch 11); these commands compile independently of that.

use serde::{Deserialize, Serialize};
use tauri::State;
use tauri_plugin_global_shortcut::Shortcut;
use tauri_plugin_store::StoreExt;

use crate::error::{AppError, AppResult};

/// Name of the store file (under `%APPDATA%\deskwarden\`).
pub const STORE_FILE: &str = "deskwarden-settings.json";

/// All dynamic user preferences (spec 09 §5.2). Every field is `Option` so a
/// [`SettingsPatch`] can express a partial update without overwriting
/// untouched keys. When read back, missing keys take a default.
#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct Settings {
    pub theme: Option<String>,                   // "light" | "dark" | "system"
    pub language: Option<String>,                // "en" | "zh"
    pub hotkey: Option<String>,                  // e.g. "Ctrl+Alt+\\"
    pub autofill_default_action: Option<String>, // "username" | "password" | "username_then_password"
    pub auto_lock: Option<String>,               // overrides TOML `default_auto_lock`
    pub last_email: Option<String>,              // low-sensitivity, pre-fills login
    pub overlay_width: Option<u32>,
    pub overlay_height: Option<u32>,
}

/// A partial update to [`Settings`]: only the provided keys are written.
pub type SettingsPatch = Settings;

/// Allowed values for validation (spec 09 §3.5).
const THEMES: &[&str] = &["light", "dark", "system"];
const LANGUAGES: &[&str] = &["en", "zh"];
const AUTO_LOCKS: &[&str] = &["on_app_exit", "on_idle", "never"];
const ACTIONS: &[&str] = &["username", "password", "username_then_password"];

fn validate(key: &str, value: &str, allowed: &[&str]) -> Result<(), AppError> {
    if allowed.contains(&value) {
        Ok(())
    } else {
        Err(AppError::ConfigInvalidHotkey {
            // Reusing the generic invalid-config path; the frontend maps by code.
            hotkey: format!("{key}={value}"),
        })
    }
}

/// Read the full current settings, applying defaults for missing keys.
#[tauri::command]
pub async fn settings_get(app: tauri::AppHandle) -> AppResult<Settings> {
    crate::telemetry::run_command("settings_get", async {
        let store = app
            .store(STORE_FILE)
            .map_err(|_| AppError::ConfigSaveFailed)?;
        Ok(Settings {
            theme: store
                .get("theme")
                .and_then(|v| v.as_str().map(String::from)),
            language: store
                .get("language")
                .and_then(|v| v.as_str().map(String::from)),
            // Always report the hotkey that is actually in force, so the
            // settings form shows the registered combo instead of an empty
            // field when the user never changed it (spec 09 §5.2).
            hotkey: Some({
                let stored = store
                    .get("hotkey")
                    .and_then(|v| v.as_str().map(String::from));
                crate::hotkey::effective_hotkey(stored.as_deref())
            }),
            autofill_default_action: store
                .get("autofill_default_action")
                .and_then(|v| v.as_str().map(String::from)),
            auto_lock: store
                .get("auto_lock")
                .and_then(|v| v.as_str().map(String::from)),
            last_email: store
                .get("last_email")
                .and_then(|v| v.as_str().map(String::from)),
            overlay_width: store.get("overlay_width").and_then(|v| {
                v.as_str()
                    .and_then(|s| s.parse().ok())
                    .or(v.as_u64().map(|n| n as u32))
            }),
            overlay_height: store.get("overlay_height").and_then(|v| {
                v.as_str()
                    .and_then(|s| s.parse().ok())
                    .or(v.as_u64().map(|n| n as u32))
            }),
        })
    })
    .await
}

/// Apply a partial update. Only non-`None` fields are written; the rest are
/// left untouched. Validates theme/language/auto_lock/action before writing.
#[tauri::command]
pub async fn settings_update(app: tauri::AppHandle, patch: SettingsPatch) -> AppResult<()> {
    crate::telemetry::run_command("settings_update", async {
        if let Some(ref theme) = patch.theme {
            validate("theme", theme, THEMES)?;
        }
        if let Some(ref language) = patch.language {
            validate("language", language, LANGUAGES)?;
        }
        if let Some(ref auto_lock) = patch.auto_lock {
            validate("auto_lock", auto_lock, AUTO_LOCKS)?;
        }
        if let Some(ref action) = patch.autofill_default_action {
            validate("autofill_default_action", action, ACTIONS)?;
        }
        // Validate the hotkey parses as a real shortcut before persisting it, so a
        // malformed value is rejected at write time rather than surfacing later
        // when `hotkey::register` fails to re-register.
        if let Some(ref hotkey) = patch.hotkey {
            if hotkey.parse::<Shortcut>().is_err() {
                return Err(AppError::ConfigInvalidHotkey {
                    hotkey: hotkey.clone(),
                });
            }
        }

        let store = app
            .store(STORE_FILE)
            .map_err(|_| AppError::ConfigSaveFailed)?;
        if let Some(theme) = patch.theme {
            store.set("theme", theme);
        }
        if let Some(language) = patch.language {
            store.set("language", language);
        }
        if let Some(ref hotkey) = patch.hotkey {
            store.set("hotkey", hotkey.clone());
        }
        if let Some(action) = patch.autofill_default_action {
            store.set("autofill_default_action", action);
        }
        if let Some(auto_lock) = patch.auto_lock {
            store.set("auto_lock", auto_lock);
        }
        if let Some(email) = patch.last_email {
            store.set("last_email", email);
        }
        if let Some(w) = patch.overlay_width {
            store.set("overlay_width", w);
        }
        if let Some(h) = patch.overlay_height {
            store.set("overlay_height", h);
        }
        store.save().map_err(|_| AppError::ConfigSaveFailed)?;

        // If the hotkey changed, re-register it immediately so the new combo takes
        // effect without an app restart (spec 05 §3.5). `register` unregisters
        // the old combo first; a failure is logged but does not fail the whole
        // save (the value is persisted, and retry happens on next change/restart).
        if let Some(ref hotkey) = patch.hotkey {
            if let Err(e) = crate::hotkey::register(&app, hotkey) {
                tracing::warn!(error = %e.error_code(), hotkey, "re-register hotkey failed");
            }
        }

        Ok(())
    })
    .await
}

/// Re-read the TOML config from disk and replace the managed in-memory copy.
/// Useful after a user hand-edits the file (spec 09 §5.4).
#[tauri::command]
pub async fn config_reload(
    state: State<'_, std::sync::Mutex<crate::config::DeskwardenConfig>>,
) -> AppResult<()> {
    crate::telemetry::run_command("config_reload", async {
        let new_config = crate::config::DeskwardenConfig::load()?;
        let ca = new_config.effective_ca_cert_path();
        let mut guard = state.lock().expect("config mutex poisoned");
        *guard = new_config;
        drop(guard);
        // The CA bundle is read on every spawn path, so a reload picks the new
        // one up without a restart.
        crate::vault::cli::set_ca_cert(ca);
        tracing::info!("config reloaded from disk");
        Ok(())
    })
    .await
}
