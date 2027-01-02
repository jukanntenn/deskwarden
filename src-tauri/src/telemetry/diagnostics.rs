//! High-value diagnostic instrumentation.
//!
//! The log *stack* (tracing + daily JSON file + field redaction, see
//! `docs/telemetry.md`) is only the plumbing. This module adds the layer that turns a log into something
//! you can actually debug with:
//!
//! * **Operation correlation** — every Tauri command body runs inside a
//!   `cmd` span carrying a monotonic `op` id. Every line produced by one
//!   user action (command → `bw` spawn → cache refresh → keystroke
//!   injection) therefore carries the same id and can be pulled out of the
//!   file as one story.
//! * **Uniform outcome logging** — every command logs its duration and its
//!   outcome (`ok` or the stable `AppError` code), so "pressing the hotkey
//!   did nothing" is always attributable to a named command.
//! * **Cost visibility** — the `bw` CLI is the slow part of the app (every
//!   operation spawns a process that takes seconds); the timings logged here
//!   and in `vault::cli` make a slow path measurable instead of guessed.

use std::future::Future;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::Instant;

use tracing::Instrument;

use crate::error::AppResult;

/// Monotonic operation counter. Wraps at `u64::MAX` (never reached in
/// practice) and is process-local: ids are only unique within one app run.
static OP_SEQ: AtomicU64 = AtomicU64::new(0);

/// Next operation id. Strictly increasing within one process.
pub fn next_op_id() -> u64 {
    OP_SEQ.fetch_add(1, Ordering::Relaxed) + 1
}

/// Run a Tauri command body under a `cmd` span and log its outcome.
///
/// The span makes every nested log line (the `bw` spawn, the cache refresh,
/// the injection steps) carry the same `op` id and command name, so a
/// single user action can be reconstructed from the log file alone.
///
/// The outcome line is always written, success or failure:
/// - success → `outcome = "ok"`
/// - failure → `outcome = "<ERROR_CODE>"` (the stable `AppError` code,
///   never the raw message) plus the sanitized `Display` text.
pub async fn run_command<T, F>(name: &'static str, fut: F) -> AppResult<T>
where
    F: Future<Output = AppResult<T>> + Send,
    T: Send,
{
    let op = next_op_id();
    let span = tracing::info_span!("cmd", op = op, command = name);
    let started = Instant::now();

    // `instrument` attaches the span to the future, so every event emitted
    // inside it — including those from awaited sub-futures — inherits it.
    let result = fut.instrument(span.clone()).await;
    let duration_ms = started.elapsed().as_millis() as u64;

    let _guard = span.enter();
    match &result {
        Ok(_) => {
            tracing::info!(
                event = "cmd.finish",
                duration_ms,
                outcome = "ok",
                "command finished"
            );
        }
        Err(e) => {
            tracing::warn!(
                event = "cmd.finish",
                duration_ms,
                outcome = e.error_code(),
                error = %e,
                "command failed"
            );
        }
    }
    result
}

/// Synchronous counterpart of [`run_command`], for the entry points that
/// never reach the Tauri command layer: the global hotkey and the tray
/// menu. They are user actions too, so they get an operation id as well.
pub fn run_command_sync<T, F>(name: &'static str, f: F) -> AppResult<T>
where
    F: FnOnce() -> AppResult<T>,
{
    let op = next_op_id();
    let span = tracing::info_span!("cmd", op = op, command = name);
    let started = Instant::now();
    let result = span.in_scope(f);
    let duration_ms = started.elapsed().as_millis() as u64;

    let _guard = span.enter();
    match &result {
        Ok(_) => {
            tracing::info!(
                event = "cmd.finish",
                duration_ms,
                outcome = "ok",
                "command finished"
            );
        }
        Err(e) => {
            tracing::warn!(
                event = "cmd.finish",
                duration_ms,
                outcome = e.error_code(),
                error = %e,
                "command failed"
            );
        }
    }
    result
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn op_ids_are_strictly_increasing() {
        let a = next_op_id();
        let b = next_op_id();
        let c = next_op_id();
        assert!(b > a);
        assert!(c > b);
    }

    #[tokio::test]
    async fn run_command_reports_ok() {
        let result: AppResult<u8> = run_command("unit_ok", async { Ok(7) }).await;
        assert_eq!(result.unwrap(), 7);
    }

    #[test]
    fn run_command_sync_reports_ok() {
        let result: AppResult<u8> = run_command_sync("unit_sync_ok", || Ok(7));
        assert_eq!(result.unwrap(), 7);
    }

    #[test]
    fn run_command_sync_propagates_errors() {
        let result: AppResult<u8> =
            run_command_sync("unit_sync_err", || Err(crate::error::AppError::VaultLocked));
        assert!(result.is_err());
    }

    #[tokio::test]
    async fn run_command_propagates_errors() {
        let result: AppResult<u8> = run_command("unit_err", async {
            Err(crate::error::AppError::VaultLocked)
        })
        .await;
        assert!(result.is_err());
    }
}
