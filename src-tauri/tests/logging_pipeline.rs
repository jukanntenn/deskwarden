//! End-to-end test of the logging pipeline (spec 11 §3.1, §3.2).
//!
//! This is the contract a user's bug report depends on: the app writes a
//! daily JSON log file, sensitive field values are redacted on the way out,
//! and free-text CLI output is scrubbed before it lands on disk. The test
//! drives the real init_logging into a temporary directory and inspects the
//! file that was actually written.

use std::path::{Path, PathBuf};

use deskwarden::config::DeskwardenConfig;
use deskwarden::telemetry::{init_logging, sanitize_text};

#[tokio::test]
async fn json_log_is_written_and_sensitive_values_are_redacted() {
    let dir = std::env::temp_dir().join(format!("deskwarden-logging-test-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).expect("create temp log dir");

    let telemetry = DeskwardenConfig::default().telemetry;
    init_logging(&telemetry, &dir);

    // A field whose name matches the sensitive set must be redacted...
    tracing::info!(
        event = "test.event",
        password = "hunter2",
        session = "c2Vzc2lvbi1rZXk=",
        item_id = "item-42",
        duration_ms = 12u64,
        "test message"
    );
    // ...and free-text CLI output must be scrubbed before it is written.
    let raw = sanitize_text("You are already logged in as deskwarden.e2e@example.com.");
    tracing::warn!(event = "test.scrub", message = %raw, "bw command failed");

    // A command runs inside a span carrying the operation id, so every line
    // it produces can be pulled out of the file as one story.
    let inner = deskwarden::telemetry::run_command("demo_command", async {
        tracing::info!(event = "test.inner", cmd = "status", "inner event");
        Ok::<(), deskwarden::error::AppError>(())
    })
    .await;
    assert!(inner.is_ok());

    let file = find_log_file(&dir).expect("a daily log file was written");
    let body = std::fs::read_to_string(&file).expect("read the log file");

    // Every line must be valid JSON: the log is meant to be machine-read.
    for (index, line) in body.lines().enumerate() {
        serde_json::from_str::<serde_json::Value>(line)
            .unwrap_or_else(|e| panic!("log line {index} is not valid JSON: {e}\n{line}"));
    }

    assert!(body.contains("\"event\":\"test.event\""), "log: {body}");
    assert!(body.contains("\"password\":\"[REDACTED]\""), "log: {body}");
    assert!(body.contains("\"session\":\"[REDACTED]\""), "log: {body}");
    assert!(body.contains("\"item_id\":\"item-42\""), "log: {body}");
    assert!(body.contains("\"duration_ms\":12"), "log: {body}");
    // The operation id and the command name are attached to the span.
    assert!(
        body.contains("\"name\":\"cmd\""),
        "the command span is missing from the log: {body}"
    );
    assert!(
        body.contains("\"command\":\"demo_command\""),
        "the command name is missing from the log: {body}"
    );
    assert!(
        body.contains("\"op\":"),
        "the operation id is missing from the log: {body}"
    );
    assert!(
        !body.contains("hunter2"),
        "the password leaked into the log: {body}"
    );
    assert!(
        body.contains("***@***"),
        "the e-mail was not scrubbed: {body}"
    );
    assert!(
        !body.contains("deskwarden.e2e@example.com"),
        "the e-mail leaked into the log: {body}"
    );

    let _ = std::fs::remove_dir_all(&dir);
}

/// The daily file the rolling appender produced inside the log directory.
fn find_log_file(dir: &Path) -> Option<PathBuf> {
    std::fs::read_dir(dir)
        .ok()?
        .flatten()
        .map(|entry| entry.path())
        .find(|path| {
            path.file_name()
                .and_then(|name| name.to_str())
                .is_some_and(|name| name.starts_with("deskwarden.log"))
        })
}
