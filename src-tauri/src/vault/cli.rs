//! Thin wrapper around the Bitwarden CLI (`bw.exe`) — spec 03.
//!
//! Every Bitwarden operation spawns a short-lived `bw.exe` process. The
//! decrypted vault lives only inside that process; Deskwarden never holds it.
//! The session key (when present) is injected via the `BW_SESSION` env var,
//! never the `--session` flag (which leaks it into the process list).
//!
//! # Error mapping
//! See spec 03 §5.5 / spec 08 §5.1. The `--response` envelope is
//! `{ success, data, message, errorCode }`. Failures are classified primarily
//! by the stable `errorCode` (the `message` string is localized and must not
//! be matched on — spec 08 forbids string sentinels). Messages may contain
//! sensitive text and are NOT placed into `AppError` context fields.
//!
//! # Password handling
//! The master password is passed to `bw login`/`bw unlock` via the
//! `--passwordenv BW_PASSWORD` flag + a `BW_PASSWORD` env var on the child
//! process. The official CLI does NOT read the password from stdin
//! (`apps/cli/src/utils.ts` `CliUtils.getPassword` only accepts a positional
//! argument, `--passwordfile`, or `--passwordenv`); the env path keeps the
//! secret out of the process argument list, matching the `BW_SESSION` posture.

use std::path::PathBuf;
use std::process::Stdio;
use std::sync::RwLock;
use std::time::Instant;

use serde::{Deserialize, Serialize};
use tokio::process::Command;

use crate::error::{AppError, AppResult, TwoFactorProvider};
use crate::secrets::zero::Zeroizing;
use crate::telemetry::redact::sanitize_text;
use crate::vault::session;

use super::models::{CipherResponse, VaultState, VaultStatus};

/// Windows process creation flag to suppress the console window (spec 03 §3.4).
#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

/// The Bitwarden cloud base URL the CLI falls back to when no server is
/// configured — `bw status` reports `serverUrl: null` in that case (live
/// probe 2026-12-28, `bw 2026.7.0`). Surfaced by the diagnostics so an
/// unconfigured CLI is never mistaken for a broken one.
pub const DEFAULT_CLOUD_URL: &str = "https://vault.bitwarden.com";

/// A server clock that is more than one TOTP period away from this machine
/// makes every authenticator code invalid; below that the server still
/// accepts the neighbouring period.
const CLOCK_SKEW_THRESHOLD_SECS: i64 = 30;

/// Extra root CA handed to the Node runtime inside `bw` (the npm shim and
/// the official `bw.exe` are both Node bundles), so a self-hosted server
/// with a private CA is trusted without disabling TLS verification. Set once
/// at startup from the config / `DESKWARDEN_CA_CERT` (see `set_ca_cert`).
static CA_CERT: RwLock<Option<PathBuf>> = RwLock::new(None);

/// Replace the CA bundle injected into every `bw` spawn (`None` = none).
pub fn set_ca_cert(path: Option<PathBuf>) {
    if let Ok(mut guard) = CA_CERT.write() {
        *guard = path;
    }
}

/// The CA bundle currently injected into `bw` spawns, if any.
pub fn ca_cert() -> Option<PathBuf> {
    CA_CERT.read().ok().and_then(|g| g.clone())
}

/// Bitwarden CLI error code for "two-factor authentication required".
///
/// Legacy fallback only. Live probing (2026-08-08, `bw 2026.7.0`) shows the
/// `--response` envelope never carries `errorCode`: the CLI's `Response`
/// class declares the field but never assigns it
/// (`apps/cli/src/models/response.ts`). The numeric branch is kept so older
/// CLI builds that did emit code 6 keep working.
const TWO_FACTOR_REQUIRED_CODE: i32 = 6;

/// Name of the env var carrying the master password to `bw` via
/// `--passwordenv`. The official CLI reads the password from this env var
/// when `--passwordenv <NAME>` is passed (verified in
/// `apps/cli/src/utils.ts` `CliUtils.getPassword`). stdin is *not* a
/// supported password source — this env-based path keeps the password out of
/// the process argument list (same posture as `BW_SESSION`).
const PASSWORD_ENV: &str = "BW_PASSWORD";

/// Two-step method ids (Bitwarden's `TwoFactorProviderType`, verified
/// against `libs/common/src/auth/enums/two-factor-provider-type.ts`):
/// 0 = Authenticator (TOTP), 1 = Email, 2 = Duo, 3 = YubiKey, 7 = WebAuthn.
pub const TWO_FACTOR_AUTHENTICATOR: u8 = 0;
pub const TWO_FACTOR_EMAIL: u8 = 1;
pub const TWO_FACTOR_DUO: u8 = 2;
pub const TWO_FACTOR_YUBIKEY: u8 = 3;

/// The two-step methods this client can drive through a non-interactive
/// `bw` spawn.
///
/// WebAuthn (7) is deliberately absent: it needs an interactive browser
/// ceremony, which a `--nointeraction` spawn cannot perform. The server stays
/// the authority on what an account actually has enrolled — the CLI rejects a
/// method the account does not use.
const SUPPORTED_TWO_FACTOR_METHODS: [(u8, &str); 4] = [
    (TWO_FACTOR_AUTHENTICATOR, "Authenticator"),
    (TWO_FACTOR_EMAIL, "Email"),
    (TWO_FACTOR_DUO, "Duo"),
    (TWO_FACTOR_YUBIKEY, "YubiKey"),
];

/// The provider descriptors handed to the frontend.
fn supported_two_factor_providers() -> Vec<TwoFactorProvider> {
    SUPPORTED_TWO_FACTOR_METHODS
        .iter()
        .map(|(method, name)| TwoFactorProvider {
            method: *method,
            name: (*name).to_string(),
        })
        .collect()
}

/// Outcome of a `bw login` attempt (spec 03 §3.5, 08 §3.2).
///
/// A *pending* two-step challenge is not an outcome but an error
/// (`AppError::VaultTwoFactorRequired` / `VaultTwoFactorMethodUnavailable`)
/// — that is the structured contract spec 08 §3.3 prescribes. This enum
/// carries the two non-error results.
///
/// The CLI is stateless: it validates the chosen method against the
/// account's enrolled methods but never reports that list, so the two-step
/// flow is user-driven — the app offers every method it can drive and the
/// server decides which one is valid.
#[derive(Debug, Clone, Serialize)]
#[serde(tag = "status", rename_all = "camelCase")]
pub enum LoginOutcome {
    /// The vault is unlocked and Deskwarden holds the session key.
    LoggedIn,
    /// The two-step code was requested from the account's email provider;
    /// the login still needs the code the user receives.
    TwoFactorCodeSent { method: u8 },
}

/// The `--response` envelope returned by `bw` commands.
///
/// Mirrors `apps/cli/src/models/response.ts` `Response`: `{ success, data,
/// message, errorCode }`. `errorCode` is the stable classifier for failures
/// (the `message` string is localized and must not be matched on).
#[derive(Debug, Deserialize)]
struct BwResponse {
    success: bool,
    #[serde(default)]
    data: serde_json::Value,
    #[serde(default)]
    message: Option<String>,
    #[serde(default, rename = "errorCode")]
    error_code: Option<i32>,
}

/// Locate `bw.exe` (spec 03 §3.3). Order:
/// 1. `DESKWARDEN_BW_PATH` env var (user override)
/// 2. WinGet links
/// 3. `Program Files\Bitwarden CLI\`
/// 4. `Program Files (x86)\Bitwarden CLI\`
/// 5. npm global bin (`%APPDATA%\npm\bw.cmd` / `bw.exe`)
/// 6. `PATH`
pub fn find_bw_program() -> AppResult<PathBuf> {
    let found = find_bw_program_inner();
    match &found {
        Ok(p) => tracing::debug!(event = "bw.located", path = %p.display(), "bw.exe located"),
        Err(e) => tracing::warn!(
            event = "bw.locate_failed",
            error_code = e.error_code(),
            "bw.exe could not be located"
        ),
    }
    found
}

