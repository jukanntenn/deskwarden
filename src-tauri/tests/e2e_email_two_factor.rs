//! Real e-mail two-step integration test — through Mailpit, no mocks.
//!
//! The e2e stack's Vaultwarden hands every outbound mail to Mailpit
//! (e2e/compose.yaml), so an e-mail two-step login can be driven end to end:
//! the CLI asks the server to send the code, the server really mails it, the
//! test reads it out of Mailpit's API and submits it.
//!
//! Two accounts from e2e/seed/accounts.json:
//! * `email` — only the e-mail provider is enrolled: `bw login` without a
//!   method answers "Code is required." (`VaultTwoFactorRequired`), and
//!   `--method 1` without a code mails the code (`TwoFactorCodeSent`).
//! * `both` — authenticator AND e-mail enrolled: the CLI cannot pick a
//!   provider and answers "Login failed. No provider selected.", the
//!   multi-provider shape the picker UI exists for.
//!
//! Both live in this one binary because `BITWARDENCLI_APPDATA_DIR` is
//! process-global; they run sequentially with a profile switch in between.
//!
//! ```text
//! set DESKWARDEN_E2E_EMAIL2FA_EMAIL=<email> / _PASSWORD
//! set DESKWARDEN_E2E_BOTH_EMAIL=<email> / _PASSWORD / _TOTP_SECRET
//! cargo test --manifest-path src-tauri/Cargo.toml --test e2e_email_two_factor -- --ignored --nocapture
//! ```

mod common;

use chrono::Utc;
use deskwarden::error::AppError;
use deskwarden::secrets::zero::Zeroizing;
use deskwarden::vault::cli;

const EMAIL_METHOD: u8 = 1;

fn creds(prefix: &str) -> Option<(String, String)> {
    let email = std::env::var(format!("{prefix}_EMAIL")).ok()?;
    let password = std::env::var(format!("{prefix}_PASSWORD")).ok()?;
    if email.is_empty() || password.is_empty() {
        return None;
    }
    Some((email, password))
}

/// Ask the server to mail the code, read it from Mailpit, log in with it.
/// Returns the elapsed wall time from the request to the accepted login.
async fn login_with_mailed_code(
    bw: &std::path::PathBuf,
    email: &str,
    password: &Zeroizing<String>,
) -> std::time::Duration {
    let since = Utc::now();
    let outcome = cli::login(bw, email, password, Some(EMAIL_METHOD), None)
        .await
        .expect("requesting the e-mail code is not an error");
    assert!(
        matches!(outcome, cli::LoginOutcome::TwoFactorCodeSent { method } if method == EMAIL_METHOD),
        "expected the code to be sent, got {outcome:?}"
    );
    let started = std::time::Instant::now();
    let code = common::mailpit_two_factor_code(email, since)
        .await
        .unwrap_or_else(|| {
            panic!("Mailpit did not receive a two-step mail for {email} within 30 s")
        });
    println!("mailed code received after {:?}", started.elapsed());
    let outcome = cli::login(bw, email, password, Some(EMAIL_METHOD), Some(&code))
        .await
        .expect("the mailed code must log the account in");
    assert!(matches!(outcome, cli::LoginOutcome::LoggedIn));
    assert!(deskwarden::vault::session::is_set());
    started.elapsed()
}

#[tokio::test]
#[ignore = "integration: requires the e2e stack (Vaultwarden + Mailpit) and seeded accounts"]
async fn live_email_two_factor_login() {
    let bw = match common::bw_path() {
        Some(p) => p,
        None => {
            eprintln!("SKIP: bw.exe not found");
            return;
        }
    };

    // ---- account with only the e-mail provider ---------------------------
    let Some((email, password)) = creds("DESKWARDEN_E2E_EMAIL2FA") else {
        eprintln!("SKIP: DESKWARDEN_E2E_EMAIL2FA_EMAIL / _PASSWORD are not set");
        return;
    };
    let profile = common::default_profile("bw-profile-email2fa");
    common::prepare_profile(&bw, &profile).await;
    let pw = Zeroizing::new(password);

    // 1. No method: the CLI picks the account's only provider and asks for
    //    its code — the structured challenge the UI renders the code field for.
    let err = cli::login(&bw, &email, &pw, None, None)
        .await
        .expect_err("an e-mail two-step account must not log in without a code");
    match err {
        AppError::VaultTwoFactorRequired { providers } => {
            println!("challenge reported with {} providers", providers.len());
        }
        other => panic!("expected VaultTwoFactorRequired, got {other:?}"),
    }

    // 2. Request the mail, read it from Mailpit, log in.
    let took = login_with_mailed_code(&bw, &email, &pw).await;
    println!("e-mail two-step round trip: {took:?}");

    // 3. A stale code must be refused by the server and classified as a
    //    two-step failure. Logging out first: while the account is still
    //    logged in the CLI short-circuits the login ("You are already logged
    //    in as ..."), which the app turns into its unlock fallback (covered
    //    by e2e_vault) and which would hide the server's verdict.
    cli::logout(&bw)
        .await
        .expect("logging out between the two attempts");
    let stale = common::totp_code("JBSWY3DPEHPK3PXP"); // any 6 digits that are not the mail token
    let err = cli::login(&bw, &email, &pw, Some(EMAIL_METHOD), Some(&stale))
        .await
        .expect_err("an unrelated code must be rejected");
    assert!(
        matches!(err, AppError::VaultTwoFactorInvalid),
        "a stale mail code must be a two-step failure, got {err:?}"
    );
    assert!(
        !deskwarden::vault::session::is_set(),
        "a refused login must not leave a session key behind"
    );

    // ---- account with authenticator AND e-mail enrolled -------------------
    let Some((email, password)) = creds("DESKWARDEN_E2E_BOTH") else {
        eprintln!("SKIP: DESKWARDEN_E2E_BOTH_EMAIL / _PASSWORD are not set");
        return;
    };
    let profile = common::default_profile("bw-profile-both");
    common::prepare_profile(&bw, &profile).await;
    let pw = Zeroizing::new(password);

    // 4. Several providers: the CLI cannot choose -> the picker case.
    let err = cli::login(&bw, &email, &pw, None, None)
        .await
        .expect_err("a multi-provider account must not log in without a code");
    match err {
        AppError::VaultTwoFactorRequired { providers } => {
            println!(
                "multi-provider challenge reported with {} providers",
                providers.len()
            );
        }
        other => panic!("expected VaultTwoFactorRequired, got {other:?}"),
    }

    // 5. Explicitly choosing e-mail works end to end on this account too.
    let took = login_with_mailed_code(&bw, &email, &pw).await;
    println!("multi-provider e-mail round trip: {took:?}");
}
