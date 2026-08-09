//! Tauri commands for the overlay (spec 05 §5.4).

use tauri::AppHandle;

use crate::error::AppResult;
use crate::overlay;

#[tauri::command]
pub async fn overlay_summon(app: AppHandle) -> AppResult<()> {
    // Manual summon (tray / settings test). Runs on a background thread.
    let app2 = app.clone();
    tauri::async_runtime::spawn_blocking(move || overlay::summon(&app2))
        .await
        .map_err(|_| crate::error::AppError::Internal)?
}

#[tauri::command]
pub async fn overlay_hide(app: AppHandle) {
    overlay::hide(&app);
}