/// The actual lookup, split out so find_bw_program can log the outcome
/// without repeating the log call on every return path.
fn find_bw_program_inner() -> AppResult<PathBuf> {
    let mut searched: Vec<String> = Vec::new();

    // 1. Explicit override.
    if let Ok(p) = std::env::var("DESKWARDEN_BW_PATH") {
        let pb = PathBuf::from(&p);
        if pb.is_file() {
            return Ok(pb);
        }
        searched.push(p);
    }

    // Build candidate list.
    let mut candidates: Vec<PathBuf> = Vec::new();
    if let Ok(local) = std::env::var("LOCALAPPDATA") {
        candidates.push(
            PathBuf::from(&local)
                .join("Microsoft")
                .join("WinGet")
                .join("Links")
                .join("bw.exe"),
        );
    }
    candidates.push(PathBuf::from(r"C:\Program Files\Bitwarden CLI\bw.exe"));
    candidates.push(PathBuf::from(
        r"C:\Program Files (x86)\Bitwarden CLI\bw.exe",
    ));

    for c in &candidates {
        if c.is_file() {
            return Ok(c.clone());
        }
        searched.push(c.display().to_string());
    }

    // 2b. npm global bin
    if let Ok(appdata) = std::env::var("APPDATA") {
        if let Some(p) = find_in_npm_bin(&appdata) {
            return Ok(p);
        }
        searched.push(format!("{}\\npm\\bw.cmd", appdata));
        searched.push(format!("{}\\npm\\bw.exe", appdata));
    }

    // 5. PATH lookup.
    if let Some(p) = which_bw() {
        return Ok(p);
    }
    searched.push("PATH (bw.exe)".to_string());

    Err(AppError::VaultCliNotFound {
        searched_paths: searched,
    })
}

/// `which bw.exe` on PATH (Windows-only).
fn which_bw() -> Option<PathBuf> {
    #[cfg(windows)]
    {
        let exts = std::env::var("PATHEXT").unwrap_or_else(|_| ".EXE".to_string());
        for dir in std::env::split_paths(&std::env::var("PATH").ok()?) {
            for ext in exts.split(';') {
                let candidate = dir.join(format!("bw{ext}"));
                if candidate.is_file() {
                    return Some(candidate);
                }
            }
        }
        None
    }
    #[cfg(not(windows))]
    {
        None
    }
}

/// Check the npm global bin dir (`%APPDATA%\npm`) for bw shims. Returns the
/// first existing `bw.cmd` then `bw.exe`. Independent of PATH so a
/// GUI-launched Deskwarden with a stale PATH still locates a freshly
/// `npm i -g @bitwarden/cli`-installed CLI.
fn find_in_npm_bin(appdata: &str) -> Option<PathBuf> {
    let npm_dir = PathBuf::from(appdata).join("npm");
    for name in ["bw.cmd", "bw.exe"] {
        let p = npm_dir.join(name);
        if p.is_file() {
            return Some(p);
        }
    }
    None
}

/// Build a `bw.exe` Command with the session env (if any) and
/// `CREATE_NO_WINDOW`. Caller adds args.
pub fn bw_command(bw: &PathBuf) -> AppResult<Command> {
    let mut cmd = Command::new(bw);
    // Always pass --nointeraction + --response so we get a parseable envelope.
    cmd.arg("--nointeraction").arg("--response");
    // Inject BW_SESSION env if a session is held (no-op otherwise).
    let _ = session::inject_env(&mut cmd)?;
    // Trust a private CA for self-hosted servers (config `ca_cert_path` /
    // `DESKWARDEN_CA_CERT`). Node's extra-CA hook is the only one that works
    // for every install method, since every `bw` flavour is a Node bundle.
    if let Some(ca) = ca_cert() {
        cmd.env("NODE_EXTRA_CA_CERTS", ca);
    }
    #[cfg(windows)]
    {
        // CREATE_NO_WINDOW so the GUI app doesn't flash a console.
        // `tokio::process::Command::creation_flags` is available on Windows
        // without importing the std CommandExt trait.
        cmd.creation_flags(CREATE_NO_WINDOW);
        // An npm-installed `bw` is a `bw.cmd` shim that resolves `node`
        // from the child PATH. A GUI app inherits Explorer's PATH snapshot,
        // which often predates node's install, so the shim dies with
        // "'node' is not recognized" (exit 1, empty stdout) and every vault
        // command surfaces as a bare VaultCliError. Append the node dirs we
        // can resolve so the shim always finds node.
        ensure_node_on_path(&mut cmd);
    }
    Ok(cmd)
}

/// Append resolvable node directories to the child's PATH (Windows-only).
///
/// Resolution order: the node dir visible to THIS process first (covers a
/// fresh PATH), then the conventional install locations (covers the stale
/// GUI snapshot this function exists for). Duplicates are skipped.
#[cfg(windows)]
pub(crate) fn ensure_node_on_path(cmd: &mut Command) {
    let current = std::env::var("PATH").unwrap_or_default();
    let mut extra: Vec<PathBuf> = Vec::new();

    if let Some(dir) = which_dir_of("node.exe", &current) {
        extra.push(dir);
    }
    for candidate in [r"C:\Program Files\nodejs", r"C:\Program Files (x86)\nodejs"] {
        let p = PathBuf::from(candidate);
        if p.is_dir() {
            extra.push(p);
        }
    }
    if extra.is_empty() {
        return;
    }

    let mut augmented = current;
    for d in &extra {
        let s = d.to_string_lossy();
        if !augmented.split(';').any(|p| p.eq_ignore_ascii_case(&s)) {
            if augmented.is_empty() {
                augmented = s.to_string();
            } else {
                augmented.push(';');
                augmented.push_str(&s);
            }
        }
    }
    cmd.env("PATH", augmented);
}

/// Directory containing `program` on `path` (Windows-only). None if absent.
#[cfg(windows)]
fn which_dir_of(program: &str, path: &str) -> Option<PathBuf> {
    for dir in std::env::split_paths(path) {
        let candidate = dir.join(program);
        if candidate.is_file() {
            return Some(dir);
        }
    }
    None
}

/// Build a `bw.exe` Command preloaded with the master password via the
/// `BW_PASSWORD` env var + `--passwordenv BW_PASSWORD` arg (spec 03 §3.5).
///
/// The official CLI reads the password from the env var named by
/// `--passwordenv`; it does NOT read stdin (see module docs). Keeping the
/// password in the child env avoids the process argument list entirely,
/// matching the `BW_SESSION` posture (spec 03 forbids `--session <key>` for
/// the same reason). The caller still owns the `Zeroizing<String>` and is
/// responsible for zeroizing it on scope exit.
pub fn bw_command_with_password(bw: &PathBuf, password: &Zeroizing<String>) -> AppResult<Command> {
    let mut cmd = bw_command(bw)?;
    cmd.env(PASSWORD_ENV, password.as_str());
    Ok(cmd)
}

/// Spawn the command, capture stdout/stderr, and parse the envelope. Maps
/// non-zero exit / `success:false` into [`AppError`] variants.
///
/// Failures are classified by the stable `errorCode` first, with a sanitized
/// `message` substring match as a fallback for codes we have not enumerated.
/// The raw message is never copied into [`AppError`] context fields.
async fn run_bw_envelope(mut cmd: Command, label: &'static str) -> AppResult<BwResponse> {
    cmd.stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    let started = Instant::now();
    let output = cmd.output().await.map_err(|e| {
        tracing::error!(
            event = "bw.spawn_failed",
            cmd = label,
            error = %e,
            "bw process could not be started"
        );
        AppError::VaultCliError
    })?;
    let duration_ms = started.elapsed().as_millis() as u64;
    let exit_code = output.status.code().unwrap_or(-1);
    let stdout_bytes = output.stdout.len();
    let stderr_bytes = output.stderr.len();

    // Try to parse stdout as the --response envelope. If it isn't valid JSON
    // (older bw, a crash, or an npm shim that could not find node) fall back
    // to VaultCliError -- but log what actually came back, because that raw
    // output is the only clue to the root cause.
    match serde_json::from_slice::<BwResponse>(&output.stdout) {
        Ok(parsed) => {
            if parsed.success {
                tracing::info!(
                    event = "bw.command",
                    cmd = label,
                    duration_ms,
                    exit_code,
                    stdout_bytes,
                    stderr_bytes,
                    key_present = crate::vault::session::is_set(),
                    "bw command finished"
                );
            } else {
                // The failure reason lives in the envelope's free-text
                // message field. It is never logged verbatim (it can echo the
                // account address); it is classified into a stable kind and
                // the scrubbed text is kept as a hint.
                tracing::warn!(
                    event = "bw.command",
                    cmd = label,
                    duration_ms,
                    exit_code,
                    stdout_bytes,
                    stderr_bytes,
                    key_present = crate::vault::session::is_set(),
                    message_kind = message_kind(parsed.message.as_deref()),
                    message = %sanitize_text(parsed.message.as_deref().unwrap_or_default()),
                    stderr_tail = %sanitize_text(&String::from_utf8_lossy(&output.stderr)),
                    "bw command failed"
                );
            }
            Ok(parsed)
        }
        Err(e) => {
            tracing::warn!(
                event = "bw.command",
                cmd = label,
                duration_ms,
                exit_code,
                stdout_bytes,
                stderr_bytes,
                message_kind = "unparsable_response",
                parse_error = %e,
                stdout_tail = %sanitize_text(&String::from_utf8_lossy(&output.stdout)),
                stderr_tail = %sanitize_text(&String::from_utf8_lossy(&output.stderr)),
                "bw response could not be parsed"
            );
            Err(AppError::VaultCliError)
        }
    }
}

