//! Updater commands (spec 12 §5.2).
//!
//! Wraps `tauri-plugin-updater`. The actual endpoint / pubkey live in
//! `tauri.conf.json` (`plugins.updater`). These commands check, install, and
//! relaunch. First version: updater is wired but no custom endpoint — uses
//! GitHub Releases `latest.json`.

use serde::Serialize;

use crate::error::{AppError, AppResult};

/// Minimal update descriptor returned to the frontend.
#[derive(Debug, Serialize)]
pub struct UpdateInfo {
    pub version: String,
    pub current_version: String,
    pub body: String,
    pub date: Option<String>,
}

#[tauri::command]
pub async fn updater_check(app: tauri::AppHandle) -> AppResult<Option<UpdateInfo>> {
    use tauri_plugin_updater::UpdaterExt;
    let updater = app.updater().map_err(|_| AppError::Internal)?;
    match updater.check().await.map_err(|_| AppError::Internal)? {
        Some(update) => Ok(Some(UpdateInfo {
            version: update.version.clone(),
            current_version: update.current_version.clone(),
            body: update.body.clone().unwrap_or_default(),
            date: update.date.map(|d| d.to_string()),
        })),
        None => Ok(None),
    }
}

#[tauri::command]
pub async fn updater_install(app: tauri::AppHandle) -> AppResult<()> {
    use tauri_plugin_updater::UpdaterExt;
    let updater = app.updater().map_err(|_| AppError::Internal)?;
    let update = updater
        .check()
        .await
        .map_err(|_| AppError::Internal)?
        .ok_or(AppError::Internal)?;
    update
        .download_and_install(|_, _| {}, || {})
        .await
        .map_err(|_| AppError::Internal)?;
    Ok(())
}

#[tauri::command]
pub async fn updater_relaunch(app: tauri::AppHandle) -> AppResult<()> {
    // `restart()` diverges (-> !), coercing to AppResult<()>.
    app.restart()
}
