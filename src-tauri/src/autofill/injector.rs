//! Win32 `SendInput` injection engine (spec 06 §3.1, §5.2).
//!
//! Mirrors the official Bitwarden Desktop autotype
//! (`apps/desktop/desktop_native/autotype/src/windows/type_input.rs`):
//! - Each character is sent as a UTF-16 code unit with `KEYEVENTF_UNICODE`.
//! - `\t` (0x09) is special-cased to a real `VK_TAB` press so a
//!   "username ⭾ password" sequence lands in the right fields.
//! - All down/up events are batched into a single `SendInput` call (atomic,
//!   microsecond-scale).
//!
//! The raw `SendInput` call is behind the [`InputOps`] trait so tests can
//! mock it via `mockall::automock` (spec 06 §3.1, acceptance: "injector 可
//! mock").

use windows::Win32::UI::Input::KeyboardAndMouse::{
    SendInput, INPUT, INPUT_KEYBOARD, KEYBDINPUT, KEYBD_EVENT_FLAGS, KEYEVENTF_KEYUP,
    KEYEVENTF_UNICODE, VIRTUAL_KEY, VK_TAB,
};

use crate::error::{AppError, AppResult};

/// Low-level SendInput wrapper, mockable for tests.
#[cfg_attr(test, mockall::automock)]
pub trait InputOps {
    /// Send a batch of `INPUT` events. Returns the number actually injected.
    fn send_input(&self, inputs: &[INPUT]) -> u32;
}

/// Production [`InputOps`] that calls the real Win32 `SendInput`.
pub struct WinInputOps;

impl InputOps for WinInputOps {
    fn send_input(&self, inputs: &[INPUT]) -> u32 {
        // SAFETY: `inputs` is a valid slice of `INPUT` structs with the correct
        // `cbsize` (`size_of::<INPUT>()`). The slice lives for the duration of
        // the call.
        unsafe { SendInput(inputs, std::mem::size_of::<INPUT>() as i32) }
    }
}

/// Build a Unicode key down/up pair for a UTF-16 code unit.
fn unicode_pair(c: u16) -> [INPUT; 2] {
    let make = |flags: KEYBD_EVENT_FLAGS| -> INPUT {
        INPUT {
            r#type: INPUT_KEYBOARD,
            Anonymous: windows::Win32::UI::Input::KeyboardAndMouse::INPUT_0 {
                ki: KEYBDINPUT {
                    wVk: VIRTUAL_KEY(0),
                    wScan: c,
                    dwFlags: flags,
                    time: 0,
                    dwExtraInfo: 0,
                },
            },
        }
    };
    [
        make(KEYEVENTF_UNICODE),
        make(KEYEVENTF_UNICODE | KEYEVENTF_KEYUP),
    ]
}

/// Build a virtual-key down/up pair (used for Tab).
fn vk_pair(vk: VIRTUAL_KEY) -> [INPUT; 2] {
    let make = |flags: KEYBD_EVENT_FLAGS| -> INPUT {
        INPUT {
            r#type: INPUT_KEYBOARD,
            Anonymous: windows::Win32::UI::Input::KeyboardAndMouse::INPUT_0 {
                ki: KEYBDINPUT {
                    wVk: vk,
                    wScan: 0,
                    dwFlags: flags,
                    time: 0,
                    dwExtraInfo: 0,
                },
            },
        }
    };
    // Real VK: down has no flag, up has KEYEVENTF_KEYUP.
    [make(KEYBD_EVENT_FLAGS(0)), make(KEYEVENTF_KEYUP)]
}

