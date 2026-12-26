//! Windows interop helpers.
//!
//! Tauri 2.11 (through `tao`) links `windows` 0.61, while this crate and
//! `uiautomation` 0.25 link `windows` 0.62. The two `HWND` wrappers are
//! therefore distinct types even though both wrap the same raw pointer.
//! Unifying the versions is not possible while `uiautomation` 0.25 pins
//! `windows` 0.62.2, so every conversion between the two lives here — the
//! version skew is handled in exactly one place instead of at each call site.

#[cfg(windows)]
use windows::Win32::Foundation::HWND;

/// A native window whose handle can be borrowed as a raw pointer.
#[cfg(windows)]
pub trait NativeWindowHandle {
    /// The raw `HWND` value, or `None` when the handle is gone.
    fn raw_hwnd(&self) -> Option<*mut core::ffi::c_void>;
}

#[cfg(windows)]
impl NativeWindowHandle for tauri::WebviewWindow {
    fn raw_hwnd(&self) -> Option<*mut core::ffi::c_void> {
        self.hwnd().ok().map(|h| h.0)
    }
}

#[cfg(windows)]
impl NativeWindowHandle for tauri::Window {
    fn raw_hwnd(&self) -> Option<*mut core::ffi::c_void> {
        self.hwnd().ok().map(|h| h.0)
    }
}

/// Borrow a native window handle as this crate's `HWND` type.
///
/// Tauri hands out `windows` 0.61 handles while this crate works with 0.62.
/// Both wrap the same `HWND` pointer, so the conversion is a re-wrap — no
/// bits change.
#[cfg(windows)]
pub fn hwnd_of(window: &impl NativeWindowHandle) -> Option<HWND> {
    window.raw_hwnd().map(HWND)
}
