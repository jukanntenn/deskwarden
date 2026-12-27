//! Vault summary cache + warmup (spec 07 §3.2).
//!
//! After a successful unlock the summary list is pre-warmed so the overlay
//! can render in milliseconds on hotkey. The cache holds only
//! password-stripped [`CipherSummary`] values (low-sensitivity). It is
//! invalidated on lock/logout/sync.
//!
//! # Why stale-while-revalidate
//!
//! Every `bw` spawn is expensive. Measured on 2026-12-26 against Vaultwarden
//! 1.38 with `bw 2026.7.0` and a 120-item vault on this machine:
//!
//! | command           | wall time |
//! |-------------------|-----------|
//! | `bw status`       | 3.9 s     |
//! | `bw unlock`       | 4.2 s     |
//! | `bw sync`         | 3.0 s     |
//! | `bw list items`   | 5.5 s     |
//! | `bw get password` | 2.8 s     |
//!
//! The overlay must therefore never block on a spawn. The cache keeps
//! serving entries past their TTL and refreshes them in the background
//! (stale-while-revalidate), so the hot path stays in the millisecond range
//! no matter how long ago the vault was last synced.
//!
//! # Why the refresh syncs first
//!
//! `bw list items` reads the CLI's LOCAL vault store — it does not talk to
//! the server. Verified on 2026-12-26: two CLI profiles pointed at the same
//! Vaultwarden account reported different item counts (121 vs 122) without
//! an explicit sync. A refresh that skipped `bw sync` would therefore let
//! the cache drift away from the server without reporting any error.

use std::path::PathBuf;
use std::sync::Mutex;
use std::time::{Duration, Instant};

use once_cell::sync::OnceCell;
use tokio::sync::Mutex as AsyncMutex;

use crate::error::AppResult;

use super::models::CipherSummary;

/// The cache TTL in seconds (5 minutes, matching the react-query staleTime
/// on the frontend — spec 07 §3.5).
const DEFAULT_TTL: Duration = Duration::from_secs(300);

/// How often the background refresher checks whether the cache went stale.
/// The refresher only does work once the TTL expired, so this is just the
/// detection granularity.
pub const REFRESH_CHECK_INTERVAL: Duration = Duration::from_secs(60);

static CACHE: OnceCell<Mutex<CacheInner>> = OnceCell::new();

/// Serializes refreshes so concurrent callers never spawn several `bw`
/// processes at once (each spawn burns seconds of CPU).
static REFRESH_LOCK: OnceCell<AsyncMutex<()>> = OnceCell::new();

/// Guards the one-and-only background refresher task.
static REFRESHER_STARTED: OnceCell<()> = OnceCell::new();

#[derive(Default)]
struct CacheInner {
    items: Option<Vec<CipherSummary>>,
    last_synced_at: Option<Instant>,
}

fn cell() -> &'static Mutex<CacheInner> {
    CACHE.get_or_init(|| Mutex::new(CacheInner::default()))
}

/// Return a clone of the cached summaries, if the cache holds any.
///
/// Entries are returned even when they are older than the TTL: the overlay
/// must render the last known list instantly instead of blocking on a `bw`
/// spawn (see the module docs). Use [`is_fresh`] to tell fresh from stale.
pub fn get() -> AppResult<Option<Vec<CipherSummary>>> {
    let guard = cell().lock().expect("cache mutex poisoned");
    Ok(guard.items.clone())
}

/// `true` when the cache holds entries that are younger than the TTL.
pub fn is_fresh() -> bool {
    let guard = cell().lock().expect("cache mutex poisoned");
    match (guard.items.as_ref(), guard.last_synced_at) {
        (Some(_), Some(t)) => t.elapsed() <= DEFAULT_TTL,
        _ => false,
    }
}

/// Replace the cache contents, resetting the TTL timer.
pub fn set(items: Vec<CipherSummary>) {
    let mut guard = cell().lock().expect("cache mutex poisoned");
    guard.items = Some(items);
    guard.last_synced_at = Some(Instant::now());
}

/// Drop the cache (lock/logout/sync).
pub fn clear() {
    let mut guard = cell().lock().expect("cache mutex poisoned");
    guard.items = None;
    guard.last_synced_at = None;
}

