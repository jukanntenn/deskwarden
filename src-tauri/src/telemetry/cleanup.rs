//! Expired-log cleanup (spec 11 §3.1, acceptance: "30 天以上日志自动清理").
//!
//! Run once at startup. Removes files matching `deskwarden.log.*` in the log
//! directory whose last-modified time is older than the retention window.

use std::path::Path;
use std::time::{Duration, SystemTime};

use crate::config::TelemetryConfig;

/// Delete log files older than `retention_days`. Best-effort; errors are
/// logged and swallowed.
pub fn run(log_dir: &Path, retention_days: u64) {
    let cutoff = SystemTime::now() - Duration::from_secs(retention_days * 24 * 3600);
    let read = match std::fs::read_dir(log_dir) {
        Ok(r) => r,
        Err(e) => {
            tracing::warn!(error = %e, dir = ?log_dir, "log cleanup: cannot read dir");
            return;
        }
    };
    let mut removed = 0u64;
    for entry in read.flatten() {
        let path = entry.path();
        let name = path
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or_default();
        if !name.starts_with("deskwarden.log") {
            continue;
        }
        if let Ok(meta) = path.metadata() {
            if let Ok(modified) = meta.modified() {
                if modified < cutoff {
                    if let Err(e) = std::fs::remove_file(&path) {
                        tracing::warn!(error = %e, ?path, "log cleanup: remove failed");
                    } else {
                        removed += 1;
                    }
                }
            }
        }
    }
    if removed > 0 {
        tracing::info!(removed, "expired logs cleaned up");
    }
}

/// Convenience: run cleanup using a [`TelemetryConfig`]'s resolved log dir.
pub fn from_config(config: &TelemetryConfig, log_dir_absolute: &Path) {
    run(log_dir_absolute, config.log_retention_days);
}
