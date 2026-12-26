//! Shared helpers for the live end-to-end tests.
//!
//! Every assertion in these tests goes through the real Bitwarden CLI
//! against a real Vaultwarden server — no mocks, no fixtures.
//!
//! The helpers keep the run deterministic:
//!
//! * The CLI is **stateful**: it remembers the account between runs, and a
//!   login for an account it already holds is answered with "You are already
//!   logged in as <email>." instead of the two-step challenge. Left-over
//!   state therefore silently changes what the CLI does — so every test
//!   starts from a reset profile ([`prepare_profile`]).
//! * The profile is pointed at the test server explicitly, so a fresh
//!   profile self-bootstraps (`bw config server`).
//! * `BITWARDENCLI_APPDATA_DIR` is **process-global**, so the two-step test
//!   lives in its own test binary: one profile per process, no cross-talk
//!   between tests that run in parallel.

#![allow(dead_code)] // each binary uses a different subset of the helpers

use std::path::{Path, PathBuf};

/// The server the tests talk to. Override for another deployment.
pub fn server_url() -> String {
    std::env::var("DESKWARDEN_E2E_SERVER").unwrap_or_else(|_| "https://localhost:8443".to_string())
}

/// Locate `bw.exe`.
pub fn bw_path() -> Option<PathBuf> {
    deskwarden::vault::cli::find_bw_program().ok()
}

/// A profile directory inside the repository's `.local/e2e` folder.
///
/// The test binary runs with the crate directory as its working directory,
/// so the repository root is one level up.
pub fn default_profile(name: &str) -> PathBuf {
    let cwd = std::env::current_dir().unwrap_or_else(|_| PathBuf::from("."));
    cwd.join("..").join(".local").join("e2e").join(name)
}

/// Run a raw `bw` command and return its stdout (the `--response`
/// envelope, or an empty string when the CLI failed to start).
pub async fn run_bw(bw: &Path, args: &[&str]) -> String {
    let mut cmd = tokio::process::Command::new(bw);
    cmd.arg("--nointeraction")
        .arg("--response")
        .args(args)
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::piped());
    match cmd.output().await {
        Ok(out) => String::from_utf8_lossy(&out.stdout).trim().to_string(),
        Err(e) => format!("<spawn failed: {e}>"),
    }
}

/// Prepare an isolated CLI profile: point it at the test server and drop
/// any account it still holds.
///
/// `bw logout` is the CLI's own reset — it removes the account but keeps
/// the configured server URL (verified live against Vaultwarden), so the
/// profile stays usable. It is best-effort: a profile that holds no account
/// answers "You are not logged in.", which is exactly the state wanted.
pub async fn prepare_profile(bw: &Path, profile: &Path) {
    std::fs::create_dir_all(profile).expect("create the bw profile directory");
    // Process-global on purpose: the CLI reads it from the environment, and
    // each test binary owns its own process.
    std::env::set_var("BITWARDENCLI_APPDATA_DIR", profile);
    println!("bw profile: {}", profile.display());

    // Order matters: the CLI refuses a server change while an account is
    // still logged in ("Logout required before server config update."),
    // so the account is dropped first.
    println!("bw logout: {}", run_bw(bw, &["logout"]).await);
    let url = server_url();
    println!(
        "bw config server {url}: {}",
        run_bw(bw, &["config", "server", &url]).await
    );
}
