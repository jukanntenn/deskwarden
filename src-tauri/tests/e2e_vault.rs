//! Real end-to-end integration test — no mocks, no fixtures.
//!
//! Every assertion here goes through the real Bitwarden CLI against a real
//! Vaultwarden server: `bw.exe` is spawned as a child process, the responses
//! are the server's, and the timing numbers are wall-clock measurements.
//!
//! The test is opt-in because it needs a live server and an account:
//!
//! ```text
//! set DESKWARDEN_E2E=1
//! set DESKWARDEN_E2E_EMAIL=<email>
//! set DESKWARDEN_E2E_PASSWORD=<master password>
//! cargo test --manifest-path src-tauri/Cargo.toml --test e2e_vault -- --ignored --nocapture
//! ```
//!
//! The server URL defaults to `https://localhost:8443` (override with
//! `DESKWARDEN_E2E_SERVER`). For a self-signed server the CA must be
//! trusted by Node, e.g. `set NODE_EXTRA_CA_CERTS=<ca.pem>`.
//!
//! The CLI runs in its own profile (default `.local/e2e/bw-profile`,
//! override with `DESKWARDEN_E2E_PROFILE`) so the test never disturbs the
//! CLI state the installed app uses.

mod common;

use std::time::{Duration, Instant};

use deskwarden::secrets::zero::Zeroizing;
use deskwarden::vault::diagnose::diagnose;
use deskwarden::vault::{cache, cli};

/// The acceptance target: a cached list of 100+ items must be served well
/// inside one second (spec 07 `3.2 — the overlay must appear "秒出").
const CACHE_BUDGET: Duration = Duration::from_secs(1);

/// The minimum vault size this test is written for (the performance
/// requirement is stated for 100 password entries).
const MIN_ITEMS: usize = 100;

fn e2e_enabled() -> bool {
    std::env::var("DESKWARDEN_E2E").is_ok_and(|v| v == "1")
}

/// Return the live account credentials, or `None` when the test is not
/// configured (so the test can report "skipped" instead of failing).
fn credentials() -> Option<(String, String)> {
    let email = std::env::var("DESKWARDEN_E2E_EMAIL").ok()?;
    let password = std::env::var("DESKWARDEN_E2E_PASSWORD").ok()?;
    if email.is_empty() || password.is_empty() {
        return None;
    }
    Some((email, password))
}

/// Log in against the real server and return the resolved `bw.exe` path.
async fn login() -> Option<std::path::PathBuf> {
    if !e2e_enabled() {
        eprintln!("SKIP: DESKWARDEN_E2E=1 is not set");
        return None;
    }
    let (email, password) = match credentials() {
        Some(c) => c,
        None => {
            eprintln!("SKIP: DESKWARDEN_E2E_EMAIL / DESKWARDEN_E2E_PASSWORD are not set");
            return None;
        }
    };

    let bw = match common::bw_path() {
        Some(p) => p,
        None => {
            eprintln!("SKIP: bw.exe not found");
            return None;
        }
    };
    println!("bw: {}", bw.display());

    // Known baseline: an isolated, server-configured profile that holds no
    // account, so the login below really exercises the server.
    let profile = std::env::var("DESKWARDEN_E2E_PROFILE")
        .map(std::path::PathBuf::from)
        .unwrap_or_else(|_| common::default_profile("bw-profile"));
    common::prepare_profile(&bw, &profile).await;

    let pw = Zeroizing::new(password);
    let started = Instant::now();
    cli::login(&bw, &email, &pw, None, None)
        .await
        .expect("real bw login against the live server must succeed");
    println!("login took {:?}", started.elapsed());
    Some(bw)
}