/// Run a command and classify a `success:false` envelope into an error.
async fn run_bw(cmd: Command, label: &'static str) -> AppResult<BwResponse> {
    let parsed = run_bw_envelope(cmd, label).await?;

    if parsed.success {
        return Ok(parsed);
    }

    let err = classify_failure(parsed.error_code, parsed.message);
    tracing::debug!(
        event = "bw.failure",
        cmd = label,
        error_code = err.error_code(),
        "bw failure classified"
    );
    Err(err)
}

/// Stable, non-sensitive labels for the CLI's failure messages.
///
/// The CLI reports why a command failed in a free-text message field
/// ("Vault is locked.", "Invalid TOTP code! ..."). That message is never
/// logged verbatim -- it can echo the account address or the server's own
/// copy -- so every message is first mapped to one of these labels. The
/// labels are stable across CLI versions, so they can be grepped and
/// counted, and the AppError mapping is derived from the same function, so
/// the label in the log and the error the user sees can never drift apart.
pub(crate) const KIND_TWO_FACTOR_REQUIRED: &str = "two_factor_required";
pub(crate) const KIND_TWO_FACTOR_INVALID: &str = "two_factor_invalid";
pub(crate) const KIND_TWO_FACTOR_PROVIDER_UNAVAILABLE: &str = "two_factor_provider_unavailable";
pub(crate) const KIND_BAD_CREDENTIALS: &str = "bad_credentials";
pub(crate) const KIND_NOT_LOGGED_IN: &str = "not_logged_in";
pub(crate) const KIND_VAULT_LOCKED: &str = "vault_locked";
pub(crate) const KIND_ALREADY_LOGGED_IN: &str = "already_logged_in";
pub(crate) const KIND_UNKNOWN: &str = "unknown";
pub(crate) const KIND_NO_MESSAGE: &str = "no_message";

/// Classify a CLI failure message into a stable kind.
pub(crate) fn message_kind(message: Option<&str>) -> &'static str {
    let Some(raw) = message else {
        return KIND_NO_MESSAGE;
    };
    let msg = raw.trim().to_lowercase();
    match msg.as_str() {
        "code is required." => KIND_TWO_FACTOR_REQUIRED,
        "login failed. no provider selected." => KIND_TWO_FACTOR_REQUIRED,
        "login failed." => KIND_TWO_FACTOR_INVALID,
        "invalid two factor provider" => KIND_TWO_FACTOR_PROVIDER_UNAVAILABLE,
        _ => {
            // A rejected two-step code. The wording comes from the server, so
            // every provider's phrasing is listed (live-probed 2026-12-26
            // against Vaultwarden).
            if msg.starts_with("invalid totp code")
                || msg.starts_with("token is invalid")
                || msg.starts_with("token has expired")
                || msg.starts_with("no token available")
                || msg.starts_with("two-step token is invalid")
            {
                KIND_TWO_FACTOR_INVALID
            } else if msg.contains("username or password") {
                KIND_BAD_CREDENTIALS
            } else if msg.contains("not logged in") {
                KIND_NOT_LOGGED_IN
            } else if msg.contains("locked") {
                KIND_VAULT_LOCKED
            } else if msg.contains("already logged in") {
                KIND_ALREADY_LOGGED_IN
            } else {
                KIND_UNKNOWN
            }
        }
    }
}

/// Classify a failed `bw` envelope into [`AppError`].
///
/// The `--response` envelope contract, established by live probing on
/// 2026-08-08 (`bw 2026.7.0` + Vaultwarden, `bw login ... --nointeraction
/// --response`):
///
/// | Scenario                                    | Real `message`                              | Maps to                |
/// |---------------------------------------------|---------------------------------------------|------------------------|
/// | Wrong credentials                           | `Username or password is incorrect. Try again` | `VaultAuthFailed`    |
/// | 2FA required, no code provided              | `Code is required.`                         | `VaultTwoFactorRequired` |
/// | 2FA code rejected (server)                  | `Invalid TOTP code! Server time: ... IP: ...` (dynamic suffix) | `VaultTwoFactorInvalid` |
/// | Multiple 2FA providers, non-interactive     | `Login failed. No provider selected.`       | `VaultTwoFactorRequired` |
/// | 2FA still required after code               | `Login failed.`                             | `VaultTwoFactorInvalid` |
///
/// Matching rules per row: exact string for CLI constants, stable prefix for
/// messages with dynamic content, substring only for server-side copy
/// (`Username or password ...`, whose wording differs across servers).
/// The raw `message` is never placed into [`AppError`] fields.
pub fn classify_failure(error_code: Option<i32>, message: Option<String>) -> AppError {
    // Legacy numeric branch (older CLI builds only).
    if error_code == Some(TWO_FACTOR_REQUIRED_CODE) {
        return AppError::VaultTwoFactorRequired {
            providers: vec![TwoFactorProvider {
                method: 0,
                name: "Authenticator".into(),
            }],
        };
    }

    let raw = message.clone().unwrap_or_default().trim().to_string();
    // Transport-level failures reach the server not at all: the CLI wraps
    // Node fetch errors in the envelope (live probe 2026-12-28, bw 2026.7.0):
    // "FetchError: request to <url> failed, reason: connect ECONNREFUSED ...".
    // Those are classified before anything else -- the lowercased text below
    // would otherwise match nothing and end as an opaque VaultCliError.
    if let Some(err) = classify_fetch_error(&raw) {
        return err;
    }

    let msg = raw.to_lowercase();

    // The kind drives the mapping, so the label written to the log and the
    // error surfaced to the frontend always agree.
    match message_kind(message.as_deref()) {
        KIND_TWO_FACTOR_REQUIRED => AppError::VaultTwoFactorRequired {
            providers: vec![TwoFactorProvider {
                method: 0,
                name: "Authenticator".into(),
            }],
        },
        KIND_TWO_FACTOR_INVALID => {
            // The TOTP wording carries the server clock. When it differs
            // from this machine by more than a period, the code was fine
            // and the clock is the problem -- a different fix entirely.
            if let Some(skew) = server_time_skew(&msg) {
                if skew.abs() >= CLOCK_SKEW_THRESHOLD_SECS {
                    return AppError::VaultClockSkew { skew_seconds: skew };
                }
            }
            AppError::VaultTwoFactorInvalid
        }
        KIND_BAD_CREDENTIALS => AppError::VaultAuthFailed,
        KIND_NOT_LOGGED_IN => AppError::VaultSessionInvalid,
        KIND_VAULT_LOCKED => AppError::VaultLocked,
        _ => {
            if msg.contains("logout required before server config update") {
                AppError::VaultServerChangeNeedsLogout
            } else {
                AppError::VaultCliError
            }
        }
    }
}

