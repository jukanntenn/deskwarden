//! Resolve the screen position of the focused input's caret — the anchor for
//! the overlay popup (spec 05 §5.5, spec 06 §5.5).
//!
//! No single Win32 API reliably reports the caret across every text stack:
//! - `GetGUIThreadInfo` + `rcCaret` works for classic Win32 Edit controls but
//!   returns a zeroed rect for anything that composites its own caret
//!   (Chromium, Electron, WebView2, WPF, Windows Terminal — GPU-drawn carets
//!   never enter the kernel `THREADINFO`, so `rcCaret` is always empty).
//! - UI Automation `TextPattern` covers the modern stacks (Chrome, Edge,
//!   Electron, WPF, Windows Terminal) but is slower (cross-process COM) and
//!   misses a few legacy editors (JetBrains/Java AWT, Scintilla).
//!
//! So we cascade: UIA first (covers the stacks `rcCaret` cannot see),
//! `GetGUIThreadInfo` next (covers the classic Win32 stacks cheaply), then the
//! mouse cursor as the final fallback. See the decision log (spec 16) for the
//! evidence base — notably the Windows Terminal issue confirming `rcCaret`
//! failure there (microsoft/terminal#6805) and the UIA TextPattern support
//! confirmation (microsoft/terminal#634).

use crate::overlay::position::PhysicalCursor;

/// Which source produced the popup anchor.
///
/// The anchor decides where the popup opens. When a user reports "the popup
/// opens in the wrong place", the anchor source is the first thing to look
/// at: a mouse fallback means no caret could be read from the focused
/// element (Chromium without an accessibility tree, a game, a remote
/// desktop), which is a different problem than a mis-clamped position.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AnchorSource {
    /// UI Automation TextPattern (Chrome, Edge, Electron, WPF, Terminal).
    Uia,
    /// Classic Win32 rcCaret (classic Edit/RichEdit controls).
    GuiThreadInfo,
    /// Mouse cursor fallback (no caret could be read).
    Mouse,
    /// Nothing could be resolved; the work-area centre was used.
    Center,
}

impl AnchorSource {
    /// Stable label for the log.
    pub fn as_str(self) -> &'static str {
        match self {
            AnchorSource::Uia => "uia",
            AnchorSource::GuiThreadInfo => "gui_thread_info",
            AnchorSource::Mouse => "mouse",
            AnchorSource::Center => "center",
        }
    }
}

/// Resolve the caret screen position (physical pixels) for the currently
/// focused element, cascading through the available sources.
///
/// Returns `None` only when *every* source fails (extremely rare — the mouse
/// fallback effectively always succeeds), so callers can treat the result as a
/// best-effort anchor rather than a hard error.
pub fn resolve_caret() -> Option<PhysicalCursor> {
    resolve_caret_with_source().map(|(cursor, _)| cursor)
}

/// Resolve the caret position *and* report which source produced it.
///
/// Same cascade as [`resolve_caret`], but the source is returned so the
/// caller can log it.
pub fn resolve_caret_with_source() -> Option<(PhysicalCursor, AnchorSource)> {
    if let Some(cursor) = uia_caret() {
        return Some((cursor, AnchorSource::Uia));
    }
    if let Some(cursor) = guitreadinfo_caret() {
        return Some((cursor, AnchorSource::GuiThreadInfo));
    }
    mouse_physical().map(|cursor| (cursor, AnchorSource::Mouse))
}

/// UI Automation path: focused element → `TextPattern`/`TextPattern2` → caret
/// range → enclosing element's bounding rect.
///
/// `IUIAutomationTextPattern2::GetCaretRange` is the most direct source; it is
/// the API screen readers (NVDA) use for caret tracking in modern frameworks.
/// We fall back to `TextPattern::GetSelection` (a degenerate selection is a
/// bare caret) when the focused element only implements the base pattern.
///
/// Chromium-based stacks lazily build their accessibility tree and may miss the
/// *first* query, so we retry once after a short delay if the initial attempt
/// yields nothing.
fn uia_caret() -> Option<PhysicalCursor> {
    use uiautomation::core::UIAutomation;
    use uiautomation::patterns::UITextPattern;

    let automation = UIAutomation::new().ok()?;
    // Try the focused element; retry once to give Chromium's lazily-built
    // accessibility tree time to wake.
    let element = automation
        .get_focused_element()
        .or_else(|_| {
            std::thread::sleep(std::time::Duration::from_millis(150));
            automation.get_focused_element()
        })
        .ok()?;

    let pattern = element.get_pattern::<UITextPattern>().ok()?;
    caret_rect_from_pattern(&pattern)
}

