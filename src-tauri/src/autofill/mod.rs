//! Autofill top-level: drive a fill from `item_id + action` (spec 06 §3.5,
//! §5.3).
//!
//! Flow:
//! 1. Resolve the username/password from the vault (spawning `bw get ...`).
//!    The plaintext password exists only briefly and is [`Zeroizing`].
//! 2. Restore focus to the window that was focused before the overlay opened
//!    ([`saved_hwnd`]).
//! 3. Build the keystroke string (`username`, `password`, or
//!    `username\t password`) and call [`injector::type_text`].
//! 4. `zeroize` the password plaintext.
//!
//! The password never enters the WebView (the frontend sends only `item_id`).

pub mod injector;
pub mod sequence;

use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use tokio::time::sleep;

use tauri::Manager;

use crate::error::{AppError, AppResult};
use crate::secrets::zero::Zeroizing;
use crate::vault::cli;

pub use sequence::AutofillAction;

/// Process-wide single-flight latch for autofill. There is only one
/// `saved_hwnd` target and one foreground keyboard queue, so two overlapping
/// fills cannot be honoured independently: each would resolve a secret, hide
/// the overlay, restore focus and type, making the target receive the secret
/// twice (e.g. `pw` + `pw` in a password prompt → wrong password). Duplicate
/// triggers (double-click, click + Enter, key repeat while the slow `bw get`
/// is running) are ignored instead of queued.
static INJECT_IN_FLIGHT: AtomicBool = AtomicBool::new(false);

struct InFlightGuard;

impl Drop for InFlightGuard {
    fn drop(&mut self) {
        INJECT_IN_FLIGHT.store(false, Ordering::Release);
    }
}

/// Restore focus to the window captured at summon time before injecting —
/// the foreground window then is the window whose input field the user is
/// filling.
///
/// Windows restricts `SetForegroundWindow` to threads that currently own the
/// foreground or were last activated by user input (the "foreground lock").
/// The overlay stealing focus on summon voids that allowance, so a bare
/// `SetForegroundWindow` here silently no-ops and `SendInput` then types into
/// the void. We borrow the foreground allowance via `AttachThreadInput`
/// (linking our thread's input queue to the target's), the standard workaround
/// used by KeePassXC and Bitwarden's `windows_focus.rs`. After the call we
/// *verify* the foreground actually switched; if it did not (typically a UIPI
/// boundary — target running elevated), we surface a detectable error rather
/// than letting the password type into nothing (spec 06 §3.4).
async fn restore_focus() -> AppResult<()> {
    #[cfg(windows)]
    {
        let Some(target) = saved_hwnd::take_target() else {
            return Ok(());
        };

        // Synchronously request the foreground switch (all HWND-touching Win32
        // calls happen here, so no non-Send HWND crosses the `.await` below).
        match request_foreground(target) {
            // Fast path: target was already foreground, nothing to wait for.
            ForegroundState::AlreadyForeground => return Ok(()),
            // Switch requested — give the window manager a beat to settle,
            // then verify. The verification needs only the handle value, not
            // the HWND itself, so it stays Send-safe across the await.
            ForegroundState::Requested(target_raw) => {
                sleep(Duration::from_millis(50)).await;
                if current_foreground_raw() != target_raw {
                    tracing::warn!(
                        target = target_raw,
                        foreground = current_foreground_raw(),
                        "foreground switch failed; cannot inject safely"
                    );
                    return Err(AppError::AutofillInjectionBlocked);
                }
            }
            // No thread id for the HWND (window vanished) — fail loudly.
            ForegroundState::Failed => return Err(AppError::AutofillInjectionBlocked),
        }
    }
    Ok(())
}

/// Outcome of a foreground switch request.
#[cfg(windows)]
enum ForegroundState {
    /// Target already had the foreground — nothing to do.
    AlreadyForeground,
    /// Switch was requested; caller should wait then verify. Holds the raw
    /// handle value (Send-safe) for post-await verification.
    Requested(usize),
    /// Could not even attempt the switch (e.g. HWND no longer valid).
    Failed,
}

