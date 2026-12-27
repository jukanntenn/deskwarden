//! Real-CLI end-to-end test of the bw command diagnostics.
//!
//! Drives the actual Bitwarden CLI through the production code path and
//! inspects the JSON log file that was written. Requires bw.exe to be
//! installed; run it explicitly:
//!
//! ```text
//! cargo test --test bw_command_logging -- --ignored --nocapture
//! ```

use std::path::{Path, PathBuf};

use deskwarden::config::DeskwardenConfig;
use deskwarden::telemetry::init_logging;

/// The bw.exe on this machine, or None when the CLI is not installed.
fn bw_program() -> Option<PathBuf> {
    deskwarden::vault::cli::find_bw_program().ok()
}

#[tokio::test]
#[ignore = "integration: requires bw.exe installed"]
async fn bw_status_is_logged_with_timing_exit_code_and_classification() {
    let Some(bw) = bw_program() else {
        eprintln!("bw.exe is not installed - nothing to verify");
        return;
    };

    let dir = std::env::temp_dir().join(format!("deskwarden-bw-log-test-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).expect("create temp log dir");

    let telemetry = DeskwardenConfig::default().telemetry;
    init_logging(&telemetry, &dir);

    // The real CLI call. It may succeed (the CLI holds a session) or fail
    // (locked / not logged in) - both outcomes must be diagnosable.
    let outcome = deskwarden::vault::cli::status(&bw).await;
    match &outcome {
        Ok(status) => eprintln!("bw status succeeded: {:?}", status.state),
        Err(e) => eprintln!("bw status failed: {}", e.error_code()),
    }

    let file = find_log_file(&dir).expect("a daily log file was written");
    let body = std::fs::read_to_string(&file).expect("read the log file");
    eprintln!("--- log file ---\n{body}");

    assert!(
        body.contains("\"cmd\":\"status\""),
        "the bw command label is missing from the log: {body}"
    );
    assert!(
        body.contains("\"duration_ms\":"),
        "the bw command duration is missing from the log: {body}"
    );
    assert!(
        body.contains("\"exit_code\":"),
        "the bw exit code is missing from the log: {body}"
    );
    assert!(
        body.contains("\"stdout_bytes\":"),
        "the bw stdout size is missing from the log: {body}"
    );

    if outcome.is_err() {
        assert!(
            body.contains("\"message_kind\":"),
            "a failing bw command must be classified: {body}"
        );
    }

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
