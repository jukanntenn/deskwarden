//! Observability / logging.
//!
//! Two output layers:
//! - stdout (human-readable, dev)
//! - JSON file (rotated daily, retained 30 days, production)
//!
//! # Redaction
//! The JSON file layer uses a custom [`FormatFields`] (`redact::RedactingFields`)
//! that writes any field whose name matches the sensitive set as `"[REDACTED]"`.
//! The stdout layer relies on callers never logging sensitive values in the
//! first place.
//!
//! # Metrics
//! A small set of `AtomicU64` counters is exposed in [`metrics`] and logged on
//! demand via `log_snapshot`; no OpenTelemetry crate is pulled in.

pub mod cleanup;
pub mod diagnostics;
pub mod json_layer;
pub mod logging;
pub mod metrics;
pub mod redact;

pub use diagnostics::run_command;
pub use logging::init_logging;
pub use redact::sanitize_text;
