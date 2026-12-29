//! Real two-step (2FA) integration test — no mocks, no fixtures.
//!
//! The account has the Authenticator provider enrolled, so `bw login`
//! answers "Code is required." until a code is supplied. This asserts the
//! structured mapping the frontend relies on (spec 03 `3.5, 08 `3.3):
//!
//! * no code  → `AppError::VaultTwoFactorRequired` (the frontend renders the
//!   provider picker and the code field)
//! * a code   → `LoginOutcome::LoggedIn` and a session in hand
//!
//! It lives in its own test binary because `BITWARDENCLI_APPDATA_DIR` is
//! process-global: this test needs a profile of its own, and the main
//! round-trip test must not inherit it.
//!
//! The authenticator code is computed from the account's base32 secret, so
//! the run needs no fresh code typed in by hand:
//!
//! ```text
//! set DESKWARDEN_E2E_2FA_EMAIL=<email>
//! set DESKWARDEN_E2E_2FA_PASSWORD=<master password>
//! set DESKWARDEN_E2E_TOTP_SECRET=<base32 secret>   (or DESKWARDEN_E2E_TOTP_CODE)
//! cargo test --manifest-path src-tauri/Cargo.toml --test e2e_two_factor -- --ignored --nocapture
//! ```
//! `scripts/e2e.ps1 test` sets all of this from e2e/seed/accounts.json.

mod common;

use deskwarden::error::AppError;
use deskwarden::secrets::zero::Zeroizing;
use deskwarden::vault::cli;

/// A code for *now*, never minted in the tail of its 30 s period: the
/// server validates against its own clock, and a code computed at second 28
/// can be stale by the time the CLI's login round trip reaches it.
fn fresh_code(secret: &str) -> String {
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let into_period = now % 30;
    if into_period >= 20 {
        let wait = 30 - into_period + 1;
        println!("waiting {wait}s for the next TOTP period");
        std::thread::sleep(std::time::Duration::from_secs(wait));
    }
    common::totp_code(secret)
}

#[tokio::test]
#[ignore = "integration: requires a live Vaultwarden server and a 2FA account"]
async fn live_two_factor_login() {
    let email = std::env::var("DESKWARDEN_E2E_2FA_EMAIL").ok();
    let password = std::env::var("DESKWARDEN_E2E_2FA_PASSWORD").ok();
    // The code is computed from the secret right before it is used (see
    // fresh_code); a hand-typed DESKWARDEN_E2E_TOTP_CODE still works.
    let secret = match std::env::var("DESKWARDEN_E2E_TOTP_SECRET") {
        Ok(s) if !s.trim().is_empty() => Some(s.trim().to_string()),
        _ => None,
    };
    let typed_code = std::env::var("DESKWARDEN_E2E_TOTP_CODE")
        .ok()
        .filter(|c| !c.trim().is_empty());
    let (email, password) = match (email, password) {
        (Some(e), Some(p)) if !e.is_empty() && !p.is_empty() => (e, p),
        _ => {
            eprintln!("SKIP: DESKWARDEN_E2E_2FA_EMAIL / _PASSWORD are not set");
            return;
        }
    };
    if secret.is_none() && typed_code.is_none() {
        eprintln!("SKIP: DESKWARDEN_E2E_TOTP_SECRET / _TOTP_CODE are not set");
        return;
    }

    let bw = common::bw_path().expect("bw.exe");

    // A dedicated CLI profile keeps the "already logged in" guard of the
    // main profile from short-circuiting the login — the CLI answers
    // "You are already logged in as ..." instead of raising the challenge.
    let profile = std::env::var("DESKWARDEN_E2E_2FA_PROFILE")
        .map(std::path::PathBuf::from)
        .unwrap_or_else(|_| common::default_profile("bw-profile-2fa"));
    common::prepare_profile(&bw, &profile).await;

    let pw = Zeroizing::new(password);

    // 1. Without a code the CLI must report a pending challenge, and the
    //    app must translate that into the structured error.
    let err = cli::login(&bw, &email, &pw, None, None)
        .await
        .expect_err("a two-step account must not log in without a code");
    match err {
        AppError::VaultTwoFactorRequired { providers } => {
            println!("challenge reported with {} providers", providers.len());
            assert!(
                providers.iter().any(|p| p.method == 0),
                "the provider list must contain the authenticator"
            );
        }
        other => panic!("expected VaultTwoFactorRequired, got {other:?}"),
    }

    // 2. With the authenticator code the login must succeed and leave the
    //    app holding a session.
    let code = typed_code
        .clone()
        .unwrap_or_else(|| fresh_code(secret.as_deref().expect("secret or typed code")));
    let started = std::time::Instant::now();
    let outcome = cli::login(&bw, &email, &pw, Some(0), Some(&code))
        .await
        .expect("the two-step login must succeed");
    println!("two-step login took {:?} -> {outcome:?}", started.elapsed());
    assert!(
        matches!(outcome, cli::LoginOutcome::LoggedIn),
        "the login must end in LoggedIn"
    );
    assert!(
        deskwarden::vault::session::is_set(),
        "a successful two-step login must leave the app holding a session"
    );

    // 3. Unlocking never asks for a second code. The two-step challenge is a
    //    *login* concern: the CLI keeps the two-factor-verified auth token
    //    until logout, and its unlock command only accepts a master password
    //    (`apps/cli/src/key-management/commands/unlock.command.ts` — the only
    //    options are `passwordenv` / `passwordfile`; passing `--method`
    //    fails with "unknown option"). Locking and unlocking again must
    //    therefore succeed with the master password alone.
    cli::lock(&bw).await.expect("bw lock");
    cli::unlock(&bw, &pw)
        .await
        .expect("bw unlock must not require a two-step code");
    assert!(
        deskwarden::vault::session::is_set(),
        "an unlock must leave the app holding a session"
    );
}
