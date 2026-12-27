//! Tauri commands for the overlay (spec 05 §5.4).

use tauri::AppHandle;

use crate::error::AppResult;
use crate::overlay;

#[tauri::command]
pub async fn overlay_summon(app: AppHandle) -> AppResult<()> {
    crate::telemetry::run_command("overlay_summon", async {
        // Manual summon (tray / settings test). Runs on a background thread.
        let app2 = app.clone();
        let result = tauri::async_runtime::spawn_blocking(move || overlay::summon(&app2))
            .await
            .map_err(|_| crate::error::AppError::Internal)?;
        result
    })
    .await
}

#[tauri::command]
pub async fn overlay_hide(app: AppHandle) {
    let _ = crate::telemetry::run_command("overlay_hide", async {
        overlay::hide(&app);
        Ok(())
    })
    .await;
}
