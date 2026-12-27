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
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize};

use crate::autofill::saved_hwnd;
use crate::error::{AppError, AppResult};
use crate::vault::session;

use position::{compute_popup_position_detailed, Direction, PhysicalCursor, PopupSize, WorkArea};

/// The Tauri window label for the overlay.
pub const OVERLAY_LABEL: &str = "overlay";
/// The Tauri window label for the main window.
pub const MAIN_LABEL: &str = "main";

/// Default overlay geometry (physical px). The user can override via store
/// settings `overlay_width` / `overlay_height`.
const DEFAULT_OVERLAY_WIDTH: i32 = 420;
const DEFAULT_OVERLAY_HEIGHT: i32 = 400;
const DEFAULT_PADDING: i32 = 12;

/// Grace period (ms) during which a focus loss of the freshly summoned
/// overlay is ignored. Showing the overlay moves the focus across the
/// window, its WebView2 child and the search input, which produces
/// transient focus events; treating the first one as "the user left the
/// overlay" would close the popup before the user can type a query.
const SUMMON_GRACE_MS: u64 = 1_000;

/// Deadline (unix millis) until which focus losses are ignored.
static SUMMON_GRACE_UNTIL_MS: AtomicU64 = AtomicU64::new(0);

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

/// Whether the overlay is still inside its summon grace period.
pub fn in_summon_grace() -> bool {
    now_ms() < SUMMON_GRACE_UNTIL_MS.load(Ordering::Relaxed)
}