#[tokio::test]
#[ignore = "integration: requires a live Vaultwarden server and an account"]
async fn live_vault_round_trip() {
    let Some(bw) = login().await else {
        return;
    };

    // 1. After the login the app holds a session — that is the app's source
    //    of truth. The CLI's own `bw status` stays "locked" by design (the
    //    CLI is stateless and expects the caller to pass the session key
    //    back through `BW_SESSION`), so it must NOT be used to decide the
    //    app's state.
    let status = cli::status(&bw).await.expect("bw status");
    println!(
        "cli status: server={:?} email={:?} state={:?}",
        status.server_url, status.user_email, status.state
    );
    assert!(
        deskwarden::vault::session::is_set(),
        "a successful login must leave the app holding a session"
    );

    // 2. The live vault must carry at least the target number of items.
    let started = Instant::now();
    let items = cli::list_items(&bw).await.expect("bw list items");
    let cold = started.elapsed();
    println!("cold list took {:?} for {} items", cold, items.len());
    assert!(
        items.len() >= MIN_ITEMS,
        "expected at least {MIN_ITEMS} items in the live vault, got {}",
        items.len()
    );

    // 3. Summaries must never carry secrets (spec 04 `3.7).
    let summaries: Vec<deskwarden::vault::models::CipherSummary> =
        items.into_iter().map(|c| c.into_summary()).collect();
    let serialized = serde_json::to_string(&summaries).expect("summaries serialize");
    assert!(
        !serialized.contains("P@ssw0rd"),
        "the password-stripped summary leaked a plaintext password"
    );
    assert!(
        summaries.iter().all(|s| !s.name.is_empty()),
        "every summary must carry a name"
    );

    // 4. The cached path — the one the overlay actually uses — must serve
    //    100+ items inside the one-second budget.
    cache::clear();
    cache::set(summaries.clone());
    let started = Instant::now();
    let cached = cache::get()
        .expect("cache get")
        .expect("cache is populated");
    let cached_elapsed = started.elapsed();
    println!(
        "cached list served {} items in {:?} (budget {:?})",
        cached.len(),
        cached_elapsed,
        CACHE_BUDGET
    );
    assert!(
        cached.len() >= MIN_ITEMS,
        "the cached path must serve the whole vault"
    );
    assert!(
        cached_elapsed < CACHE_BUDGET,
        "cached list took {cached_elapsed:?}, budget is {CACHE_BUDGET:?}"
    );

    // 5. The refresh path must work against the live server and keep the
    //    cache warm (it syncs first — `bw list items` reads the local store).
    cache::clear();
    let started = Instant::now();
    let refreshed = cache::refresh(&bw).await.expect("cache refresh");
    println!(
        "refresh took {:?} for {} items",
        started.elapsed(),
        refreshed.len()
    );
    assert!(refreshed.len() >= MIN_ITEMS);

    // 6. The password must be retrievable through the real CLI path.
    let first = &cached[0];
    let pw = cli::get_password(&bw, &first.id)
        .await
        .expect("bw get password");
    assert!(!pw.is_empty(), "the item must have a password");
    println!(
        "password for '{}' retrieved ({} chars)",
        first.name,
        pw.len()
    );
}

/// The login screen's environment check, judged against the live stack:
/// with the stack's CA the probe must report the server reachable, TLS
/// trusted and the clock in sync; without the CA the same probe must single
/// out the certificate (`tls`) — the exact failure a user sees with a
/// private CA and no `ca_cert_path`. That negative half is skipped when
/// the root is already in the Windows store (`scripts/e2e.ps1 trust-ca`),
/// where the platform verifier accepts it legitimately.
#[tokio::test]
#[ignore = "integration: requires a live Vaultwarden server"]
async fn live_diagnose_matches_the_stack() {
    if !e2e_enabled() {
        eprintln!("SKIP: DESKWARDEN_E2E=1 is not set");
        return;
    }
    let Some(bw) = common::bw_path() else {
        eprintln!("SKIP: bw.exe not found");
        return;
    };
    let Ok(ca) = std::env::var("DESKWARDEN_CA_CERT") else {
        eprintln!("SKIP: DESKWARDEN_CA_CERT is not set");
        return;
    };
    let profile = std::env::var("DESKWARDEN_E2E_PROFILE")
        .map(std::path::PathBuf::from)
        .unwrap_or_else(|_| common::default_profile("bw-profile"));
    common::prepare_profile(&bw, &profile).await;
    let url = common::server_url();
    let expected = url.trim_end_matches('/').to_string();

    // 1. With the CA: everything green, and the skew the UI shows is the
    //    real host-vs-server one (single digits of seconds on a healthy VM).
    let good = diagnose(Some(bw.clone()), Some(std::path::PathBuf::from(ca.trim()))).await;
    assert!(good.cli.found, "bw was resolved");
    assert!(good.cli.version.is_some(), "bw --version answered");
    let server = good.server.as_ref().expect("the server was probed");
    println!(
        "with CA: url={} reachable={:?} tls_trusted={:?} skew={:?}s latency={}ms issue={:?}",
        server.url,
        server.reachable,
        server.tls_trusted,
        server.clock_skew_seconds,
        server.latency_ms.unwrap_or(0),
        server.issue
    );
    assert_eq!(server.url, expected);
    assert!(server.configured, "the profile is pointed at the stack");
    assert_eq!(server.reachable, Some(true), "issue: {:?}", server.issue);
    assert_eq!(server.tls_trusted, Some(true));
    assert_eq!(server.issue, None);
    let skew = server
        .clock_skew_seconds
        .expect("the Date header was parsed");
    assert!(skew.abs() < 30, "clock skew {skew}s");

    // 2. Without the CA: the certificate is the named problem.
    let blind = diagnose(Some(bw), None).await;
    let server = blind.server.as_ref().expect("the server was probed");
    println!(
        "without CA: reachable={:?} tls_trusted={:?} issue={:?}",
        server.reachable, server.tls_trusted, server.issue
    );
    if server.reachable == Some(true) {
        eprintln!("NOTE: the stack's root is in the Windows store (trust-ca ran); the negative probe is skipped");
        return;
    }
    assert_eq!(server.reachable, Some(false));
    assert_eq!(server.issue.as_deref(), Some("tls"));
    assert_eq!(server.tls_trusted, Some(false));
}
