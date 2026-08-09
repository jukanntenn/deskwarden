//! Logging initialization (spec 11 §3.1, §5.2).
//!
//! Two layers, sharing one [`EnvFilter`]:
//! - **stdout** (human-readable): default `FormatFields`. Relies on defense
//!   line 1 (never log sensitive values).
//! - **JSON file** (production): uses [`super::redact::RedactingFields`] so
//!   any field whose name matches the sensitive set is written as
//!   `[REDACTED]`. Rotated daily, retained per config.
//!
//! `RUST_LOG` overrides the configured `log_level`.

use std::io;
use std::path::Path;

use tracing_appender::rolling::{RollingFileAppender, Rotation};
use tracing_subscriber::filter::EnvFilter;
use tracing_subscriber::fmt;
use tracing_subscriber::layer::SubscriberExt;
use tracing_subscriber::util::SubscriberInitExt;

use super::redact::RedactingFields;
use crate::config::TelemetryConfig;

/// Initialize global tracing. Idempotent: a second call is a no-op (the global
/// subscriber can only be set once).
pub fn init_logging(config: &TelemetryConfig, log_dir: &Path) {
    let filter =
        EnvFilter::try_from_default_env().unwrap_or_else(|_| EnvFilter::new(&config.log_level));

    let stdout_layer = fmt::layer().with_writer(io::stdout);

    let file_appender = RollingFileAppender::new(Rotation::DAILY, log_dir, "deskwarden.log");
    let file_layer = fmt::layer()
        .with_writer(file_appender)
        .json()
        // Replace the default JSON field formatter with the redacting one.
        .fmt_fields(RedactingFields);

    let result = tracing_subscriber::registry()
        .with(filter)
        .with(stdout_layer)
        .with(file_layer)
        .try_init();

    if let Err(e) = result {
        // Already initialized (e.g. tests) — not fatal.
        eprintln!("tracing init note: {e}");
    } else {
        tracing::info!(
            log_dir = ?log_dir,
            log_level = %config.log_level,
            "logging initialized (stdout + daily JSON file)"
        );
    }
}
