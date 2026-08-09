//! Vault summary cache + warmup (spec 07 §3.2).
//!
//! After a successful unlock the summary list is pre-warmed in the background
//! so the overlay can render in milliseconds on hotkey. The cache holds only
//! password-stripped [`CipherSummary`] values (low-sensitivity). It is
//! invalidated on lock/logout/sync.

use std::sync::Mutex;
use std::time::{Duration, Instant};

use once_cell::sync::OnceCell;

use crate::error::AppResult;

use super::models::CipherSummary;

/// The cache TTL in seconds (5 minutes, matching the react-query staleTime
/// on the frontend — spec 07 §3.5).
const DEFAULT_TTL: Duration = Duration::from_secs(300);

static CACHE: OnceCell<Mutex<CacheInner>> = OnceCell::new();

#[derive(Default)]
struct CacheInner {
    items: Option<Vec<CipherSummary>>,
    last_synced_at: Option<Instant>,
}

fn cell() -> &'static Mutex<CacheInner> {
    CACHE.get_or_init(|| Mutex::new(CacheInner::default()))
}

/// Return a clone of the cached summaries if present and within TTL.
pub fn get() -> AppResult<Option<Vec<CipherSummary>>> {
    let mut guard = cell().lock().expect("cache mutex poisoned");
    if let (Some(items), Some(t)) = (&guard.items, guard.last_synced_at) {
        if t.elapsed() <= DEFAULT_TTL {
            return Ok(Some(items.clone()));
        }
        // Expired: drop.
        guard.items = None;
        guard.last_synced_at = None;
    }
    Ok(None)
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

/// Background warmup after unlock (spec 07 §3.2). Spawns `bw sync` then
/// `bw list items`, converts to summaries, and stores. Errors are logged and
/// swallowed (the overlay will just show a loading/empty state on miss).
///
/// `bw` is the resolved bw.exe path.
pub async fn warmup_after_unlock(bw: &std::path::PathBuf) -> AppResult<()> {
    // Best-effort sync; ignore failure so list still works from cache.
    if let Err(e) = super::cli::sync(bw).await {
        tracing::warn!(error = %e, "warmup sync failed; continuing with list");
    }
    match super::cli::list_items(bw).await {
        Ok(items) => {
            let summaries: Vec<CipherSummary> =
                items.into_iter().map(|c| c.into_summary()).collect();
            let count = summaries.len();
            set(summaries);
            tracing::info!(count, "vault cache warmed up");
            Ok(())
        }
        Err(e) => {
            tracing::warn!(error = %e, "warmup list failed");
            Err(e)
        }
    }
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
    }
}