/// Borrow the target thread's foreground allowance via `AttachThreadInput` and
/// switch the foreground to `target`. Windows restricts `SetForegroundWindow`
/// to threads that own the foreground or were last activated by user input
/// (the "foreground lock"); the overlay stealing focus on summon voids that
/// allowance, so a bare `SetForegroundWindow` silently no-ops and `SendInput`
/// then types into the void. `AttachThreadInput` (linking our input queue to
/// the target's) is the standard workaround, used by KeePassXC and Bitwarden's
/// `windows_focus.rs` (spec 06 §3.4).
#[cfg(windows)]
fn request_foreground(target: windows::Win32::Foundation::HWND) -> ForegroundState {
    use windows::Win32::System::Threading::{AttachThreadInput, GetCurrentThreadId};
    use windows::Win32::UI::WindowsAndMessaging::{
        BringWindowToTop, GetForegroundWindow, GetWindowThreadProcessId, SetForegroundWindow,
    };

    // SAFETY: HWND came from our own earlier GetForegroundWindow; thread ids
    // from GetWindowThreadProcessId on that HWND; AttachThreadInput is paired.
    unsafe {
        if GetForegroundWindow() == target {
            return ForegroundState::AlreadyForeground;
        }
        let cur_tid = GetCurrentThreadId();
        let target_tid = GetWindowThreadProcessId(target, None);
        if target_tid == 0 {
            return ForegroundState::Failed;
        }
        let _ = AttachThreadInput(cur_tid, target_tid, true);
        let _ = SetForegroundWindow(target);
        let _ = BringWindowToTop(target);
        let _ = AttachThreadInput(cur_tid, target_tid, false);
    }
    ForegroundState::Requested(target.0 as usize)
}

/// Read-only: current foreground window handle value.
#[cfg(windows)]
fn current_foreground_raw() -> usize {
    use windows::Win32::UI::WindowsAndMessaging::GetForegroundWindow;
    // SAFETY: GetForegroundWindow is a read-only query with no preconditions.
    unsafe { GetForegroundWindow().0 as usize }
}

#[cfg(not(windows))]
fn current_foreground_raw() -> usize {
    0
}

/// Drive the full fill. Resolves fields, restores focus, injects, wipes the
/// password.
pub async fn inject_action(
    app: &tauri::AppHandle,
    bw: &std::path::PathBuf,
    item_id: &str,
    action: AutofillAction,
) -> AppResult<()> {
    if INJECT_IN_FLIGHT
        .compare_exchange(false, true, Ordering::AcqRel, Ordering::Acquire)
        .is_err()
    {
        tracing::warn!("autofill already in flight; ignoring duplicate trigger");
        return Ok(());
    }
    let _in_flight = InFlightGuard;

    let start = std::time::Instant::now();
    crate::telemetry::metrics::incr_autofill_total();
    let outcome = inject_action_inner(app, bw, item_id, action).await;
    let duration_ms = start.elapsed().as_millis() as u64;
    crate::telemetry::metrics::record_autofill_duration(duration_ms);
    // Log the outcome (never the secret itself): without this the success
    // path was silent, which made "did the fill land?" undiagnosable.
    match &outcome {
        Ok(()) => tracing::info!(
            event = "autofill.finish",
            action = ?action,
            item_id = %item_id,
            duration_ms,
            outcome = "ok",
            "autofill injected"
        ),
        Err(e) => {
            tracing::warn!(
                event = "autofill.finish",
                error_code = e.error_code(),
                action = ?action,
                item_id = %item_id,
                duration_ms,
                outcome = "error",
                "autofill failed"
            );
            crate::telemetry::metrics::incr_autofill_failed();
        }
    }
    outcome
}