/// Given a `UITextPattern`, extract a screen anchor from its caret or
/// selection, preferring `TextPattern2::GetCaretRange` (the dedicated caret
/// API) and falling back to the first selection range.
fn caret_rect_from_pattern(
    pattern: &uiautomation::patterns::UITextPattern,
) -> Option<PhysicalCursor> {
    // TextPattern2.GetCaretRange — most direct. Returns (active, range).
    if let Ok((_active, range)) = pattern.get_caret_range() {
        if let Some(c) = anchor_from_range(&range) {
            return Some(c);
        }
    }
    // Fallback: the first selection range (a degenerate selection is a bare
    // caret — this is what base TextPattern exposes).
    if let Ok(selections) = pattern.get_selection() {
        if let Some(range) = selections.into_iter().next() {
            if let Some(c) = anchor_from_range(&range) {
                return Some(c);
            }
        }
    }
    None
}

/// Convert a `UITextRange` to a popup anchor point. A degenerate (empty) range
/// — the common caret case — reports an empty bounding rect, so we take the
/// enclosing element's rect (the input field itself) and anchor at its
/// top-left, which is where a password-manager popup naturally belongs.
fn anchor_from_range(range: &uiautomation::patterns::UITextRange) -> Option<PhysicalCursor> {
    let element = range.get_enclosing_element().ok()?;
    let rect = element.get_bounding_rectangle().ok()?;
    Some(PhysicalCursor {
        x: rect.get_left(),
        y: rect.get_top(),
    })
}

/// Classic Win32 path: `GetGUIThreadInfo` → `rcCaret` → `ClientToScreen`.
/// Covers traditional Edit/RichEdit controls that UIA does not always reach.
#[cfg(windows)]
fn guitreadinfo_caret() -> Option<PhysicalCursor> {
    use windows::Win32::Foundation::POINT;
    use windows::Win32::Graphics::Gdi::ClientToScreen;
    use windows::Win32::UI::WindowsAndMessaging::{
        GetForegroundWindow, GetGUIThreadInfo, GetWindowThreadProcessId, GUITHREADINFO,
    };

    // SAFETY: GetForegroundWindow is a read-only query.
    let hwnd = unsafe { GetForegroundWindow() };
    if hwnd.is_invalid() {
        return None;
    }
    let tid = unsafe { GetWindowThreadProcessId(hwnd, None) };
    if tid == 0 {
        return None;
    }
    let mut gui = GUITHREADINFO {
        cbSize: std::mem::size_of::<GUITHREADINFO>() as u32,
        ..GUITHREADINFO::default()
    };
    // SAFETY: `gui` is zero-initialised with the correct cbSize; tid is the
    // foreground thread's id from GetWindowThreadProcessId.
    if !unsafe { GetGUIThreadInfo(tid, &mut gui) }.is_ok() {
        return None;
    }
    if gui.hwndCaret.is_invalid()
        || (gui.rcCaret.left == 0
            && gui.rcCaret.top == 0
            && gui.rcCaret.right == 0
            && gui.rcCaret.bottom == 0)
    {
        return None;
    }
    let mut pt = POINT {
        x: gui.rcCaret.left,
        y: gui.rcCaret.top,
    };
    if !unsafe { ClientToScreen(gui.hwndCaret, &mut pt) }.as_bool() {
        return None;
    }
    Some(PhysicalCursor { x: pt.x, y: pt.y })
}

#[cfg(not(windows))]
fn guitreadinfo_caret() -> Option<PhysicalCursor> {
    None
}

/// Final fallback: the mouse cursor position. Used when no caret source can
/// resolve a position (e.g. JetBrains/Scintilla editors that expose neither
/// UIA TextPattern nor a usable `rcCaret`). Keeps the popup on screen near the
/// user's pointer rather than failing to place it at all.
#[cfg(windows)]
fn mouse_physical() -> Option<PhysicalCursor> {
    use windows::Win32::Foundation::POINT;
    use windows::Win32::UI::WindowsAndMessaging::GetCursorPos;
    let mut pt = POINT { x: 0, y: 0 };
    // SAFETY: GetCursorPos writes to a valid POINT pointer.
    if unsafe { GetCursorPos(&mut pt) }.is_ok() {
        Some(PhysicalCursor { x: pt.x, y: pt.y })
    } else {
        None
    }
}

#[cfg(not(windows))]
fn mouse_physical() -> Option<PhysicalCursor> {
    None
}