/// Classify a transport failure wrapped by the CLI in its envelope.
///
/// Shape (live probe 2026-12-28): `FetchError: request to
/// <url> failed, reason: <node error>`. The URL is reduced to its origin so
/// the UI can name the server; the reason collapses into a category, never
/// the raw text. `None` when the message is not a fetch failure.
pub fn classify_fetch_error(message: &str) -> Option<AppError> {
    let lower = message.to_lowercase();
    if !lower.starts_with("fetcherror") {
        return None;
    }
    let url = request_origin(&lower).unwrap_or_default();
    let reason_part = lower.split("reason:").nth(1).unwrap_or(&lower).to_string();

    if is_tls_reason(&reason_part) {
        return Some(AppError::VaultServerTlsRejected { url });
    }

    let reason = if reason_part.contains("econnrefused") {
        "refused"
    } else if reason_part.contains("etimedout")
        || reason_part.contains("timed out")
        || reason_part.contains("timeout")
        || reason_part.contains("ehostunreachable")
        || reason_part.contains("enetunreach")
    {
        "timeout"
    } else if reason_part.contains("enotfound")
        || reason_part.contains("eai_again")
        || reason_part.contains("getaddrinfo")
    {
        "dns"
    } else if reason_part.contains("econnreset")
        || reason_part.contains("epipe")
        || reason_part.contains("socket hang up")
        || reason_part.contains("econnaborted")
    {
        "reset"
    } else {
        "network"
    };
    Some(AppError::VaultServerUnreachable {
        url,
        reason: reason.to_string(),
    })
}

/// `request to <url> failed` → `scheme://host[:port]` of that URL.
fn request_origin(lower: &str) -> Option<String> {
    let rest = lower.split("request to").nth(1)?.trim();
    let url = rest.split(" failed").next()?.trim();
    let (scheme, host) = url.split_once("://")?;
    let host = host.split(['/', ' ', '?']).next()?.trim_end_matches(':');
    if scheme.is_empty() || host.is_empty() {
        return None;
    }
    Some(format!("{scheme}://{host}"))
}

/// Node/OpenSSL certificate verification failures, by their stable reason
/// codes and the two phrasings Node emits (`UNABLE_TO_VERIFY_LEAF_SIGNATURE`,
/// `self signed certificate`, ...).
fn is_tls_reason(reason: &str) -> bool {
    const NEEDLES: [&str; 14] = [
        "certificate",
        "cert_",
        "self signed",
        "self-signed",
        "ssl",
        "tls",
        "unable_to_verify",
        "depth_zero",
        "altname",
        "handshake",
        "unknown ca",
        "bad certificate",
        "expired",
        "keyusage",
    ];
    NEEDLES.iter().any(|n| reason.contains(n))
}

/// Parse the server clock out of the rejected-TOTP wording
/// (`invalid totp code! server time: 2026-08-08 09:07:39 utc ip: ...`) and
/// return `server - local` in seconds. `None` when no server time is quoted.
pub fn server_time_skew(lower_msg: &str) -> Option<i64> {
    let rest = lower_msg.split("server time:").nth(1)?.trim();
    let ts: String = rest
        .chars()
        .take_while(|c| c.is_ascii_digit() || *c == '-' || *c == ' ' || *c == ':')
        .collect();
    let server = chrono::NaiveDateTime::parse_from_str(ts.trim(), "%Y-%m-%d %H:%M:%S").ok()?;
    let server_ts = server.and_utc().timestamp();
    Some(server_ts - chrono::Utc::now().timestamp())
}

/// `bw status --raw`. Returns the parsed [`VaultStatus`].
///
/// Envelope shape (live-probed 2026-08-08, `bw 2026.7.0`): the status object
/// nests as `data.template` under an `object: "template"` wrapper; older CLI
/// builds put it directly on `data`. Both shapes are handled.
pub async fn status(bw: &PathBuf) -> AppResult<VaultStatus> {
    let mut cmd = bw_command(bw)?;
    cmd.args(["status"]);
    let resp = run_bw(cmd, "status").await?;

    // `bw status` data is the status object itself (older CLI) or nested
    // under `data.template` (2026.7.0).
    let tpl = resp
        .data
        .get("template")
        .cloned()
        .unwrap_or_else(|| resp.data.clone());
    let state_str = tpl
        .get("status")
        .and_then(|v| v.as_str())
        .unwrap_or("unauthenticated");
    let state = VaultState::from_status_str(state_str)?;
    let server_url = tpl
        .get("serverUrl")
        .and_then(|v| v.as_str())
        .filter(|s| !s.is_empty())
        .map(String::from);
    let user_email = tpl
        .get("userEmail")
        .and_then(|v| v.as_str())
        .filter(|s| !s.is_empty())
        .map(String::from);
    Ok(VaultStatus {
        state,
        server_url,
        user_email,
    })
}

/// `bw login <email> --passwordenv BW_PASSWORD [--method <m> --code <code>]`.
///
/// The master password is delivered via the `BW_PASSWORD` env var + the
/// `--passwordenv` flag; `bw` reads it from there rather than from a positional
/// argument or stdin (see [`bw_command_with_password`]).
///
/// # Two-step login
///
/// `--method` selects the two-step provider (Bitwarden's
/// `TwoFactorProviderType`: 0 = Authenticator/TOTP, 1 = Email, 2 = Duo,
/// 3 = YubiKey) and `--code` carries the code the user produced. Both are
/// forwarded verbatim — the CLI owns the conversation with the server:
///
/// * `--code` without `--method` → the CLI auto-selects the account's single
///   enrolled provider (`login.command.ts`: `selectedProvider == null` →
///   `twoFactorProviders.length === 1` → take it).
/// * `--method <m>` naming a provider the account does not use → the CLI
///   answers `"Login failed. No provider selected."`.
/// * `--method 1` (Email) without `--code` → the CLI asks the server to
///   deliver a verification email and then reports `"Code is required."`.
///
/// The CLI never reports the account's enrolled provider list in the
/// `--response` envelope, so the app offers every provider it can drive and
/// lets the CLI/server adjudicate (spec 03 §3.5, 08 §3.3).
pub async fn login(
    bw: &PathBuf,
    email: &str,
    password: &Zeroizing<String>,
    method: Option<u8>,
    code: Option<&str>,
) -> AppResult<LoginOutcome> {
    let mut cmd = bw_command_with_password(bw, password)?;
    cmd.args(["login", email, "--passwordenv", PASSWORD_ENV]);
    if let Some(m) = method {
        let m = m.to_string();
        cmd.args(["--method", m.as_str()]);
    }
    if let Some(c) = code {
        cmd.args(["--code", c]);
    }
    // Inspect the envelope directly: a failure may still be recoverable
    // (see the "already logged in" handling below).
    let resp = run_bw_envelope(cmd, "login").await?;

    if resp.success {
        // Session key is in data.raw on successful login.
        if let Some(raw) = resp.data.get("raw").and_then(|v| v.as_str()) {
            if !raw.is_empty() {
                session::set(raw.as_bytes().to_vec())?;
                return Ok(LoginOutcome::LoggedIn);
            }
        }
        // Success without a session key would leave the app without one.
        // Fall back to an explicit unlock so the vault is always usable.
        unlock(bw, password).await?;
        return Ok(LoginOutcome::LoggedIn);
    }

    // The CLI keeps the account between runs, so logging in again for the
    // same account is answered with "You are already logged in as <email>."
    // (live probe 2026-12-26, `bw 2026.7.0`). The intent of a login is to
    // end up with an unlocked session, so unlock the existing account with
    // the same master password instead of failing with an opaque CLI error.
    if let Some(existing) = already_logged_in_email(&resp.message) {
        if existing.eq_ignore_ascii_case(email) {
            unlock(bw, password).await?;
            return Ok(LoginOutcome::LoggedIn);
        }
        // A different account is already in the CLI — the credentials the
        // user typed do not apply to it.
        return Err(AppError::VaultAuthFailed);
    }

    let msg = resp
        .message
        .clone()
        .unwrap_or_default()
        .trim()
        .to_lowercase();

    // "Code is required." — the CLI picked a two-step method but no code was
    // supplied. With `--method 1` (Email) and no code the CLI has just
    // requested the verification email (see the CLI's login command), so the
    // app can tell the user to expect it.
    //
    // Without `--method` the CLI auto-selects the account's only enrolled
    // provider, so this answer means "one code is missing" and the app must
    // ask for it.
    if msg == "code is required." {
        if method == Some(TWO_FACTOR_EMAIL) && code.is_none() {
            return Ok(LoginOutcome::TwoFactorCodeSent {
                method: TWO_FACTOR_EMAIL,
            });
        }
        return Err(AppError::VaultTwoFactorRequired {
            providers: supported_two_factor_providers(),
        });
    }

    // "Login failed. No provider selected." — the account has more than one
    // two-step method enrolled and the requested one is not among them.
    //
    // The CLI only reaches that answer in two situations, and the app must
    // react differently to each:
    //
    // * the caller named a method → that method is not enrolled → the user
    //   has to pick another one (`VaultTwoFactorMethodUnavailable`).
    // * the caller named no method → the account has several providers and
    //   the app cannot know which one → the user has to choose
    //   (`VaultTwoFactorRequired`, the provider picker is rendered).
    if msg == "login failed. no provider selected." {
        return match method {
            Some(m) => Err(AppError::VaultTwoFactorMethodUnavailable { method: m }),
            None => Err(AppError::VaultTwoFactorRequired {
                providers: supported_two_factor_providers(),
            }),
        };
    }

    // The server refuses a provider the account does not use
    // (`twofactor_auth`: "Invalid two factor provider"). The CLI only
    // forwards a provider it picked itself, so this means the account's
    // enrolled set changed under us — the user has to pick another method.
    if msg == "invalid two factor provider" {
        return Err(AppError::VaultTwoFactorMethodUnavailable {
            method: method.unwrap_or_default(),
        });
    }

    Err(classify_failure(resp.error_code, resp.message))
}

