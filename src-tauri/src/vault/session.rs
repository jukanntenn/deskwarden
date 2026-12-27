//! Bitwarden session key lifecycle (spec 03 §5.2, 04 §5.2).
//!
//! The session key is the master credential for the vault in the CLI wrapper
//! model: combined with the on-disk `__PROTECTED__<userId>_user_auto` entry,
//! it can recover the user key (verified in
//! `apps/cli/src/platform/services/node-env-secure-storage.service.ts`). It is
//! therefore held only in this process's memory, DPAPI-wrapped, and never
//! persisted to disk or the Credential Manager. Restarting the app loses it,
//! forcing a fresh master-password unlock (spec 04 §3.2).
//!
//! # Injection
//! When spawning `bw.exe`, the key is passed via the `BW_SESSION` environment
//! variable — never the `--session` CLI flag, which leaks it into the process
//! list (spec 03 §3.2).

use std::sync::Mutex;

use once_cell::sync::OnceCell;
use tokio::process::Command;

use crate::error::{AppError, AppResult};
use crate::secrets::zero::Zeroizing;
use crate::secrets::SecretBytes;

/// The single in-process session store. `None` = locked / logged out.
static SESSION: OnceCell<Mutex<Option<SecretBytes>>> = OnceCell::new();

fn cell() -> &'static Mutex<Option<SecretBytes>> {
    SESSION.get_or_init(|| Mutex::new(None))
}

/// Store a freshly-obtained session key (already base64-encoded by `bw
/// unlock`), wrapping it with DPAPI. Replaces any previous key.
pub fn set(key_bytes: Vec<u8>) -> AppResult<()> {
    let secret = SecretBytes::new(&key_bytes)?;
    let mut guard = cell().lock().expect("session mutex poisoned");
    *guard = Some(secret);
    // Never log the key itself -- only the fact that one is now held. The
    // key is the master credential for the vault (see the module docs).
    tracing::info!(
        event = "session.set",
        "vault session key stored in memory (DPAPI-wrapped)"
    );
    Ok(())
}

/// Decrypt and return the current session key (base64), if any. The returned
/// [`Zeroizing<String>`] is wiped on drop — callers should not retain it.
pub fn expose() -> AppResult<Option<Zeroizing<String>>> {
    let guard = cell().lock().expect("session mutex poisoned");
    match &*guard {
        Some(secret) => {
            // `secret.expose()` returns `Zeroizing<Vec<u8>>`. We move its inner
            // Vec straight into `String::from_utf8` (zero-copy ownership
            // transfer, no intermediate buffer to leak). On the rare UTF-8
            // failure path we zeroize the reclaimed Vec before discarding.
            let mut bytes = secret.expose()?;
            match String::from_utf8(std::mem::take(&mut *bytes)) {
                Ok(s) => Ok(Some(Zeroizing::new(s))),
                Err(e) => {
                    let mut raw = e.into_bytes();
                    zeroize::Zeroize::zeroize(&mut raw);
                    Err(AppError::Internal)
                }
            }
        }
        None => Ok(None),
    }
}

/// Returns `true` iff a session key is currently held (vault unlocked).
///
/// Cheap in-process check used by the hotkey handler (spec 05 §3.2) without
/// spawning `bw.exe`. NOTE: this reflects only this process's view; if the
/// vault is locked out-of-band (another client) the key may be stale.
pub fn is_set() -> bool {
    let guard = cell().lock().expect("session mutex poisoned");
    guard.is_some()
}

/// Drop the current session key (lock / logout / app exit).
pub fn clear() {
    let mut guard = cell().lock().expect("session mutex poisoned");
    let had_key = guard.is_some();
    *guard = None;
    if had_key {
        tracing::info!(event = "session.clear", "vault session key cleared");
    }
}

/// Inject the current session key into a `Command` as `BW_SESSION`. No-op
/// (returns `false`) when there is no session.
pub fn inject_env(cmd: &mut Command) -> AppResult<bool> {
    let Some(key) = expose()? else {
        return Ok(false);
    };
    cmd.env("BW_SESSION", key.as_str());
    tracing::debug!(
        event = "session.inject",
        "session key injected into the bw child environment"
    );
    Ok(true)
}

#[cfg(test)]
mod tests {
    use std::sync::Mutex;

    use super::*;

    /// Serializes tests touching the process-global SESSION store; cargo test
    /// runs tests in parallel threads and would otherwise race set/expose.
    static TEST_LOCK: Mutex<()> = Mutex::new(());

    fn reset() {
        clear();
    }

    #[test]
    fn set_expose_clear_lifecycle() {
        let _guard = TEST_LOCK.lock().expect("test lock poisoned");
        reset();
        assert!(!is_set());
        set(b"Zm9vYmFy".to_vec()).unwrap(); // "foobar" base64
        assert!(is_set());
        let key = expose().unwrap().expect("some after set");
        assert_eq!(key.as_str(), "Zm9vYmFy");
        clear();
        assert!(!is_set());
        assert!(expose().unwrap().is_none());
    }

    #[test]
    fn inject_env_sets_bw_session_when_set() {
        let _guard = TEST_LOCK.lock().expect("test lock poisoned");
        reset();
        let mut cmd = Command::new("bw");
        // Without a session, inject_env is a no-op.
        assert!(!inject_env(&mut cmd).unwrap());

        set(b"c2Vzc2lvbg==".to_vec()).unwrap();
        let mut cmd = Command::new("bw");
        assert!(inject_env(&mut cmd).unwrap());
        // The env var is set; we can't easily introspect a Command's env here,
        // but expose() confirms the underlying key.
        let key = expose().unwrap().expect("some");
        assert_eq!(key.as_str(), "c2Vzc2lvbg==");
        reset();
    }
}
