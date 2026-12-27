//! Observability / logging (spec 11).
//!
//! Two output layers:
//! - stdout (human-readable, dev)
//! - JSON file (rotated daily, retained 30 days, production)
//!
//! # Redaction (defense in depth)
//! Spec 11 calls for a `RedactingVisitor` attached via `with_visitor_factory`.
//! That API does not exist in tracing-subscriber 0.3, and `Visit` alone cannot
//! rewrite another layer's output. We instead implement a custom
//! [`FormatFields`] for the JSON file layer that drives a [`RedactingVisit`]
//! and writes any field whose name matches the sensitive set as
//! `"[REDACTED]"`. The stdout layer relies on defense line 1 (never log
//! sensitive values in the first place). This is an approved deviation from
//! spec 11 (see deviation report).
//!
//! # Metrics
//! A small set of `AtomicU64` counters is exposed in [`metrics`] and logged
//! periodically; no OpenTelemetry crate is pulled in (spec 11 §3.5).

pub mod cleanup;
pub mod diagnostics;
pub mod json_layer;
pub mod logging;
pub mod metrics;
pub mod redact;

pub use diagnostics::run_command;
pub use logging::init_logging;
pub use redact::sanitize_text;
