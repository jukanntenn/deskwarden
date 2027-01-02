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

/// The Mailpit API (catch-all SMTP of the e2e stack). Override with
/// `DESKWARDEN_E2E_MAILPIT`.
pub fn mailpit_url() -> String {
    std::env::var("DESKWARDEN_E2E_MAILPIT").unwrap_or_else(|_| "http://localhost:8025".to_string())
}

/// Hand the app's own CA hook a bundle when the run provides one
/// (`DESKWARDEN_CA_CERT`, set by scripts/e2e.ps1). The child `bw` then
/// trusts the stack's private CA through `NODE_EXTRA_CA_CERTS` exactly the
/// way the installed app would.
pub fn init_ca() {
    if let Ok(path) = std::env::var("DESKWARDEN_CA_CERT") {
        if !path.trim().is_empty() {
            deskwarden::vault::cli::set_ca_cert(Some(PathBuf::from(path.trim())));
        }
    }
}

/// A current authenticator code for a base32 secret (RFC 6238: SHA-1,
/// 30 s, 6 digits — what Bitwarden authenticator enrolment uses).
pub fn totp_code(secret: &str) -> String {
    totp_at(secret, std::time::SystemTime::now())
}

fn totp_at(secret: &str, now: std::time::SystemTime) -> String {
    use hmac::{Hmac, Mac};
    use sha1::Sha1;
    type HmacSha1 = Hmac<Sha1>;

    let alphabet = b"ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
    let mut bits = 0u32;
    let mut value = 0u32;
    let mut key = Vec::new();
    for ch in secret.chars().filter(|c| !c.is_whitespace() && *c != '=') {
        let idx = alphabet
            .iter()
            .position(|a| (*a as char).eq_ignore_ascii_case(&ch))
            .unwrap_or_else(|| panic!("invalid base32 secret character {ch}"));
        value = (value << 5) | idx as u32;
        bits += 5;
        if bits >= 8 {
            key.push(((value >> (bits - 8)) & 0xff) as u8);
            bits -= 8;
        }
    }
    let counter = now
        .duration_since(std::time::UNIX_EPOCH)
        .expect("clock after 1970")
        .as_secs()
        / 30;
    let mut mac = HmacSha1::new_from_slice(&key).expect("hmac key");
    mac.update(&counter.to_be_bytes());
    let digest = mac.finalize().into_bytes();
    let offset = (digest[19] & 0x0f) as usize;
    let binary = u32::from_be_bytes([
        digest[offset] & 0x7f,
        digest[offset + 1],
        digest[offset + 2],
        digest[offset + 3],
    ]);
    format!("{:06}", binary % 1_000_000)
}

/// Poll Mailpit for the newest two-step mail addressed to `email` that
/// arrived after `since`, and return the 6-digit code it carries.
pub async fn mailpit_two_factor_code(
    email: &str,
    since: chrono::DateTime<chrono::Utc>,
) -> Option<String> {
    let _ = rustls::crypto::ring::default_provider().install_default();
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(5))
        .build()
        .ok()?;
    let base = mailpit_url();
    let deadline = std::time::Instant::now() + std::time::Duration::from_secs(30);
    loop {
        let list: serde_json::Value = client
            .get(format!("{base}/api/v1/messages?limit=50"))
            .send()
            .await
            .ok()?
            .json()
            .await
            .ok()?;
        let mut candidates: Vec<(chrono::DateTime<chrono::Utc>, String)> = Vec::new();
        for m in list
            .get("messages")
            .and_then(|v| v.as_array())
            .into_iter()
            .flatten()
        {
            let to_me = m
                .get("To")
                .and_then(|v| v.as_array())
                .map(|to| {
                    to.iter()
                        .any(|t| t.get("Address").and_then(|a| a.as_str()) == Some(email))
                })
                .unwrap_or(false);
            if !to_me {
                continue;
            }
            let created = m
                .get("Created")
                .and_then(|c| c.as_str())
                .and_then(|c| chrono::DateTime::parse_from_rfc3339(c).ok())
                .map(|c| c.with_timezone(&chrono::Utc));
            let (created, id) = match (created, m.get("ID").and_then(|i| i.as_str())) {
                (Some(c), Some(id)) if c >= since => (c, id.to_string()),
                _ => continue,
            };
            candidates.push((created, id));
        }
        candidates.sort();
        if let Some((_, id)) = candidates.last() {
            let detail: serde_json::Value = client
                .get(format!("{base}/api/v1/message/{id}"))
                .send()
                .await
                .ok()?
                .json()
                .await
                .ok()?;
            let text = detail
                .get("Text")
                .and_then(|t| t.as_str())
                .unwrap_or_default()
                .to_string();
            if let Some(code) = first_six_digit_code(&text) {
                return Some(code);
            }
        }
        if std::time::Instant::now() >= deadline {
            return None;
        }
        tokio::time::sleep(std::time::Duration::from_millis(500)).await;
    }
}

/// The first standalone 6-digit run in a mail body (Vaultwarden's two-step
/// template: "Your two-step login verification code is: 123456").
pub fn first_six_digit_code(text: &str) -> Option<String> {
    let digits: Vec<char> = text.chars().collect();
    let mut i = 0;
    while i < digits.len() {
        if digits[i].is_ascii_digit() {
            let start = i;
            while i < digits.len() && digits[i].is_ascii_digit() {
                i += 1;
            }
            if i - start == 6 {
                return Some(digits[start..i].iter().collect());
            }
        } else {
            i += 1;
        }
    }
    None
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
    init_ca();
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

#[cfg(test)]
mod tests {
    use super::*;

    /// RFC 6238 appendix B, SHA-1 column (secret "12345678901234567890" in
    /// base32), truncated to the 6 digits Bitwarden uses — i.e. the last six
    /// digits of the RFC's 8-digit values (94287082, 07081804, 89005924,
    /// 69279037, 65353130).
    #[test]
    fn totp_matches_rfc_vectors() {
        let secret = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";
        let at = |secs: u64| {
            totp_at(
                secret,
                std::time::UNIX_EPOCH + std::time::Duration::from_secs(secs),
            )
        };
        assert_eq!(at(59), "287082");
        assert_eq!(at(1_111_111_109), "081804");
        assert_eq!(at(1_234_567_890), "005924");
        assert_eq!(at(2_000_000_000), "279037");
        assert_eq!(at(20_000_000_000), "353130");
    }

    #[test]
    fn extracts_the_six_digit_code_from_a_mail_body() {
        let body = "Your two-step login verification code is: 042917.\n\nIf you did not try to log in, ignore this email. 2026-12-28 15:20";
        assert_eq!(first_six_digit_code(body).as_deref(), Some("042917"));
        assert_eq!(first_six_digit_code("no code here"), None);
        // Neither an 8-digit run (a date) nor a 5-digit one is a code.
        assert_eq!(first_six_digit_code("ref 20261228 ok 12345"), None);
    }
}