/// Refine a failed `bw login` error with what `bw status` knows about the
/// CLI profile.
///
/// `bw` silently falls back to Bitwarden cloud when no server is configured
/// (`serverUrl: null`), so a self-hosted (or EU) account fails with a generic
/// "Username or password is incorrect". When the profile is unauthenticated
/// and has no server, surface
/// [`AppError::VaultServerUnconfigured`] instead — the UI then offers the
/// region/server picker and retries the sign-in. Any other failure, a
/// configured server, or a profile that already holds an account (whose auth
/// failure is an account conflict, not a server guess) is left untouched.
pub fn refine_login_error(err: AppError, status: Option<&VaultStatus>) -> AppError {
    match (err, status) {
        (AppError::VaultAuthFailed, Some(st))
            if st.state == VaultState::Unauthenticated && st.server_url.is_none() =>
        {
            AppError::VaultServerUnconfigured {
                url: DEFAULT_CLOUD_URL.to_string(),
            }
        }
        (other, _) => other,
    }
}

/// Extract the account email from the CLI's "already logged in" message.
/// Live shape (`bw 2026.7.0`): `You are already logged in as <email>.`
fn already_logged_in_email(message: &Option<String>) -> Option<String> {
    let msg = message.as_deref()?.trim();
    let rest = msg.strip_prefix("You are already logged in as ")?;
    let email = rest.trim().trim_end_matches('.').trim();
    if email.is_empty() {
        None
    } else {
        Some(email.to_string())
    }
}

/// `bw unlock --passwordenv BW_PASSWORD`. Captures the session key from the
/// `--response` envelope's `data.raw` (NOT `--raw`, which is overridden by
/// `--response` — see spec 03 deviation note).
pub async fn unlock(bw: &PathBuf, password: &Zeroizing<String>) -> AppResult<()> {
    let mut cmd = bw_command_with_password(bw, password)?;
    cmd.args(["unlock", "--passwordenv", PASSWORD_ENV]);
    let resp = run_bw(cmd, "unlock").await?;
    let raw = resp
        .data
        .get("raw")
        .and_then(|v| v.as_str())
        .ok_or(AppError::VaultAuthFailed)?;
    if raw.is_empty() {
        return Err(AppError::VaultAuthFailed);
    }
    session::set(raw.as_bytes().to_vec())?;
    Ok(())
}

/// `bw --version` → the CLI's version string (e.g. `2026.7.0`).
///
/// Plain text output, no envelope — so this bypasses [`run_bw`].
pub async fn version(bw: &PathBuf) -> AppResult<String> {
    let mut cmd = bw_command(bw)?;
    cmd.arg("--version");
    let output = cmd
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .output()
        .await
        .map_err(|_| AppError::VaultCliError)?;
    let v = String::from_utf8_lossy(&output.stdout).trim().to_string();
    if v.is_empty() {
        return Err(AppError::VaultCliError);
    }
    Ok(v)
}

/// `bw config server <url>`. The CLI persists the URL in its profile
/// (`data.json`), so every later `bw` spawn — ours and the user's own —
/// talks to that server. Refused while an account is still logged in
/// (`VaultServerChangeNeedsLogout`).
pub async fn config_server(bw: &PathBuf, url: &str) -> AppResult<()> {
    let mut cmd = bw_command(bw)?;
    cmd.args(["config", "server", url]);
    run_bw(cmd, "config server").await.map(|_| ())
}

/// `bw lock`. Clears the in-memory session on success.
pub async fn lock(bw: &PathBuf) -> AppResult<()> {
    let mut cmd = bw_command(bw)?;
    cmd.args(["lock"]);
    run_bw(cmd, "lock").await?;
    session::clear();
    Ok(())
}

/// `bw logout`. Clears the in-memory session on success.
pub async fn logout(bw: &PathBuf) -> AppResult<()> {
    let mut cmd = bw_command(bw)?;
    cmd.args(["logout"]);
    run_bw(cmd, "logout").await?;
    session::clear();
    Ok(())
}

/// `bw sync`.
pub async fn sync(bw: &PathBuf) -> AppResult<()> {
    let mut cmd = bw_command(bw)?;
    cmd.args(["sync"]);
    run_bw(cmd, "sync").await.map(|_| ())
}

/// `bw list items` → decrypted [`CipherResponse`] list. Caller converts to
/// summaries and zeroizes the full struct.
///
/// Envelope shape (live-probed 2026-08-08, `bw 2026.7.0`): the item array
/// nests as `data.data` under an `object: "list"` wrapper. A bare-array
/// envelope is accepted as a fallback for older CLI builds.
pub async fn list_items(bw: &PathBuf) -> AppResult<Vec<CipherResponse>> {
    let mut cmd = bw_command(bw)?;
    cmd.args(["list", "items"]);
    let resp = run_bw(cmd, "list items").await?;
    let list = match resp.data.get("object").and_then(|v| v.as_str()) {
        Some("list") => resp
            .data
            .get("data")
            .cloned()
            .unwrap_or(serde_json::Value::Null),
        _ => resp.data,
    };
    if list.is_array() {
        serde_json::from_value(list).map_err(|_| AppError::VaultListFailed)
    } else {
        Err(AppError::VaultListFailed)
    }
}

/// `bw get password <id>` → the plaintext password, returned in a
/// [`Zeroizing`] wrapper so it is wiped on drop.
///
/// `bw get password` returns a `StringResponse` envelope (see
/// jslib `stringResponse.ts`): `{ success, data: { object: "string", data:
/// "<password>" } }`. The password string lives at `data.data` (the inner
/// `StringResponse.data` field), NOT at `data.raw` — the latter never existed
/// and silently produced `VaultItemNotFound` for every password fetch.
pub async fn get_password(bw: &PathBuf, item_id: &str) -> AppResult<Zeroizing<String>> {
    let mut cmd = bw_command(bw)?;
    cmd.args(["get", "password", item_id]);
    let resp = run_bw(cmd, "get password").await?;
    let pw = extract_string_response_data(&resp.data).ok_or(AppError::VaultItemNotFound {
        item_id: item_id.to_string(),
    })?;
    if pw.is_empty() {
        return Err(AppError::AutofillNoPassword {
            item_id: item_id.to_string(),
        });
    }
    Ok(Zeroizing::new(pw.to_string()))
}

/// Extract the payload string from a `--response` envelope's `data` field
/// produced by a CLI command that returns `StringResponse` (e.g.
/// `bw get password`/`username`/`uri`/`totp`). The shape is
/// `{ object: "string", data: "<payload>" }`; some legacy shapes inline the
/// string directly, so we fall back to treating `data` itself as a string.
pub(crate) fn extract_string_response_data(data: &serde_json::Value) -> Option<&str> {
    data.get("data")
        .and_then(|v| v.as_str())
        .or_else(|| data.as_str())
}

