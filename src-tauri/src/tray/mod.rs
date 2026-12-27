//! System tray icon + i18n menu (spec 10 §5.3, 14 §3.4).
//!
//! Left-click shows the main window; right-click opens the context menu
//! (Show / Lock / Log out / Quit). Menu labels are localized via
//! [`crate::i18n`]. Lock / logout spawn the corresponding `bw` commands.

use tauri::{
    menu::{Menu, MenuEvent, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Manager, Wry,
};

use crate::error::AppResult;
use crate::i18n::{load_translations, resolve_language};
use crate::overlay::MAIN_LABEL;
use crate::vault::{emit_state_changed, models::VaultState};

/// Menu item IDs (stable, language-independent).
const ID_SHOW: &str = "show";
const ID_LOCK: &str = "lock";
const ID_LOGOUT: &str = "logout";
const ID_QUIT: &str = "quit";

/// Build and install the tray icon. Should be called once during app setup.
pub fn build(app: &AppHandle) -> AppResult<()> {
    let lang = resolve_language(None);
    let t = load_translations(&lang);

    let show = MenuItem::with_id(app, ID_SHOW, &t.tray.show, true, None::<&str>)?;
    let lock = MenuItem::with_id(app, ID_LOCK, &t.tray.lock, true, None::<&str>)?;
    let logout = MenuItem::with_id(app, ID_LOGOUT, &t.tray.logout, true, None::<&str>)?;
    let quit = MenuItem::with_id(app, ID_QUIT, &t.tray.quit, true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&show, &lock, &logout, &quit])?;

    let _tray = TrayIconBuilder::<Wry>::with_id("main-tray")
        .icon(app.default_window_icon().cloned().unwrap())
        .tooltip("Deskwarden")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(on_menu_event)
        .on_tray_icon_event(on_tray_icon_event)
        .build(app)?;
    Ok(())
}

/// Handle context-menu selections.
fn on_menu_event(app: &AppHandle, event: MenuEvent) {
    let id = event.id().as_ref();
    let app2 = app.clone();
    match id {
        ID_SHOW => show_main(&app2),
        ID_LOCK => {
            tauri::async_runtime::spawn(async move {
                lock_vault(&app2).await;
            });
        }
        ID_LOGOUT => {
            tauri::async_runtime::spawn(async move {
                logout_vault(&app2).await;
            });
        }
        ID_QUIT => app2.exit(0),
        _ => {}
    }
}

/// Left-click on the tray icon shows the main window.
fn on_tray_icon_event(_tray: &tauri::tray::TrayIcon, event: TrayIconEvent) {
    if let TrayIconEvent::Click {
        button: MouseButton::Left,
        button_state: MouseButtonState::Up,
        ..
    } = event
    {
        let app = _tray.app_handle().clone();
        show_main(&app);
    }
}

fn show_main(app: &AppHandle) {
    if let Some(main) = app.get_webview_window(MAIN_LABEL) {
        let _ = main.show();
        let _ = main.set_focus();
    }
}

async fn lock_vault(app: &AppHandle) {
    let _ = crate::telemetry::run_command("tray_lock", async {
        use crate::commands::vault::bw_path;
        let mut ok = false;
        if let Ok(bw) = bw_path(app) {
            match crate::vault::cli::lock(&bw).await {
                Ok(()) => ok = true,
                Err(e) => tracing::warn!(error_code = e.error_code(), "tray lock failed"),
            }
        }
        // Clear the cache regardless (a half-failed lock must not serve stale
        // summaries), and notify the frontend only on a clean transition.
        crate::vault::cache::clear();
        if ok {
            emit_state_changed(app, VaultState::Locked);
        }
        Ok(())
    })
    .await;
}

async fn logout_vault(app: &AppHandle) {
    let _ = crate::telemetry::run_command("tray_logout", async {
        use crate::commands::vault::bw_path;
        let mut ok = false;
        if let Ok(bw) = bw_path(app) {
            match crate::vault::cli::logout(&bw).await {
                Ok(()) => ok = true,
                Err(e) => tracing::warn!(error_code = e.error_code(), "tray logout failed"),
            }
        }
        crate::vault::cache::clear();
        if ok {
            emit_state_changed(app, VaultState::Unauthenticated);
        }
        Ok(())
    })
    .await;
}