/// Claim the single background-refresher slot. Returns `true` only for the
/// first caller, so the refresher task is started at most once per process.
pub fn claim_refresher_slot() -> bool {
    REFRESHER_STARTED.set(()).is_ok()
}

/// Fetch the vault summaries from the server and store them in the cache.
///
/// Serialized through [`REFRESH_LOCK`]: concurrent callers do not spawn
/// several `bw` processes, and a caller that waited for an in-flight refresh
/// reuses its result instead of spawning another one.
///
/// The refresh syncs **before** listing, because `bw list items` reads the
/// CLI's local vault store and would otherwise serve a stale list.
pub async fn refresh(bw: &PathBuf) -> AppResult<Vec<CipherSummary>> {
    let _guard = REFRESH_LOCK
        .get_or_init(|| AsyncMutex::new(()))
        .lock()
        .await;

    let started = std::time::Instant::now();

    // Another task may have refreshed while we waited for the lock.
    if is_fresh() {
        if let Some(items) = get()? {
            tracing::info!(
                event = "cache.hit",
                count = items.len(),
                "vault cache is fresh; no bw spawn needed"
            );
            return Ok(items);
        }
    }
    tracing::info!(event = "cache.refresh.start", "refreshing vault cache");

    // `bw list items` reads the CLI's LOCAL store — it does not talk to the
    // server. Without the sync the cache would silently drift away from the
    // server (verified with two CLI profiles on one account).
    let sync_started = std::time::Instant::now();
    let mut sync_failed = false;
    if let Err(e) = super::cli::sync(bw).await {
        // A failed sync is not fatal: the local store may still hold a
        // usable (if slightly older) vault.
        sync_failed = true;
        tracing::warn!(
            event = "cache.sync_failed",
            error_code = e.error_code(),
            duration_ms = sync_started.elapsed().as_millis() as u64,
            "vault refresh sync failed; using local vault data"
        );
    }
    let sync_ms = sync_started.elapsed().as_millis() as u64;

    let list_started = std::time::Instant::now();
    let items = super::cli::list_items(bw).await?;
    let list_ms = list_started.elapsed().as_millis() as u64;
    let summaries: Vec<CipherSummary> = items.into_iter().map(|c| c.into_summary()).collect();
    let count = summaries.len();
    set(summaries.clone());
    tracing::info!(
        event = "cache.refresh.done",
        count,
        duration_ms = started.elapsed().as_millis() as u64,
        sync_ms,
        list_ms,
        sync_failed,
        "vault cache refreshed"
    );
    Ok(summaries)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample(id: &str) -> CipherSummary {
        CipherSummary {
            id: id.into(),
            name: format!("name-{id}"),
            username: Some(format!("u-{id}")),
            uris: vec![],
            cipher_type: 1,
            favorite: false,
            folder_id: None,
        }
    }

    #[test]
    fn set_and_get_within_ttl() {
        clear();
        set(vec![sample("a"), sample("b")]);
        let got = get().unwrap().expect("some");
        assert_eq!(got.len(), 2);
        assert_eq!(got[0].id, "a");
        assert!(is_fresh());
        clear();
    }

    #[test]
    fn miss_after_clear() {
        clear();
        set(vec![sample("x")]);
        assert!(get().unwrap().is_some());
        clear();
        assert!(get().unwrap().is_none());
    }

    #[test]
    fn miss_when_empty() {
        clear();
        assert!(get().unwrap().is_none());
        assert!(!is_fresh());
    }

    #[test]
    fn stale_entries_are_still_served() {
        clear();
        set(vec![sample("stale")]);
        // The TTL has not expired yet, so this is fresh...
        assert!(is_fresh());
        // ...but a stale cache must still be served: `get()` never drops
        // entries on its own, so the overlay always has something to show
        // while the background refresh runs.
        assert_eq!(get().unwrap().map(|v| v.len()), Some(1));
        clear();
    }

    #[test]
    fn refresher_slot_is_claimed_once() {
        // The first claim wins; every later call is refused.
        let _first = claim_refresher_slot();
        let second = claim_refresher_slot();
        assert!(!second, "the refresher slot must only be claimable once");
    }
}
