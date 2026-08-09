//! Overlay window summon / hide / toggle (spec 05 §3.2, §5.2).
//!
//! All geometry is computed in Rust (physical pixels); the webview only
//! renders the inner UI. Summon flow:
//! 1. Check the in-process session is set (vault unlocked). If not, surface
//!    the main window's unlock view instead of the overlay (spec 05 §3.3).
//! 2. Capture the foreground window handle for focus restoration on inject
//!    (spec 06 §5.5).
//! 3. Resolve the popup anchor: the focused input's caret when available,
//!    cascading UIA `TextPattern` → `GetGUIThreadInfo` → mouse cursor
//!    ([`caret::resolve_caret`]). The mouse fallback always succeeds, so the
//!    anchor is best-effort, never a hard error.
//! 4. Resolve the monitor under the anchor (`Window::monitor_from_point` with
//!    a fallback to `current_monitor`).
//! 5. Compute the popup position via the pure [`position::compute_popup_position`].
//! 6. `set_position` + `set_size` + `set_focus` + `show` on the overlay window.
//! 7. Emit `overlay:opened { direction }` so the frontend can adapt.

pub mod caret;
pub mod position;

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize};

use crate::autofill::saved_hwnd;
use crate::error::{AppError, AppResult};
use crate::vault::session;

use position::{compute_popup_position, Direction, PhysicalCursor, PopupSize, WorkArea};

/// The Tauri window label for the overlay.
pub const OVERLAY_LABEL: &str = "overlay";
/// The Tauri window label for the main window.
pub const MAIN_LABEL: &str = "main";

/// Default overlay geometry (physical px). The user can override via store
/// settings `overlay_width` / `overlay_height`.
const DEFAULT_OVERLAY_WIDTH: i32 = 420;
const DEFAULT_OVERLAY_HEIGHT: i32 = 400;
const DEFAULT_PADDING: i32 = 12;

/// Payload of the `overlay:opened` event.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "lowercase")]
pub struct OpenedPayload {
    pub direction: Direction,
}

/// Build a [`WorkArea`] from a Tauri `Monitor`. Prefers the monitor's
/// `work_area()` (taskbar excluded, spec 05 §5.6); falls back to the full
/// monitor rect (`position()` + `size()`).
fn monitor_work_area(monitor: &tauri::Monitor) -> WorkArea {
    let wa = monitor.work_area();
    WorkArea {
        left: wa.position.x,
        top: wa.position.y,
        right: wa.position.x + wa.size.width as i32,
        bottom: wa.position.y + wa.size.height as i32,
    }
}

/// Resolve the overlay size from the user-configurable store settings
/// (`overlay_width` / `overlay_height`), falling back to the defaults that
/// match the window's nominal geometry in `tauri.conf.json` (spec 09 §5.2).
fn overlay_size(app: &AppHandle) -> PopupSize {
    use tauri_plugin_store::StoreExt;

    let (width, height) = match app.store(crate::commands::settings::STORE_FILE) {
        Ok(store) => {
            let w = store
                .get("overlay_width")
                .and_then(|v| {
                    v.as_u64()
                        .map(|n| n as i32)
                        .or_else(|| v.as_str().and_then(|s| s.parse().ok()))
                })
                .filter(|w: &i32| *w > 0);
            let h = store
                .get("overlay_height")
                .and_then(|v| {
                    v.as_u64()
                        .map(|n| n as i32)
                        .or_else(|| v.as_str().and_then(|s| s.parse().ok()))
                })
                .filter(|h: &i32| *h > 0);
            (w, h)
        }
        Err(_) => (None, None),
    };
    PopupSize {
        width: width.unwrap_or(DEFAULT_OVERLAY_WIDTH),
        height: height.unwrap_or(DEFAULT_OVERLAY_HEIGHT),
    }
}

/// Show the overlay near the cursor. Returns early with `Ok(())` (no overlay)
/// if the vault is not unlocked, surfacing the main window instead (spec 05
/// §3.3).
pub fn summon(app: &AppHandle) -> AppResult<()> {
    // 1. Unlock gate (in-process session check — no bw spawn).
    if !session::is_set() {
        if let Some(main) = app.get_webview_window(MAIN_LABEL) {
            let _ = main.show();
            let _ = main.set_focus();
        }
        return Ok(());
    }

    // 2. Capture the foreground window + its input caret (injection target
    //    and popup anchor, spec 06 §5.5).
    saved_hwnd::save();

    let overlay = app
        .get_webview_window(OVERLAY_LABEL)
        .ok_or(AppError::Internal)?;

    // 3. Anchor: the focused input's caret, cascading UIA TextPattern →
    //    GetGUIThreadInfo → mouse cursor. The cascade's mouse fallback always
    //    succeeds, so `cursor` is only `None` on a non-Windows build.
    let cursor = caret::resolve_caret();
    let workarea = resolve_workarea(&overlay, cursor);
    let cursor = cursor.unwrap_or(PhysicalCursor {
        x: workarea.left + (workarea.right - workarea.left) / 2,
        y: workarea.top + (workarea.bottom - workarea.top) / 2,
    });

    // 5. Compute popup position.
    let popup = overlay_size(app);
    let (pos, direction) = compute_popup_position(cursor, workarea, popup, DEFAULT_PADDING);

    // 6. Apply geometry + show.
    overlay.set_size(PhysicalSize::new(popup.width, popup.height))?;
    overlay.set_position(PhysicalPosition::new(pos.x, pos.y))?;
    overlay.show()?;
    let _ = overlay.set_focus();

    // 7. Notify the frontend.
    let _ = overlay.emit("overlay:opened", OpenedPayload { direction });
    Ok(())
}

/// Resolve the work area of the monitor under the cursor, with fallbacks
/// (spec 05 §5.7).
fn resolve_workarea(overlay: &tauri::WebviewWindow, cursor: Option<PhysicalCursor>) -> WorkArea {
    // Try the monitor under the cursor first.
    if let Some(c) = cursor {
        if let Ok(Some(monitor)) = overlay.monitor_from_point(c.x as f64, c.y as f64) {
            return monitor_work_area(&monitor);
        }
    }
    // Fall back to the window's current monitor.
    if let Ok(Some(monitor)) = overlay.current_monitor() {
        return monitor_work_area(&monitor);
    }
    // Last resort: a 1920×1080 rect at origin.
    WorkArea {
        left: 0,
        top: 0,
        right: 1920,
        bottom: 1080,
    }
}

/// Hide the overlay (reuses the window — does not destroy it).
pub fn hide(app: &AppHandle) {
    if let Some(overlay) = app.get_webview_window(OVERLAY_LABEL) {
        let _ = overlay.hide();
    }
}

/// Toggle: visible → hide; not visible → summon.
pub fn toggle(app: &AppHandle) -> AppResult<()> {
    if let Some(overlay) = app.get_webview_window(OVERLAY_LABEL) {
        if overlay.is_visible().unwrap_or(false) {
            hide(app);
            return Ok(());
        }
    }
    summon(app)
}