/// `bw get item <id>` then extract `login.username` (avoids a second spawn
/// for username by reusing the item fetch — but `bw get totp`/`username`
/// convenience commands exist; use `bw get item` for a single source of
/// truth and parse the login).
pub async fn get_username(bw: &PathBuf, item_id: &str) -> AppResult<String> {
    let mut cmd = bw_command(bw)?;
    cmd.args(["get", "item", item_id]);
    let resp = run_bw(cmd, "get item").await?;
    let username = resp
        .data
        .get("login")
        .and_then(|l| l.get("username"))
        .and_then(|v| v.as_str());
    match username {
        Some(u) if !u.is_empty() => Ok(u.to_string()),
        _ => Err(AppError::AutofillNoUsername {
            item_id: item_id.to_string(),
        }),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::vault::models::CipherSummary;

    /// Real `bw status --response` envelope (live-probed 2026-08-08,
    /// `bw 2026.7.0`): the status object nests under `data.template`.
    #[test]
    fn parses_real_status_envelope_template_shape() {
        let envelope = serde_json::json!({
            "success": true,
            "data": {
                "object": "template",
                "template": {
                    "serverUrl": "https://vaultwarden.bytehome.fun",
                    "lastSync": "2026-08-08T09:09:57.292Z",
                    "userEmail": "zmrenwu@163.com",
                    "userId": "7236f4e2-abb0-4a9c-a243-07430e1bbf9a",
                    "status": "locked"
                }
            }
        });
        let env: BwResponse = serde_json::from_value(envelope).unwrap();
        assert!(env.success);
        let tpl = env.data.get("template").cloned().unwrap_or(env.data);
        let state = VaultState::from_status_str(
            tpl.get("status")
                .and_then(|v| v.as_str())
                .unwrap_or("unauthenticated"),
        )
        .unwrap();
        assert_eq!(state, VaultState::Locked);
        assert_eq!(
            tpl.get("userEmail").and_then(|v| v.as_str()),
            Some("zmrenwu@163.com")
        );
    }

    /// The CLI refuses a second login for an account it already holds
    /// (`base-program.ts` `exitIfAuthed`): "You are already logged in as
    /// <email>." The message must be recognised so the app can unlock the
    /// existing account instead of failing with an opaque CLI error.
    #[test]
    fn recognises_already_logged_in_message() {
        let msg = Some("You are already logged in as deskwarden.e2e@example.com.".to_string());
        assert_eq!(
            already_logged_in_email(&msg).as_deref(),
            Some("deskwarden.e2e@example.com")
        );
        assert!(already_logged_in_email(&Some("Code is required.".into())).is_none());
        assert!(already_logged_in_email(&None).is_none());
    }

    /// A fixture that mimics `bw list items --response` output, used to
    /// verify the envelope + cipher parsing path without spawning bw.
    #[test]
    fn parses_list_response_envelope() {
        let payload = serde_json::json!({
            "success": true,
            "data": [{
                "id": "i1", "type": 1, "name": "n", "favorite": false,
                "login": { "username": "u", "password": "p", "totp": null, "uris": [] },
                "fields": [], "collectionIds": [], "revisionDate": "x"
            }],
            "message": null
        });
        let env: BwResponse = serde_json::from_value(payload).unwrap();
        assert!(env.success);
        let items: Vec<CipherResponse> = serde_json::from_value(env.data).unwrap();
        assert_eq!(items.len(), 1);
        assert_eq!(
            items[0].login.as_ref().unwrap().password.as_deref(),
            Some("p")
        );
    }

    /// `bw get password` returns a `StringResponse` envelope — the password
    /// lives at `data.data` (the inner field), NOT `data.raw`. The previous
    /// implementation read `data.raw` (a `MessageResponse` field that does not
    /// exist on `StringResponse`), which silently failed every password fetch.
    /// This test pins the correct shape against the live CLI (jslib
    /// `stringResponse.ts`: `{ object: "string", data }`).
    #[test]
    fn extracts_password_from_string_response_envelope() {
        // Shape produced by `bw get password <id> --response`.
        let payload = serde_json::json!({
            "success": true,
            "data": { "object": "string", "data": "S3cr3t!P@ss" },
            "message": null
        });
        let env: BwResponse = serde_json::from_value(payload).unwrap();
        assert_eq!(extract_string_response_data(&env.data), Some("S3cr3t!P@ss"));
    }

    /// Regression guard: `data.raw` is a `MessageResponse` field (login/unlock
    /// session keys), not a `StringResponse` field. Reading it for a
    /// `get password` envelope must yield nothing.
    #[test]
    fn string_response_has_no_raw_field() {
        let payload = serde_json::json!({
            "success": true,
            "data": { "object": "string", "data": "pw" }
        });
        let env: BwResponse = serde_json::from_value(payload).unwrap();
        assert!(env.data.get("raw").is_none());
    }

    /// Legacy fallback: some envelope shapes inline the string directly as
    /// `data` instead of nesting under `StringResponse`.
    #[test]
    fn extracts_password_from_inline_string_data() {
        let payload = serde_json::json!({ "success": true, "data": "inline-pw" });
        let env: BwResponse = serde_json::from_value(payload).unwrap();
        assert_eq!(extract_string_response_data(&env.data), Some("inline-pw"));
    }

    /// `--response` failures historically carried a stable numeric
    /// `errorCode`; code 6 meant a second factor is required. Current CLI
    /// builds never emit `errorCode` (the field is declared but never
    /// assigned), so this branch is kept as a legacy fallback.
    #[test]
    fn two_factor_envelope_carries_error_code() {
        let payload = serde_json::json!({
            "success": false,
            "data": serde_json::Value::Null,
            "message": "Login failed.",
            "errorCode": TWO_FACTOR_REQUIRED_CODE,
        });
        let env: BwResponse = serde_json::from_value(payload).unwrap();
        assert!(!env.success);
        // The classifier keys off errorCode, not the localized message —
        // note the message contains no "two-factor"/"2fa" substring.
        assert_eq!(env.error_code, Some(TWO_FACTOR_REQUIRED_CODE));
        assert!(!env.message.unwrap().to_lowercase().contains("two-factor"));
    }

    /// A response without `errorCode` still deserializes (serde default) and
    /// falls through to the message-substring fallback path in `run_bw`.
    #[test]
    fn envelope_tolerates_missing_error_code() {
        let payload = serde_json::json!({
            "success": false,
            "data": serde_json::Value::Null,
            "message": "Invalid master password.",
        });
        let env: BwResponse = serde_json::from_value(payload).unwrap();
        assert_eq!(env.error_code, None);
    }

    // -----------------------------------------------------------------
    // Real-envelope fixtures. Captured live on 2026-08-08 against
    // `bw 2026.7.0` + Vaultwarden (`bw login ... --nointeraction
    // --response`); the server IP in the TOTP fixture is replaced with a
    // placeholder.
    // -----------------------------------------------------------------

    #[test]
    fn two_factor_required_from_real_cli_message() {
        let err = classify_failure(None, Some("Code is required.".into()));
        assert!(matches!(err, AppError::VaultTwoFactorRequired { .. }));
    }

    /// The quoted server time is "now" (the 2026-08-08 fixture would read as
    /// a five-month clock skew today), so this pins the plain rejection.
    #[test]
    fn invalid_totp_from_real_cli_message() {
        let now = chrono::Utc::now().format("%Y-%m-%d %H:%M:%S").to_string();
        let err = classify_failure(
            None,
            Some(format!(
                "Invalid TOTP code! Server time: {now} UTC IP: 192.0.2.1"
            )),
        );
        assert!(matches!(err, AppError::VaultTwoFactorInvalid));
    }

    /// The e-mail two-step provider rejects a wrong code with a different
    /// wording than the authenticator does (live-probed 2026-12-26 against
    /// Vaultwarden: `email::validate_email_code_str` -> "Token is invalid!").
    #[test]
    fn invalid_email_code_from_real_server_message() {
        let err = classify_failure(None, Some("Token is invalid! IP: 172.19.0.1".into()));
        assert!(matches!(err, AppError::VaultTwoFactorInvalid));
    }

    /// A mail code that was already used or has expired.
    #[test]
    fn expired_or_used_email_code_is_a_two_factor_failure() {
        for msg in [
            "Token has expired",
            "No token available! IP: 172.19.0.1",
            "Two-step token is invalid. Try again.",
        ] {
            let err = classify_failure(None, Some(msg.into()));
            assert!(
                matches!(err, AppError::VaultTwoFactorInvalid),
                "{msg} must map to VaultTwoFactorInvalid"
            );
        }
    }

    #[test]
    fn wrong_credentials_from_real_cli_message() {
        let err = classify_failure(
            None,
            Some("Username or password is incorrect. Try again".into()),
        );
        assert!(matches!(err, AppError::VaultAuthFailed));
    }

    #[test]
    fn multi_provider_2fa_from_cli_constant() {
        let err = classify_failure(None, Some("Login failed. No provider selected.".into()));
        assert!(matches!(err, AppError::VaultTwoFactorRequired { .. }));
    }

    #[test]
    fn code_rejected_after_submit_from_cli_constant() {
        let err = classify_failure(None, Some("Login failed.".into()));
        assert!(matches!(err, AppError::VaultTwoFactorInvalid));
    }

    #[test]
    fn legacy_error_code_still_classifies_two_factor() {
        let err = classify_failure(Some(6), None);
        assert!(matches!(err, AppError::VaultTwoFactorRequired { .. }));
    }

    /// Full real `bw list items --response` envelope, captured live on
    /// 2026-08-08 against `bw 2026.7.0` + Vaultwarden. The unicode item's
    /// password is a PowerShell-pipe mojibake sample; Rust reads raw bytes so
    /// this only validates structure, not byte fidelity.
    #[test]
    fn parses_real_list_envelope_with_nested_list_data() {
        let envelope = serde_json::json!({
            "success": true,
            "data": {
                "object": "list",
                "data": [
                    {
                        "type": 1, "name": "deskwarden", "favorite": false, "reprompt": 0,
                        "id": "727dbb2f-1716-400a-af52-8df30810379a", "collectionIds": [],
                        "object": "item", "fields": [],
                        "login": { "uris": [], "fido2Credentials": [], "username": "deskwarden",
                                   "password": "111111", "passwordRevisionDate": null },
                        "passwordHistory": [], "creationDate": "2026-08-08T08:19:39.189Z",
                        "revisionDate": "2026-08-08T08:19:39.190Z", "attachments": []
                    },
                    {
                        "type": 1, "name": "unicode", "favorite": false, "reprompt": 0,
                        "id": "1c89362b-024b-4120-bc7a-8d39da6ccd33", "collectionIds": [],
                        "object": "item", "fields": [],
                        "login": { "uris": [], "fido2Credentials": [], "username": "unicode",
                                   "password": "瀵嗙⒓脛枚9!@#", "passwordRevisionDate": null },
                        "passwordHistory": [], "creationDate": "2026-08-08T08:20:08.453Z",
                        "revisionDate": "2026-08-08T08:20:08.455Z", "attachments": []
                    }
                ]
            }
        });
        let env: BwResponse = serde_json::from_value(envelope).unwrap();
        assert!(env.success);
        // The item array must be extracted from the `object: "list"` wrapper.
        let items: Vec<CipherResponse> =
            serde_json::from_value(env.data.get("data").cloned().unwrap()).unwrap();
        assert_eq!(items.len(), 2);
        let summaries: Vec<CipherSummary> = items.into_iter().map(|c| c.into_summary()).collect();
        assert_eq!(summaries[0].name, "deskwarden");
        assert_eq!(summaries[0].username.as_deref(), Some("deskwarden"));
        assert_eq!(summaries[1].name, "unicode");
        // Summaries must never carry passwords.
        let serialized = serde_json::to_string(&summaries).unwrap();
        assert!(!serialized.contains("111111"));
    }

    /// Write a fixture file the way `bw --response` would, for future
    /// integration tests (marked #[ignore] so they don't run in CI).
    #[test]
    #[ignore = "integration: requires bw.exe installed and logged in"]
    fn ignored_status_spawn() {
        // Placeholder; real integration tests live in tests/ and are tagged
        // #[ignore] so CI (no bw login) skips them.
    }

    /// A GUI app inherits Explorer's PATH snapshot, which can predate node's
    /// install. The npm `bw.cmd` shim resolves `node` from that PATH, so a
    /// stale snapshot used to kill every vault command (exit 1, empty
    /// stdout → VaultCliError). `bw_command` must append the node dirs so the
    /// shim still runs. Skipped when no npm-installed bw exists on the host.
    #[tokio::test]
    async fn stale_path_bw_spawn_finds_node() {
        let bw = match super::find_bw_program() {
            Ok(p) if p.ends_with("bw.cmd") => p,
            _ => return, // npm shim not installed here; nothing to prove.
        };
        let mut cmd = Command::new(&bw);
        cmd.args(["--nointeraction", "--response", "status"]);
        // Simulate the stale GUI snapshot: system dirs only, then let
        // bw_command's augmentation re-add the node dirs.
        cmd.env_clear();
        cmd.env("PATH", r"C:\Windows\System32;C:\Windows");
        cmd.env("PATHEXT", ".COM;.EXE;.BAT;.CMD");
        cmd.env("APPDATA", std::env::var("APPDATA").unwrap());
        cmd.env("USERPROFILE", std::env::var("USERPROFILE").unwrap());
        cmd.env("LOCALAPPDATA", std::env::var("LOCALAPPDATA").unwrap());
        cmd.env("SystemRoot", std::env::var("SystemRoot").unwrap());
        cmd.env("TEMP", std::env::var("TEMP").unwrap());
        cmd.env("ComSpec", std::env::var("ComSpec").unwrap());
        super::ensure_node_on_path(&mut cmd);
        cmd.stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        let out = cmd.output().await.expect("spawn ok");
        assert!(
            out.status.success(),
            "bw.cmd failed under a stale PATH: {}",
            String::from_utf8_lossy(&out.stderr)
        );
        let parsed: serde_json::Value =
            serde_json::from_slice(&out.stdout).expect("stdout must be the --response envelope");
        assert!(
            parsed.get("success").and_then(|v| v.as_bool()) == Some(true),
            "envelope: {parsed}; stderr: {}",
            String::from_utf8_lossy(&out.stderr)
        );
    }

    // -----------------------------------------------------------------
    // Transport / TLS / clock failures (live-probed 2026-12-28, `bw 2026.7.0`:
    // an unreachable server is reported inside the --response envelope as
    // `FetchError: request to <url> failed, reason: <node error>`).
    // -----------------------------------------------------------------

    /// A closed port answers `ECONNREFUSED` within a second; the message
    /// carries the full request URL, of which only the origin is reported.
    #[test]
    fn refused_connection_maps_to_server_unreachable() {
        let err = classify_fetch_error(
            "FetchError: request to https://127.0.0.1:9/identity/accounts/prelogin/password failed, reason: connect ECONNREFUSED 127.0.0.1:9",
        )
        .unwrap();
        match err {
            AppError::VaultServerUnreachable { url, reason } => {
                assert_eq!(url, "https://127.0.0.1:9");
                assert_eq!(reason, "refused");
            }
            other => panic!("expected VaultServerUnreachable, got {other:?}"),
        }
        assert_eq!(
            AppError::VaultServerUnreachable {
                url: String::new(),
                reason: String::new()
            }
            .error_code(),
            "VAULT_SERVER_UNREACHABLE"
        );
    }

    /// A non-routable address dies with `ETIMEDOUT` after ~20 s — the usual
    /// symptom of a cloud server that is not reachable from the current
    /// network, or a wrong self-hosted URL.
    #[test]
    fn timeout_maps_to_server_unreachable_timeout() {
        let err = classify_fetch_error(
            "FetchError: request to https://10.255.255.1/identity/accounts/prelogin/password failed, reason: connect ETIMEDOUT 10.255.255.1:443",
        )
        .unwrap();
        assert!(matches!(
            err,
            AppError::VaultServerUnreachable { ref reason, .. } if reason == "timeout"
        ));
    }

    /// Node's certificate failures must not be mistaken for a network
    /// outage: the fix is to trust the CA, not to fix the connection.
    #[test]
    fn certificate_failures_map_to_tls_rejected() {
        for reason in [
            "unable to verify the first certificate",
            "self signed certificate in certificate chain",
            "write EPROTO ...SSL routines:ssl3_get_server_certificate:certificate verify failed",
            "Hostname/IP does not match certificate's altnames: Host/IP is not in the cert's altnames: DNS:localhost",
        ] {
            let msg = format!(
                "FetchError: request to https://localhost:8443/identity/accounts/prelogin/password failed, reason: {reason}"
            );
            let err = classify_fetch_error(&msg).unwrap();
            assert!(
                matches!(err, AppError::VaultServerTlsRejected { ref url } if url == "https://localhost:8443"),
                "{reason} must map to VaultServerTlsRejected"
            );
        }
    }

    /// The failure goes through `classify_failure` like every other envelope.
    #[test]
    fn classify_failure_routes_fetch_errors() {
        let err = classify_failure(
            None,
            Some("FetchError: request to https://vault.example.com/x failed, reason: getaddrinfo ENOTFOUND vault.example.com".into()),
        );
        assert!(matches!(
            err,
            AppError::VaultServerUnreachable { ref reason, .. } if reason == "dns"
        ));
        // Unrelated failures are left to the other branches.
        assert!(classify_fetch_error("Code is required.").is_none());
    }

    /// The rejected-TOTP wording quotes the server clock. A drift beyond one
    /// period is a clock problem, not a typo — say so instead of "invalid
    /// code". The fixture's server time is computed relative to now so the
    /// test never goes stale.
    #[test]
    fn totp_rejection_with_clock_drift_reports_skew() {
        let drifted = (chrono::Utc::now() - chrono::Duration::seconds(95))
            .format("%Y-%m-%d %H:%M:%S")
            .to_string();
        let msg = format!("Invalid TOTP code! Server time: {drifted} UTC IP: 192.0.2.1");
        match classify_failure(None, Some(msg)) {
            AppError::VaultClockSkew { skew_seconds } => {
                assert!((-100..=-90).contains(&skew_seconds), "skew {skew_seconds}");
            }
            other => panic!("expected VaultClockSkew, got {other:?}"),
        }
        // Within a period the code itself is what the server disliked.
        let fresh = chrono::Utc::now().format("%Y-%m-%d %H:%M:%S").to_string();
        let err = classify_failure(
            None,
            Some(format!(
                "Invalid TOTP code! Server time: {fresh} UTC IP: 192.0.2.1"
            )),
        );
        assert!(matches!(err, AppError::VaultTwoFactorInvalid));
        assert!(server_time_skew("invalid totp code! ip: 1.2.3.4").is_none());
    }

    /// `bw config server` refuses to switch servers while an account is
    /// logged in; the UI offers a logout for that case.
    #[test]
    fn server_change_while_logged_in_needs_logout() {
        let err = classify_failure(
            None,
            Some("Logout required before server config update.".into()),
        );
        assert!(matches!(err, AppError::VaultServerChangeNeedsLogout));
    }

    #[test]
    fn unconfigured_profile_auth_failure_becomes_server_unconfigured() {
        let unconfigured = VaultStatus {
            state: VaultState::Unauthenticated,
            server_url: None,
            user_email: None,
        };
        match refine_login_error(AppError::VaultAuthFailed, Some(&unconfigured)) {
            AppError::VaultServerUnconfigured { url } => {
                assert_eq!(url, DEFAULT_CLOUD_URL);
            }
            other => panic!("expected VaultServerUnconfigured, got {other:?}"),
        }
    }

    #[test]
    fn refine_login_error_keeps_other_outcomes() {
        let unconfigured = VaultStatus {
            state: VaultState::Unauthenticated,
            server_url: None,
            user_email: None,
        };
        let configured = VaultStatus {
            server_url: Some("https://vault.example.com".into()),
            ..unconfigured.clone()
        };
        let locked = VaultStatus {
            state: VaultState::Locked,
            ..unconfigured.clone()
        };

        // A configured server keeps the credential error.
        assert!(matches!(
            refine_login_error(AppError::VaultAuthFailed, Some(&configured)),
            AppError::VaultAuthFailed
        ));
        // A logged-in profile failing auth is an account conflict, not a
        // missing server.
        assert!(matches!(
            refine_login_error(AppError::VaultAuthFailed, Some(&locked)),
            AppError::VaultAuthFailed
        ));
        // Unknown status (status probe failed) keeps the original error.
        assert!(matches!(
            refine_login_error(AppError::VaultAuthFailed, None),
            AppError::VaultAuthFailed
        ));
        // Only auth failures are refined.
        assert!(matches!(
            refine_login_error(AppError::VaultTwoFactorInvalid, Some(&unconfigured)),
            AppError::VaultTwoFactorInvalid
        ));
    }

    #[test]
    fn find_in_npm_bin_prefers_cmd_shim() {
        let tmp = std::env::temp_dir().join("deskwarden-npm-test");
        let _ = std::fs::remove_dir_all(&tmp);
        std::fs::create_dir_all(tmp.join("npm")).unwrap();
        let appdata = tmp.to_str().unwrap();
        assert!(super::find_in_npm_bin(appdata).is_none());
        std::fs::write(tmp.join("npm").join("bw"), b"#!/bin/sh").unwrap();
        assert!(super::find_in_npm_bin(appdata).is_none());
        std::fs::write(tmp.join("npm").join("bw.cmd"), b"@echo off").unwrap();
        let found = super::find_in_npm_bin(appdata).unwrap();
        assert!(found.ends_with("bw.cmd"));
        let _ = std::fs::remove_dir_all(&tmp);
    }

    #[test]
    fn message_kind_labels_every_known_failure() {
        assert_eq!(message_kind(None), KIND_NO_MESSAGE);
        assert_eq!(message_kind(Some("Vault is locked.")), KIND_VAULT_LOCKED);
        assert_eq!(
            message_kind(Some("Code is required.")),
            KIND_TWO_FACTOR_REQUIRED
        );
        assert_eq!(
            message_kind(Some("Login failed. No provider selected.")),
            KIND_TWO_FACTOR_REQUIRED
        );
        assert_eq!(message_kind(Some("Login failed.")), KIND_TWO_FACTOR_INVALID);
        assert_eq!(
            message_kind(Some(
                "Invalid TOTP code! Server time: 2026-12-27 IP: 1.2.3.4"
            )),
            KIND_TWO_FACTOR_INVALID
        );
        assert_eq!(
            message_kind(Some("Token is invalid! IP: 172.19.0.1")),
            KIND_TWO_FACTOR_INVALID
        );
        assert_eq!(
            message_kind(Some("Token has expired")),
            KIND_TWO_FACTOR_INVALID
        );
        assert_eq!(
            message_kind(Some("No token available! IP: 1.2.3.4")),
            KIND_TWO_FACTOR_INVALID
        );
        assert_eq!(
            message_kind(Some("Username or password is incorrect. Try again")),
            KIND_BAD_CREDENTIALS
        );
        assert_eq!(
            message_kind(Some("You are not logged in.")),
            KIND_NOT_LOGGED_IN
        );
        assert_eq!(
            message_kind(Some("You are already logged in as a@b.com.")),
            KIND_ALREADY_LOGGED_IN
        );
        assert_eq!(
            message_kind(Some("something new from the server")),
            KIND_UNKNOWN
        );
    }

    #[test]
    fn message_kind_and_error_code_never_drift() {
        // The label written to the log and the error surfaced to the user are
        // derived from the same function, so they must agree for every
        // message the CLI is known to produce.
        let cases: Vec<(Option<&str>, &str)> = vec![
            (Some("Vault is locked."), "VAULT_LOCKED"),
            (Some("Code is required."), "VAULT_TWO_FACTOR_REQUIRED"),
            (
                Some("Login failed. No provider selected."),
                "VAULT_TWO_FACTOR_REQUIRED",
            ),
            (Some("Login failed."), "VAULT_TWO_FACTOR_INVALID"),
            (
                Some("Invalid TOTP code! Server time: x IP: 1.2.3.4"),
                "VAULT_TWO_FACTOR_INVALID",
            ),
            (
                Some("Username or password is incorrect. Try again"),
                "VAULT_AUTH_FAILED",
            ),
            (Some("You are not logged in."), "VAULT_SESSION_INVALID"),
            (
                Some("You are already logged in as a@b.com."),
                "VAULT_CLI_ERROR",
            ),
            (Some("mystery from the server"), "VAULT_CLI_ERROR"),
            (None, "VAULT_CLI_ERROR"),
        ];
        for (msg, expected) in cases {
            let err = classify_failure(None, msg.map(|m| m.to_string()));
            assert_eq!(
                err.error_code(),
                expected,
                "message {msg:?} classified as {}",
                err.error_code()
            );
        }
    }
}
