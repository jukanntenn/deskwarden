//! Tauri command for autofill (spec 06 §5.4).
//!
//! `autofill_inject` takes only `item_id` + `action` from the frontend — the
//! password is resolved in Rust and never returned to the WebView.

use tauri::AppHandle;

use crate::autofill::{inject_action, AutofillAction};
use crate::commands::vault::bw_path as resolve_bw_path;
use crate::error::AppResult;

#[tauri::command]
pub async fn autofill_inject(
    app: AppHandle,
    item_id: String,
    action: AutofillAction,
) -> AppResult<()> {
    crate::telemetry::run_command("autofill_inject", async {
        let bw = resolve_bw_path(&app)?;
        inject_action(&app, &bw, &item_id, action).await
    })
    .await
}
