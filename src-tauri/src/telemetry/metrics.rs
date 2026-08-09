//! Lightweight business metrics via `AtomicU64` counters (spec 11 §3.3).
//!
//! No OpenTelemetry crate; counters are logged periodically via `info!`. None
//! of these ever carry sensitive data (no item_id, no passwords).

use std::sync::atomic::{AtomicU64, Ordering};

macro_rules! define_counter {
    ($counter:ident, $incr:ident, $field:literal) => {
        #[doc = "The `"]
        #[doc = $field]
        #[doc = "` counter."]
        #[allow(non_upper_case_globals)]
        pub static $counter: AtomicU64 = AtomicU64::new(0);

        #[doc = "Increment the `"]
        #[doc = $field]
        #[doc = "` counter by 1."]
        pub fn $incr() {
            $counter.fetch_add(1, Ordering::Relaxed);
        }
    };
}

define_counter!(vault_list_total, incr_vault_list_total, "vault_list_total");
define_counter!(
    vault_list_cache_hits,
    incr_vault_list_cache_hits,
    "vault_list_cache_hits"
);
define_counter!(autofill_total, incr_autofill_total, "autofill_total");
define_counter!(autofill_failed, incr_autofill_failed, "autofill_failed");
define_counter!(
    vault_state_transitions,
    incr_vault_state_transitions,
    "vault_state_transitions"
);

/// Cumulative durations (spec 11 §3.3). Stored as a running total of
/// milliseconds; combined with the matching `_total` counter this yields the
/// average duration. A full histogram would require extra bookkeeping that is
/// out of scope for the lightweight AtomicU64 approach (no OpenTelemetry).
static VAULT_LIST_DURATION_MS: AtomicU64 = AtomicU64::new(0);
static AUTOFILL_DURATION_MS: AtomicU64 = AtomicU64::new(0);

/// Record a `vault_list_items` call's elapsed milliseconds.
pub fn record_vault_list_duration(ms: u64) {
    VAULT_LIST_DURATION_MS.fetch_add(ms, Ordering::Relaxed);
}

/// Record an `autofill_inject` call's elapsed milliseconds (excluding the
/// `bw get password` spawn time on a cache miss).
pub fn record_autofill_duration(ms: u64) {
    AUTOFILL_DURATION_MS.fetch_add(ms, Ordering::Relaxed);
}

/// Snapshot of the current metric values (for periodic logging).
pub struct Snapshot {
    pub vault_list_total: u64,
    pub vault_list_cache_hits: u64,
    pub vault_list_duration_ms: u64,
    pub autofill_total: u64,
    pub autofill_failed: u64,
    pub autofill_duration_ms: u64,
    pub vault_state_transitions: u64,
}

/// Read all counters atomically (relaxed).
pub fn take_snapshot() -> Snapshot {
    Snapshot {
        vault_list_total: vault_list_total.load(Ordering::Relaxed),
        vault_list_cache_hits: vault_list_cache_hits.load(Ordering::Relaxed),
        vault_list_duration_ms: VAULT_LIST_DURATION_MS.load(Ordering::Relaxed),
        autofill_total: autofill_total.load(Ordering::Relaxed),
        autofill_failed: autofill_failed.load(Ordering::Relaxed),
        autofill_duration_ms: AUTOFILL_DURATION_MS.load(Ordering::Relaxed),
        vault_state_transitions: vault_state_transitions.load(Ordering::Relaxed),
    }
}

/// Emit a one-shot `info!` line with the current counter values.
pub fn log_snapshot() {
    let s = take_snapshot();
    tracing::info!(
        vault_list_total = s.vault_list_total,
        vault_list_cache_hits = s.vault_list_cache_hits,
        vault_list_duration_ms = s.vault_list_duration_ms,
        autofill_total = s.autofill_total,
        autofill_failed = s.autofill_failed,
        autofill_duration_ms = s.autofill_duration_ms,
        vault_state_transitions = s.vault_state_transitions,
        "metrics snapshot"
    );
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn counters_increment() {
        let before = take_snapshot();
        incr_vault_list_total();
        incr_vault_list_total();
        let after = take_snapshot();
        assert_eq!(
            after.vault_list_total,
            before.vault_list_total + 2,
            "counter should increment by 2"
        );
    }
}
