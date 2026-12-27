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

use super::json_layer::RedactingJsonLayer;
use super::redact::RedactingFields;
use crate::config::TelemetryConfig;

/// Initialize global tracing. Idempotent: a second call is a no-op (the global
/// subscriber can only be set once).
pub fn init_logging(config: &TelemetryConfig, log_dir: &Path) {
    let filter =
        EnvFilter::try_from_default_env().unwrap_or_else(|_| EnvFilter::new(&config.log_level));

    // The console layer renders the fields through the same redactor as the
    // file layer: a value that must not reach the log file must not reach
    // the console either (a redirected dev console is a log file too).
    let stdout_layer = fmt::layer()
        .with_writer(io::stdout)
        .fmt_fields(RedactingFields);

    let file_appender = RollingFileAppender::new(Rotation::DAILY, log_dir, "deskwarden.log");
    // The file layer renders the JSON itself: the built-in JSON formatter
    // writes the event's fields straight from the field map and never calls
    // the configured FormatFields, so a redactor attached to it would never
    // run (see json_layer.rs).
    let file_layer = RedactingJsonLayer::new(file_appender);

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
            event = "logging.init",
            log_dir = %log_dir.display(),
            log_level = %config.log_level,
            file_pattern = "deskwarden.log.YYYY-MM-DD",
            "logging initialized (stdout + daily JSON file)"
        );
    }
}