/// Hide the overlay if, once the grace period has elapsed, it still does not
/// own the foreground. A summon that could not take the focus would
/// otherwise leave an unfocused popup on screen that swallows no keystrokes.
pub fn hide_if_unfocused_after_grace(window: tauri::Window) {
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_millis(SUMMON_GRACE_MS + 300));
        if !window.is_visible().unwrap_or(false) {
            return;
        }
        #[cfg(windows)]
        {
            use windows::Win32::UI::WindowsAndMessaging::GetForegroundWindow;
            let fg = unsafe { GetForegroundWindow() };
            let own = crate::win::hwnd_of(&window)
                .map(|h| h.0)
                .unwrap_or(std::ptr::null_mut());
            if fg.0 != own {
                tracing::warn!("overlay never took the foreground; hiding it");
                let _ = window.hide();
            }
        }
        #[cfg(not(windows))]
        let _ = window;
    });
}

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
        tracing::info!(
            event = "overlay.summon.blocked",
            reason = "no_session",
            "overlay summon ignored: the vault is locked"
        );
        if let Some(main) = app.get_webview_window(MAIN_LABEL) {
            let _ = main.show();
            let _ = main.set_focus();
        }
        return Ok(());
    }

    // 2. Capture the foreground window + its input caret (injection target
    //    and popup anchor, spec 06 §5.5).
    let started = std::time::Instant::now();
    saved_hwnd::save();

    let overlay = app
        .get_webview_window(OVERLAY_LABEL)
        .ok_or(AppError::Internal)?;

    // 3. Anchor: the focused input's caret, cascading UIA TextPattern →
    //    GetGUIThreadInfo → mouse cursor. The cascade's mouse fallback always
    //    succeeds, so `cursor` is only `None` on a non-Windows build.
    let caret_started = std::time::Instant::now();
    let anchor = caret::resolve_caret_with_source();
    let caret_ms = caret_started.elapsed().as_millis() as u64;
    let workarea = resolve_workarea(&overlay, anchor.map(|(cursor, _)| cursor));
    let (cursor, anchor_source) = match anchor {
        Some((cursor, source)) => (cursor, source),
        None => (
            PhysicalCursor {
                x: workarea.left + (workarea.right - workarea.left) / 2,
                y: workarea.top + (workarea.bottom - workarea.top) / 2,
            },
            caret::AnchorSource::Center,
        ),
    };

    // 5. Compute popup position.
    let popup = overlay_size(app);
    let placement = compute_popup_position_detailed(cursor, workarea, popup, DEFAULT_PADDING);
    let (pos, direction) = (placement.pos, placement.direction);

    // 6. Apply geometry + show.
    overlay.set_size(PhysicalSize::new(popup.width, popup.height))?;
    overlay.set_position(PhysicalPosition::new(pos.x, pos.y))?;
    // Open the summon grace period: showing the overlay moves the focus
    // between the window, its webview and the search input, and those
    // transient focus events must not close the freshly opened popup.
    SUMMON_GRACE_UNTIL_MS.store(now_ms() + SUMMON_GRACE_MS, Ordering::Relaxed);
    overlay.show()?;
    // Focus the overlay so its search box receives the keyboard.
    let focused = focus_overlay(&overlay);
    // Focusing the top-level window is not enough: the WebView2 controller
    // keeps its own keyboard focus, so the user's keystrokes (search query,
    // ↑↓/Enter) would never reach the overlay UI. Move the focus into the
    // webview itself (spec 05 §3.2 step 6, spec 10 §3.4 auto-focus).
    let webview: &tauri::Webview = AsRef::<tauri::Webview>::as_ref(&overlay);
    let _ = webview.set_focus();

    // Activation is not always granted: when the foreground window belongs to
    // an immersive / low-integrity shell surface (e.g. the Windows 11 taskbar
    // search flyout, SearchHost runs at Low integrity) Windows refuses both
    // AttachThreadInput and SetForegroundWindow, and the shell surface also
    // sits above ordinary topmost windows. The overlay is then neither
    // visible nor focusable and every keystroke the user types goes into the
    // shell window (leaking the search query / password into the taskbar
    // search box). Bail out immediately instead of leaving a broken popup
    // that the grace timer hides 1.3 s later.
    if !(focused || overlay_has_foreground(&overlay)) {
        #[cfg(windows)]
        {
            use windows::Win32::UI::WindowsAndMessaging::GetForegroundWindow;
            // SAFETY: GetForegroundWindow is a read-only query.
            let fg = unsafe { GetForegroundWindow() };
            let fg_pid = crate::win::window_pid(fg);
            let fg_rid = crate::win::integrity::process_rid(fg_pid);
            let self_rid = crate::win::integrity::current_rid();
            tracing::warn!(
                fg = fg.0 as usize,
                fg_class = %crate::win::window_class(fg),
                fg_title = %crate::win::window_title(fg),
                fg_pid,
                fg_rid,
                self_rid,
                "overlay cannot take the foreground; hiding it"
            );
        }
        let _ = overlay.hide();
        return Ok(());
    }

    // 7. Notify the frontend.
    let _ = overlay.emit("overlay:opened", OpenedPayload { direction });
    // The hotkey path is the product's core latency promise (spec 05 §3.5):
    // the popup must appear within 100 ms. `caret_ms` isolates the UIA
    // cascade, the rest is geometry + show.
    tracing::info!(
        event = "overlay.summon",
        duration_ms = started.elapsed().as_millis() as u64,
        caret_ms,
        anchor_source = anchor_source.as_str(),
        direction = ?direction,
        flipped = placement.flipped,
        shifted_x = placement.shifted_x,
        shifted_y = placement.shifted_y,
        popup_x = placement.pos.x,
        popup_y = placement.pos.y,
        work_area = format!(
            "{},{},{},{}",
            workarea.left, workarea.top, workarea.right, workarea.bottom
        ),
        "overlay summoned"
    );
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