/// Inner fill logic, separated from [`inject_action`] so the outer wrapper can
/// record timing/metrics around it.
async fn inject_action_inner(
    app: &tauri::AppHandle,
    bw: &std::path::PathBuf,
    item_id: &str,
    action: AutofillAction,
) -> AppResult<()> {
    let (want_user, want_pass) = action.includes();

    // Two very different costs hide behind one end-to-end number: resolving
    // the secret (spawning `bw get ...`, dominated by the CLI's own cold
    // start) and typing it (Win32 SendInput). Measuring them separately
    // keeps a CLI startup cost from being misread as a product regression.
    let fetch_started = std::time::Instant::now();

    let username: Option<String> = if want_user {
        match cli::get_username(bw, item_id).await {
            Ok(u) => Some(u),
            Err(AppError::AutofillNoUsername { .. }) => None,
            Err(e) => {
                tracing::warn!(
                    event = "autofill.resolve_username",
                    error_code = e.error_code(),
                    item_id = %item_id,
                    "get_username failed"
                );
                return Err(e);
            }
        }
    } else {
        None
    };

    let password: Option<Zeroizing<String>> = if want_pass {
        match cli::get_password(bw, item_id).await {
            Ok(p) => Some(p),
            Err(AppError::AutofillNoPassword { .. }) => None,
            Err(e) => {
                tracing::warn!(
                    event = "autofill.resolve_password",
                    error_code = e.error_code(),
                    item_id = %item_id,
                    "get_password failed"
                );
                return Err(e);
            }
        }
    } else {
        None
    };

    let fetch_ms = fetch_started.elapsed().as_millis() as u64;
    // Only the *presence* of each field is logged -- never its value.
    tracing::info!(
        event = "autofill.resolve",
        duration_ms = fetch_ms,
        action = ?action,
        item_id = %item_id,
        has_username = username.is_some(),
        has_pw = password.is_some(),
        "bw secret resolved"
    );

    // Build the keystroke string. The `\t` between username and password is
    // handled by the injector as a real Tab.
    let mut sequence = String::new();
    match action {
        AutofillAction::Username => {
            let u = username.ok_or_else(|| AppError::AutofillNoUsername {
                item_id: item_id.to_string(),
            })?;
            sequence.push_str(&u);
        }
        AutofillAction::Password => {
            let p = password.ok_or_else(|| AppError::AutofillNoPassword {
                item_id: item_id.to_string(),
            })?;
            sequence.push_str(p.as_str());
        }
        AutofillAction::UsernameThenPassword => {
            let u = username.ok_or_else(|| AppError::AutofillNoUsername {
                item_id: item_id.to_string(),
            })?;
            let p = password.ok_or_else(|| AppError::AutofillNoPassword {
                item_id: item_id.to_string(),
            })?;
            sequence.push_str(&u);
            sequence.push('\t');
            sequence.push_str(p.as_str());
        }
    }

    // Hide the overlay BEFORE restoring focus / injecting. While visible the
    // overlay holds the foreground; hiding it lets Windows hand focus back to
    // the target input so SendInput lands in the right field. Doing this here
    // (not in the frontend) keeps the overlay visible during the bw get, so
    // the progress bar and any error toast render on screen (spec 06 §3.4).
    if let Some(overlay) = app.get_webview_window(crate::overlay::OVERLAY_LABEL) {
        let _ = overlay.hide();
    }
    // Small beat for the window manager to settle the foreground handoff
    // after the overlay hides, before we force-switch.
    sleep(Duration::from_millis(50)).await;
    restore_focus().await?;

    let inject_started = std::time::Instant::now();
    // The keystroke count, not the keystrokes: a length is enough to tell
    // "nothing was typed" from "a short value was typed", and a length
    // cannot leak the secret.
    let keystrokes = sequence.chars().count();
    let result = injector::type_text(&sequence);
    let inject_ms = inject_started.elapsed().as_millis() as u64;
    tracing::info!(
        event = "autofill.inject",
        duration_ms = inject_ms,
        action = ?action,
        item_id = %item_id,
        keystrokes,
        "secret typed"
    );
    if let Err(ref e) = result {
        tracing::warn!(
            event = "autofill.inject",
            error_code = e.error_code(),
            action = ?action,
            item_id = %item_id,
            "SendInput injection failed"
        );
    }
    // Wipe the local sequence buffer (may contain the password).
    zeroize::Zeroize::zeroize(&mut sequence);
    result
}

/// The foreground window captured at summon time, so injection can restore
/// focus to it before typing (spec 06 §5.5). The popup anchor (caret) is no
/// longer cached here — it is resolved live at summon time by
/// [`crate::overlay::caret::resolve_caret`].
pub mod saved_hwnd {
    #[cfg(windows)]
    use once_cell::sync::OnceCell;
    #[cfg(windows)]
    use std::sync::Mutex;
    #[cfg(windows)]
    use windows::Win32::Foundation::HWND;
    #[cfg(windows)]
    use windows::Win32::UI::WindowsAndMessaging::GetForegroundWindow;

    /// Newtype wrapper so the raw HWND can be stored in a `static` (raw
    /// pointers are not `Send`/`Sync`). We only use it on a single logical
    /// flow (overlay summon → inject), so the manual impl is sound.
    #[cfg(windows)]
    struct SavedHwnd(HWND);
    #[cfg(windows)]
    unsafe impl Send for SavedHwnd {}
    #[cfg(windows)]
    unsafe impl Sync for SavedHwnd {}

    #[cfg(windows)]
    static SAVED: OnceCell<Mutex<Option<SavedHwnd>>> = OnceCell::new();

    /// Capture the foreground window (injection target). Called when the
    /// overlay is summoned, before the overlay window takes focus.
    #[cfg(windows)]
    pub fn save() {
        let cell = SAVED.get_or_init(|| Mutex::new(None));
        if let Ok(mut guard) = cell.lock() {
            let fg = unsafe { GetForegroundWindow() };
            *guard = (!fg.is_invalid()).then_some(SavedHwnd(fg));
        }
    }

    #[cfg(not(windows))]
    pub fn save() {}

    /// Take (consume) the injection target: the foreground window.
    #[cfg(windows)]
    pub fn take_target() -> Option<HWND> {
        let cell = SAVED.get_or_init(|| Mutex::new(None));
        let mut guard = cell.lock().ok()?;
        guard.take().map(|s| s.0)
    }

    #[cfg(not(windows))]
    pub fn take_target() -> Option<()> {
        None
    }
}
