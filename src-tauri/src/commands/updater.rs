//! Updater commands (spec 12 §5.2).
//!
//! Wraps `tauri-plugin-updater`. The actual endpoint / pubkey live in
//! `tauri.conf.json` (`plugins.updater`).
//!
//! Error handling follows the Spacedrive pattern: a missing or unparseable
//! release feed is "no update" (info-level log, returns `None` to the
//! frontend), not a hard error. Network failures and signature mismatches
//! are real failures (warn-level log, returns `Err`).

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

/// Whether a failed check only means the feed offers nothing for this build.
///
/// The plugin reports a 404 or other non-success response as
/// `ReleaseNotFound`, a body that is not a release as `Serialization`, a
/// `Semver` error, or a reqwest decode error, and a feed without this
/// platform as `TargetNotFound`.
fn is_no_update(error: &tauri_plugin_updater::Error) -> bool {
    use tauri_plugin_updater::Error;
    match error {
        Error::ReleaseNotFound
        | Error::Serialization(_)
        | Error::Semver(_)
        | Error::TargetNotFound(_) => true,
        Error::Reqwest(error) => error.is_decode(),
        _ => false,
    }
}

/// Check for an available update. Returns `None` when the feed offers
/// nothing for this build (pre-release, missing latest.json, etc.).
/// Returns `Err` only for genuine failures (network, signature).
#[tauri::command]
pub async fn updater_check(app: tauri::AppHandle) -> AppResult<Option<UpdateInfo>> {
    crate::telemetry::run_command("updater_check", async {
        use tauri_plugin_updater::UpdaterExt;
        let updater = app.updater().map_err(|_| AppError::Internal)?;
        match updater.check().await {
            Ok(Some(update)) => Ok(Some(UpdateInfo {
                version: update.version.clone(),
                current_version: update.current_version.clone(),
                body: update.body.clone().unwrap_or_default(),
                date: update.date.map(|d| d.to_string()),
            })),
            Ok(None) => Ok(None),
            Err(error) if is_no_update(&error) => {
                tracing::info!(error = %error, "No update: the release feed offers nothing for this build");
                Ok(None)
            }
            Err(error) => {
                tracing::warn!(error = %error, "Update check failed");
                Err(AppError::Internal)
            }
        }
    })
    .await
}

/// Download and install the available update, then relaunch.
///
/// Reports download progress via a Tauri Channel so the frontend can
/// show a progress bar (Spacedrive pattern).
#[tauri::command]
pub async fn updater_install(
    app: tauri::AppHandle,
    version: String,
    on_progress: tauri::ipc::Channel<Option<u32>>,
) -> AppResult<()> {
    crate::telemetry::run_command("updater_install", async {
        use tauri_plugin_updater::UpdaterExt;
        let updater = app.updater().map_err(|_| AppError::Internal)?;
        let update = updater
            .check()
            .await
            .map_err(|_| AppError::Internal)?
            .ok_or(AppError::Internal)?;

        if update.version != version {
            return Err(AppError::Internal);
        }

        let mut downloaded: u64 = 0;
        update
            .download_and_install(
                |chunk, total| {
                    downloaded += chunk as u64;
                    let percent = total
                        .filter(|total| *total > 0)
                        .map(|total| (downloaded * 100 / total) as u32);
                    let _ = on_progress.send(percent);
                },
                || {},
            )
            .await
            .map_err(|_| AppError::Internal)?;
        Ok(())
    })
    .await
}

/// Restart the app after an update install.
#[tauri::command]
pub async fn updater_relaunch(app: tauri::AppHandle) -> AppResult<()> {
    // The relaunch never returns, so it cannot be wrapped in the usual
    // command runner; log the terminal event instead.
    tracing::info!(
        event = "cmd.finish",
        command = "updater_relaunch",
        outcome = "ok",
        "relaunch requested"
    );
    // `restart()` diverges (-> !), coercing to AppResult<()>.
    app.restart()
}

/// Return the app version (used by the About dialog).
#[tauri::command]
pub async fn app_version(app: tauri::AppHandle) -> AppResult<String> {
    Ok(app.package_info().version.to_string())
}
