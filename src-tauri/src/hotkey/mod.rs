//! Global shortcut registration (spec 05 §3.5).
//!
//! The overlay hotkey is configurable (stored in the settings store). Default
//! is `Ctrl+Alt+\`. Re-registration unregisters the old combo first.

use tauri::AppHandle;
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutEvent, ShortcutState};

use crate::error::{AppError, AppResult};
use crate::overlay;

/// Default hotkey, kept for backward compatibility with the DropVoice build.
pub const DEFAULT_HOTKEY: &str = "Ctrl+Alt+\\";

/// Read the configured hotkey from the store, falling back to the default.
pub fn read_hotkey(app: &AppHandle) -> String {
    use tauri_plugin_store::StoreExt;
    let store = match app.store(crate::commands::settings::STORE_FILE) {
        Ok(s) => s,
        Err(_) => return DEFAULT_HOTKEY.to_string(),
    };
    store
        .get("hotkey")
        .and_then(|v| v.as_str().map(String::from))
        .unwrap_or_else(|| DEFAULT_HOTKEY.to_string())
}

/// Register `hotkey` (unregistering any previously-registered combo first).
pub fn register(app: &AppHandle, hotkey: &str) -> AppResult<()> {
    let gs = app.global_shortcut();
    // Best-effort clear of anything registered previously.
    let _ = gs.unregister_all();
    let shortcut: Shortcut = hotkey.parse().map_err(|_| AppError::ConfigInvalidHotkey {
        hotkey: hotkey.to_string(),
    })?;
    gs.register(shortcut)
        .map_err(|_| AppError::ConfigInvalidHotkey {
            hotkey: hotkey.to_string(),
        })?;
    tracing::info!(hotkey, "registered overlay hotkey");
    Ok(())
}

/// Unregister all shortcuts.
pub fn unregister(app: &AppHandle) -> AppResult<()> {
    app.global_shortcut()
        .unregister_all()
        .map_err(|_| AppError::Internal)
}

/// Handler invoked by the global-shortcut plugin for any registered combo.
/// Toggles the overlay (the unlock gate is enforced inside `overlay::toggle`).
pub fn handle_shortcut(app: &AppHandle, _shortcut: &Shortcut, event: ShortcutEvent) {
    // Only react on key press (not release).
    if matches!(event.state, ShortcutState::Pressed) {
        if let Err(e) = overlay::toggle(app) {
            tracing::warn!(error = %e.error_code(), "overlay toggle failed");
        }
    }
}
