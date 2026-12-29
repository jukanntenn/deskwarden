//! Cipher domain (spec 03, 07).

pub mod cache;
pub mod cli;
pub mod diagnose;
pub mod models;
pub mod session;

use tauri::{AppHandle, Emitter};

use crate::telemetry::metrics;

use models::VaultState;

/// Emit a `vault:state-changed` event carrying the new [`VaultState`] and bump
/// the state-transition counter (spec 04 §5.2 / spec 07 §5.6).
///
/// The frontend subscribes to this event (no polling) and re-routes the main
/// window between login / unlock / settings views. Both the Tauri command
/// layer and the tray call this after a successful state transition so the
/// UI stays in sync regardless of where the transition originated.
pub fn emit_state_changed(app: &AppHandle, state: VaultState) {
    metrics::incr_vault_state_transitions();
    if let Err(e) = app.emit("vault:state-changed", &state) {
        tracing::warn!(error = ?e, "emit vault:state-changed failed");
    }
}