/// Type `text` via a single batched `SendInput` call. `\t` becomes a real
/// Tab; everything else is sent as UTF-16 Unicode events. Returns
/// [`AppError::AutofillInjectionBlocked`] if fewer than the expected number of
/// events were injected (typically UIPI blocking injection into an elevated
/// target window).
pub fn type_text_with(ops: &dyn InputOps, text: &str) -> AppResult<()> {
    let utf16: Vec<u16> = text.encode_utf16().collect();
    let mut inputs: Vec<INPUT> = Vec::with_capacity(utf16.len() * 2);
    for &c in &utf16 {
        let pair = if c == VK_TAB.0 {
            // Tab → real virtual key.
            vk_pair(VK_TAB)
        } else {
            unicode_pair(c)
        };
        inputs.push(pair[0]);
        inputs.push(pair[1]);
    }
    if inputs.is_empty() {
        return Ok(());
    }
    let sent = ops.send_input(&inputs);
    if (sent as usize) < inputs.len() {
        tracing::warn!(sent, expected = inputs.len(), "SendInput partial/failed");
        return Err(AppError::AutofillInjectionBlocked);
    }
    Ok(())
}

/// Convenience: type using the real [`WinInputOps`].
pub fn type_text(text: &str) -> AppResult<()> {
    type_text_with(&WinInputOps, text)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Read the keyboard input (`ki`) field of an `INPUT` for assertions.
    /// SAFETY: every `INPUT` produced by this module uses the `ki` variant, so
    /// accessing it is sound.
    unsafe fn ki(input: &INPUT) -> &KEYBDINPUT {
        unsafe { &input.Anonymous.ki }
    }

    #[test]
    fn type_text_invokes_send_input_with_pairs() {
        let mut mock = MockInputOps::new();
        // "ab" → 2 chars × (down+up) = 4 events. "å" is one UTF-16 unit too.
        mock.expect_send_input()
            .withf(|inputs| inputs.len() == 4)
            .returning(|inputs| inputs.len() as u32);
        type_text_with(&mock, "ab").unwrap();
    }

    #[test]
    fn tab_becomes_real_vk() {
        // "\t" alone → 1 Tab down + 1 Tab up = 2 events.
        let mut mock = MockInputOps::new();
        mock.expect_send_input()
            .withf(|inputs| {
                if inputs.len() != 2 {
                    return false;
                }
                let k0 = unsafe { ki(&inputs[0]) };
                let k1 = unsafe { ki(&inputs[1]) };
                k0.wVk == VK_TAB
                    && k0.dwFlags == KEYBD_EVENT_FLAGS(0)
                    && k1.dwFlags == KEYEVENTF_KEYUP
            })
            .returning(|inputs| inputs.len() as u32);
        type_text_with(&mock, "\t").unwrap();
    }

    #[test]
    fn username_then_password_sequence_has_tab_between() {
        // "u\tp" → u (2) + Tab (2) + p (2) = 6 events; Tab events in the middle.
        let mut mock = MockInputOps::new();
        mock.expect_send_input()
            .withf(|inputs| {
                if inputs.len() != 6 {
                    return false;
                }
                let tab = unsafe { ki(&inputs[2]) };
                let p = unsafe { ki(&inputs[4]) };
                tab.wVk == VK_TAB && p.wScan == 'p' as u16
            })
            .returning(|inputs| inputs.len() as u32);
        type_text_with(&mock, "u\tp").unwrap();
    }

    #[test]
    fn empty_text_is_noop() {
        let mut mock = MockInputOps::new();
        mock.expect_send_input().times(0).returning(|_| 0);
        type_text_with(&mock, "").unwrap();
    }

    #[test]
    fn partial_send_returns_blocked() {
        let mut mock = MockInputOps::new();
        // Claim only 1 of 2 events were injected.
        mock.expect_send_input().return_const(1u32);
        let err = type_text_with(&mock, "a").unwrap_err();
        assert!(matches!(err, AppError::AutofillInjectionBlocked));
    }

    #[test]
    fn unicode_supplementary_char_uses_surrogate_pair() {
        // "🔑" U+1F511 encodes to two UTF-16 surrogates → 4 events.
        let mut mock = MockInputOps::new();
        mock.expect_send_input()
            .withf(|inputs| inputs.len() == 4)
            .returning(|inputs| inputs.len() as u32);
        type_text_with(&mock, "🔑").unwrap();
    }
}
