//! Config version migration (spec 09 §5.3).
//!
//! Each arm upgrades `meta.config_version` from N to N+1. Unknown future
//! versions fall back to defaults with a warning (the on-disk file is left
//! alone; the in-memory config is replaced).

use super::{DeskwardenConfig, CURRENT_CONFIG_VERSION};

pub fn migrate(config: &mut DeskwardenConfig) {
    loop {
        match config.meta.config_version {
            0 => {
                // v0 (pre-release) → v1: nothing to transform structurally;
                // just bump the version.
                config.meta.config_version = 1;
                tracing::info!("migrated config v0 -> v1");
            }
            v if v == CURRENT_CONFIG_VERSION => break,
            unknown => {
                tracing::warn!(
                    version = unknown,
                    "unknown config version, replacing with defaults"
                );
                *config = DeskwardenConfig::default();
                break;
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::super::*;
    use super::*;

    #[test]
    fn migrates_v0_to_current() {
        let mut cfg = DeskwardenConfig::default();
        cfg.meta.config_version = 0;
        migrate(&mut cfg);
        assert_eq!(cfg.meta.config_version, CURRENT_CONFIG_VERSION);
    }

    #[test]
    fn unknown_version_falls_back_to_default() {
        let mut cfg = DeskwardenConfig::default();
        cfg.meta.config_version = 999;
        cfg.vault.list_cache_ttl_seconds = 1; // would be overwritten by default
        migrate(&mut cfg);
        assert_eq!(cfg.meta.config_version, CURRENT_CONFIG_VERSION);
        assert_eq!(cfg.vault.list_cache_ttl_seconds, 300); // back to default
    }

    #[test]
    fn current_version_is_noop() {
        let mut cfg = DeskwardenConfig::default();
        let before = cfg.clone();
        migrate(&mut cfg);
        assert_eq!(cfg.meta.config_version, before.meta.config_version);
    }
}
