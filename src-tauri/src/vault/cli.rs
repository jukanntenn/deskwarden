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

use serde::Deserialize;
use tokio::process::Command;

use crate::error::{AppError, AppResult, TwoFactorProvider};
use crate::secrets::zero::Zeroizing;
use crate::vault::session;

use super::models::{CipherResponse, VaultState, VaultStatus};

/// Windows process creation flag to suppress the console window (spec 03 §3.4).
#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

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
/// 5. `PATH`
pub fn find_bw_program() -> AppResult<PathBuf> {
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
    #[cfg(windows)]
    {
        // CREATE_NO_WINDOW so the GUI app doesn't flash a console.
        // `tokio::process::Command::creation_flags` is available on Windows
        // without importing the std CommandExt trait.
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    Ok(cmd)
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
async fn run_bw(mut cmd: Command) -> AppResult<BwResponse> {
    cmd.stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    let output = cmd.output().await.map_err(|_| AppError::VaultCliError)?;

    // Try to parse stdout as the --response envelope. If it isn't valid JSON
    // (older bw, or a crash), fall back to VaultCliError.
    let parsed: BwResponse =
        serde_json::from_slice(&output.stdout).map_err(|_| AppError::VaultCliError)?;

    if parsed.success {
        return Ok(parsed);
    }

    let err = classify_failure(parsed.error_code, parsed.message);
    if matches!(err, AppError::VaultCliError) {
        // Unknown envelope → log a hint (never the raw message, which may
        // carry server-side details) so new CLI/server messages stay visible.
        tracing::warn!(hint = "unclassified bw failure", "vault command failed");
    }
    Err(err)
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
fn classify_failure(error_code: Option<i32>, message: Option<String>) -> AppError {
    // Legacy numeric branch (older CLI builds only).
    if error_code == Some(TWO_FACTOR_REQUIRED_CODE) {
        return AppError::VaultTwoFactorRequired {
            providers: vec![TwoFactorProvider {
                method: 0,
                name: "Authenticator".into(),
            }],
        };
    }

    let msg = message.unwrap_or_default().trim().to_lowercase();
    match msg.as_str() {
        "code is required." => {
            return AppError::VaultTwoFactorRequired {
                providers: vec![TwoFactorProvider {
                    method: 0,
                    name: "Authenticator".into(),
                }],
            };
        }
        "login failed. no provider selected." => {
            return AppError::VaultTwoFactorRequired {
                providers: vec![TwoFactorProvider {
                    method: 0,
                    name: "Authenticator".into(),
                }],
            };
        }
        "login failed." => return AppError::VaultTwoFactorInvalid,
        _ => {}
    }
    if msg.starts_with("invalid totp code") {
        return AppError::VaultTwoFactorInvalid;
    }
    if msg.contains("username or password") {
        return AppError::VaultAuthFailed;
    }
    if msg.contains("not logged in") || msg.contains("you are not logged in") {
        return AppError::VaultSessionInvalid;
    }
    if msg.contains("locked") {
        return AppError::VaultLocked;
    }
    AppError::VaultCliError
}

/// `bw status --raw`. Returns the parsed [`VaultStatus`].
///
/// Envelope shape (live-probed 2026-08-08, `bw 2026.7.0`): the status object
/// nests as `data.template` under an `object: "template"` wrapper; older CLI
/// builds put it directly on `data`. Both shapes are handled.
pub async fn status(bw: &PathBuf) -> AppResult<VaultStatus> {
    let mut cmd = bw_command(bw)?;
    cmd.args(["status"]);
    let resp = run_bw(cmd).await?;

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

/// `bw login <email> --passwordenv BW_PASSWORD [--method 0 --code <totp>]`.
/// Sets the session on success.
///
/// The master password is delivered via the `BW_PASSWORD` env var + the
/// `--passwordenv` flag; `bw` reads it from there rather than from a positional
/// argument or stdin (see [`bw_command_with_password`]). 2FA, when supplied,
/// always uses method `0` (TOTP) — the only second factor supported in the
/// first version (spec 03 §3.5 / F-03-8).
pub async fn login(
    bw: &PathBuf,
    email: &str,
    password: &Zeroizing<String>,
    totp: Option<&str>,
) -> AppResult<()> {
    let mut cmd = bw_command_with_password(bw, password)?;
    cmd.args(["login", email, "--passwordenv", PASSWORD_ENV]);
    if let Some(code) = totp {
        cmd.args(["--method", "0", "--code", code]);
    }
    let resp = run_bw(cmd).await?;
    // Session key is in data.raw on successful login.
    if let Some(raw) = resp.data.get("raw").and_then(|v| v.as_str()) {
        session::set(raw.as_bytes().to_vec())?;
    }
    Ok(())
}

/// `bw unlock --passwordenv BW_PASSWORD`. Captures the session key from the
/// `--response` envelope's `data.raw` (NOT `--raw`, which is overridden by
/// `--response` — see spec 03 deviation note).
pub async fn unlock(bw: &PathBuf, password: &Zeroizing<String>) -> AppResult<()> {
    let mut cmd = bw_command_with_password(bw, password)?;
    cmd.args(["unlock", "--passwordenv", PASSWORD_ENV]);
    let resp = run_bw(cmd).await?;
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

/// `bw lock`. Clears the in-memory session on success.
pub async fn lock(bw: &PathBuf) -> AppResult<()> {
    let mut cmd = bw_command(bw)?;
    cmd.args(["lock"]);
    run_bw(cmd).await?;
    session::clear();
    Ok(())
}

/// `bw logout`. Clears the in-memory session on success.
pub async fn logout(bw: &PathBuf) -> AppResult<()> {
    let mut cmd = bw_command(bw)?;
    cmd.args(["logout"]);
    run_bw(cmd).await?;
    session::clear();
    Ok(())
}

/// `bw sync`.
pub async fn sync(bw: &PathBuf) -> AppResult<()> {
    let mut cmd = bw_command(bw)?;
    cmd.args(["sync"]);
    run_bw(cmd).await.map(|_| ())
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
    let resp = run_bw(cmd).await?;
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
    let resp = run_bw(cmd).await?;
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
    let resp = run_bw(cmd).await?;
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

    #[test]
    fn invalid_totp_from_real_cli_message() {
        let err = classify_failure(
            None,
            Some("Invalid TOTP code! Server time: 2026-08-08 09:07:39 UTC IP: 192.0.2.1".into()),
        );
        assert!(matches!(err, AppError::VaultTwoFactorInvalid));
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
}
