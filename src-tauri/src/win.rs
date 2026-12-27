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

/// Owning process id of a top-level window (0 when the handle is stale).
#[cfg(windows)]
pub fn window_pid(hwnd: HWND) -> u32 {
    use windows::Win32::UI::WindowsAndMessaging::GetWindowThreadProcessId;
    let mut pid = 0u32;
    // SAFETY: `hwnd` is only read; `pid` is a valid out pointer.
    unsafe {
        GetWindowThreadProcessId(hwnd, Some(&mut pid));
    }
    pid
}

/// Window class name (best-effort, for diagnostics).
#[cfg(windows)]
pub fn window_class(hwnd: HWND) -> String {
    use windows::Win32::UI::WindowsAndMessaging::GetClassNameW;
    let mut buf = [0u16; 128];
    // SAFETY: `buf` is a valid writable slice for the duration of the call.
    let len = unsafe { GetClassNameW(hwnd, &mut buf) };
    if len <= 0 {
        return String::new();
    }
    String::from_utf16_lossy(&buf[..len as usize])
}

/// Window title (best-effort, for diagnostics).
#[cfg(windows)]
pub fn window_title(hwnd: HWND) -> String {
    use windows::Win32::UI::WindowsAndMessaging::GetWindowTextW;
    let mut buf = [0u16; 256];
    // SAFETY: `buf` is a valid writable slice for the duration of the call.
    let len = unsafe { GetWindowTextW(hwnd, &mut buf) };
    if len <= 0 {
        return String::new();
    }
    String::from_utf16_lossy(&buf[..len as usize])
}

/// Process integrity-level (mandatory integrity control) helpers.
///
/// Windows UIPI allows `SendInput` only into processes at an equal or lower
/// integrity level than the caller; when blocked, `SendInput` fails *without*
/// reporting it through its return value or `GetLastError` (documented
/// behaviour), so a fill into an elevated target would otherwise look
/// successful while typing nothing. These helpers let the autofill preflight
/// detect that boundary up front and surface `AutofillInjectionBlocked`.
#[cfg(windows)]
pub mod integrity {
    use windows::Win32::Foundation::{CloseHandle, HANDLE};
    use windows::Win32::Security::{
        GetSidSubAuthority, GetSidSubAuthorityCount, GetTokenInformation, TokenIntegrityLevel,
        PSID, TOKEN_MANDATORY_LABEL, TOKEN_QUERY,
    };
    use windows::Win32::System::Threading::{
        GetCurrentProcess, OpenProcess, OpenProcessToken, PROCESS_QUERY_LIMITED_INFORMATION,
    };

    /// Mandatory integrity RIDs (SECURITY_MANDATORY_*_RID).
    pub const LOW_RID: u32 = 0x1000;
    pub const MEDIUM_RID: u32 = 0x2000;
    pub const HIGH_RID: u32 = 0x3000;
    pub const SYSTEM_RID: u32 = 0x4000;

    /// True when UIPI forbids injecting input from a process at `self_rid`
    /// into a window owned by a process at `target_rid`. Equal or lower
    /// targets are allowed; a strictly higher target (e.g. an elevated
    /// Windows Terminal) is blocked.
    pub fn input_blocked(target_rid: u32, self_rid: u32) -> bool {
        target_rid > self_rid
    }

    /// Human-readable name for a RID (logs only).
    pub fn level_name(rid: u32) -> &'static str {
        match rid {
            LOW_RID => "low",
            MEDIUM_RID => "medium",
            HIGH_RID => "high",
            SYSTEM_RID => "system",
            _ => "other",
        }
    }

    /// Read the last sub-authority (the RID) of the token's integrity SID.
    fn rid_from_token(token: HANDLE) -> Option<u32> {
        // TOKEN_MANDATORY_LABEL is followed by a variable-length SID; an
        // over-aligned 256-byte buffer is plenty for the well-known levels.
        #[repr(align(8))]
        struct Aligned([u8; 256]);
        let mut buf = Aligned([0u8; 256]);
        let mut needed = 0u32;
        // SAFETY: buffer is writable for its full length; `needed` is valid.
        let ok = unsafe {
            GetTokenInformation(
                token,
                TokenIntegrityLevel,
                Some(buf.0.as_mut_ptr().cast()),
                buf.0.len() as u32,
                &mut needed,
            )
        };
        ok.ok()?;
        // SAFETY: on success the buffer starts with a TOKEN_MANDATORY_LABEL
        // whose SID lives inside the same buffer.
        let label = unsafe { &*(buf.0.as_ptr() as *const TOKEN_MANDATORY_LABEL) };
        rid_of_sid(label.Label.Sid)
    }

    /// RID of a SID (last sub-authority).
    fn rid_of_sid(sid: PSID) -> Option<u32> {
        if sid.is_invalid() {
            return None;
        }
        // SAFETY: `sid` must point to a valid SID with at least one
        // sub-authority (it comes from the token query above).
        unsafe {
            let count = *GetSidSubAuthorityCount(sid);
            if count == 0 {
                return None;
            }
            Some(*GetSidSubAuthority(sid, (count - 1) as u32))
        }
    }

    /// Integrity RID of the current process.
    pub fn current_rid() -> Option<u32> {
        let mut token = HANDLE::default();
        // SAFETY: pseudo handle need not be closed; token is closed below.
        if unsafe { OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &mut token) }.is_err() {
            return None;
        }
        let rid = rid_from_token(token);
        // SAFETY: token is a valid handle opened above.
        let _ = unsafe { CloseHandle(token) };
        rid
    }

    /// Integrity RID of the process owning `pid`.
    pub fn process_rid(pid: u32) -> Option<u32> {
        // SAFETY: plain handle query; closed below.
        let process = unsafe { OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) }.ok()?;
        let mut token = HANDLE::default();
        // SAFETY: process handle is valid; token closed below.
        let opened = unsafe { OpenProcessToken(process, TOKEN_QUERY, &mut token) }.is_ok();
        // SAFETY: process handle was opened above.
        let _ = unsafe { CloseHandle(process) };
        if !opened {
            return None;
        }
        let rid = rid_from_token(token);
        // SAFETY: token is a valid handle opened above.
        let _ = unsafe { CloseHandle(token) };
        rid
    }

    #[cfg(test)]
    mod tests {
        use super::*;

        #[test]
        fn higher_integrity_target_blocks_input() {
            assert!(input_blocked(HIGH_RID, MEDIUM_RID));
            assert!(input_blocked(MEDIUM_RID, LOW_RID));
        }

        #[test]
        fn equal_or_lower_target_is_allowed() {
            assert!(!input_blocked(MEDIUM_RID, MEDIUM_RID));
            assert!(!input_blocked(LOW_RID, MEDIUM_RID));
        }

        #[test]
        fn current_process_integrity_is_readable() {
            let rid = current_rid().expect("current token has an integrity level");
            assert!(rid >= LOW_RID);
        }
    }
}