/// Bring the overlay to the foreground so its search box receives the
/// keyboard; returns whether the overlay actually owns the foreground.
///
/// A bare `SetForegroundWindow` is subject to the Windows foreground lock:
/// the app usually does not own the foreground (the user is typing in
/// another application), so the call is silently ignored. The overlay then
/// appears but stays unfocused — every keystroke meant for its search box
/// leaks into the application the user was working in. Borrowing the
/// foreground thread's allowance via `AttachThreadInput` is the standard
/// workaround (KeePassXC, Bitwarden's `windows_focus.rs`), but it only works
/// across equal integrity levels and non-immersive foreground windows: a
/// low-integrity/UWP shell surface (Windows 11 taskbar search) refuses the
/// attach (`ERROR_ACCESS_DENIED`) and the switch. The caller must check the
/// returned state instead of assuming focus was handed over.
#[cfg(windows)]
fn focus_overlay(overlay: &tauri::WebviewWindow) -> bool {
    use windows::Win32::Foundation::GetLastError;
    use windows::Win32::System::Threading::{AttachThreadInput, GetCurrentThreadId};
    use windows::Win32::UI::WindowsAndMessaging::{
        BringWindowToTop, GetForegroundWindow, GetWindowThreadProcessId, SetForegroundWindow,
        SwitchToThisWindow,
    };

    // Tauri links `windows` 0.61 while this crate links 0.62, so the
    // HWND wrappers are distinct types. The conversion lives in one place
    // (`crate::win`) so the version skew has a single owner.
    let Some(hwnd) = crate::win::hwnd_of(overlay) else {
        return false;
    };
    let initial_fg = unsafe { GetForegroundWindow() };
    let mut active = false;
    let mut attempts = 0u32;
    let mut focus_ok = false;
    let mut borrowed = false;
    let mut attach_ok = true;
    let mut attach_err = 0i32;

    // SAFETY: plain Win32 window-state calls on an HWND we own;
    // AttachThreadInput is paired with its matching detach on every path.
    unsafe {
        let cur_tid = GetCurrentThreadId();
        for attempt in 0..3u32 {
            attempts = attempt + 1;
            let fg = GetForegroundWindow();
            if fg == hwnd {
                active = true;
                break;
            }
            let fg_tid = GetWindowThreadProcessId(fg, None);
            borrowed = fg_tid != 0 && fg_tid != cur_tid;
            attach_ok = true;
            attach_err = 0;
            if borrowed {
                attach_ok = AttachThreadInput(cur_tid, fg_tid, true).as_bool();
                if !attach_ok {
                    attach_err = GetLastError().0 as i32;
                }
            }
            focus_ok = SetForegroundWindow(hwnd).as_bool();
            if !focus_ok {
                // Last resort for windows the foreground lock ignores even
                // with the attach (e.g. cross-integrity normal windows).
                SwitchToThisWindow(hwnd, true);
            }
            let _ = BringWindowToTop(hwnd);
            if borrowed && attach_ok {
                let _ = AttachThreadInput(cur_tid, fg_tid, false);
            }
            // Activation is asynchronous — give the window manager a beat
            // and check the real foreground instead of trusting the return.
            std::thread::sleep(Duration::from_millis(25));
            if GetForegroundWindow() == hwnd {
                active = true;
                break;
            }
        }
    }

    let after = unsafe { GetForegroundWindow() };
    let fg_pid = crate::win::window_pid(after);
    let fg_rid = crate::win::integrity::process_rid(fg_pid);
    let self_rid = crate::win::integrity::current_rid();
    tracing::info!(
        focus_ok,
        borrowed,
        attach_ok,
        attach_err,
        attempts,
        active,
        fg_before = initial_fg.0 as usize,
        fg_after = after.0 as usize,
        fg_class = %crate::win::window_class(after),
        fg_title = %crate::win::window_title(after),
        fg_pid,
        fg_rid,
        self_rid,
        overlay = hwnd.0 as usize,
        "overlay focus requested"
    );
    active
}

/// Whether the overlay currently owns the system foreground.
#[cfg(windows)]
fn overlay_has_foreground(overlay: &tauri::WebviewWindow) -> bool {
    use windows::Win32::UI::WindowsAndMessaging::GetForegroundWindow;
    crate::win::hwnd_of(overlay)
        .map(|h| unsafe { GetForegroundWindow() == h })
        .unwrap_or(false)
}

#[cfg(not(windows))]
fn focus_overlay(_overlay: &tauri::WebviewWindow) -> bool {
    true
}

#[cfg(not(windows))]
fn overlay_has_foreground(_overlay: &tauri::WebviewWindow) -> bool {
    true
}

/// Hide the overlay (reuses the window — does not destroy it).
pub fn hide(app: &AppHandle) {
    if let Some(overlay) = app.get_webview_window(OVERLAY_LABEL) {
        let _ = overlay.hide();
        tracing::debug!(event = "overlay.hide", "overlay hidden");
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
