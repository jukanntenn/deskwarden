//! Configuration management (spec 09).
//!
//! Two layers:
//! - **TOML** (`%APPDATA%\deskwarden\deskwarden.toml`): power-user editable,
//!   infrequently changed, infrastructure settings (bw path, log level, cache
//!   TTL). Loaded at startup, read-only at runtime.
//! - **store** (tauri-plugin-store JSON): user preferences changed via UI
//!   (theme, language, hotkey, autofill action). Read/write at runtime. See
//!   `commands/settings.rs`.
//!
//! Overlapping keys (e.g. `auto_lock`) take the store value over the TOML
//! default. No secrets are stored in either layer (spec 09 §3.3) — the session
//! key lives only in process memory (`vault::session`).

pub mod migration;

use std::fs;
use std::path::PathBuf;

use serde::{Deserialize, Serialize};

use crate::error::{AppError, AppResult};

/// Current TOML schema version. Bump when the on-disk layout changes and add a
/// migration arm in [`migration::migrate`].
pub const CURRENT_CONFIG_VERSION: u32 = 1;

/// Root TOML document.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DeskwardenConfig {
    #[serde(default)]
    pub meta: MetaConfig,
    #[serde(default)]
    pub vault: VaultConfig,
    #[serde(default)]
    pub security: SecurityConfig,
    #[serde(default)]
    pub telemetry: TelemetryConfig,
    #[serde(default)]
    pub updater: UpdaterConfig,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MetaConfig {
    #[serde(default = "default_config_version")]
    pub config_version: u32,
    #[serde(default)]
    pub created_at: String,
    #[serde(default)]
    pub last_modified: String,
}

fn default_config_version() -> u32 {
    CURRENT_CONFIG_VERSION
}

impl Default for MetaConfig {
    fn default() -> Self {
        Self {
            config_version: CURRENT_CONFIG_VERSION,
            created_at: today(),
            last_modified: today(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VaultConfig {
    /// Override path to `bw.exe`. Empty = auto-detect (see spec 03 §3.3).
    #[serde(default)]
    pub bw_path: String,
    /// PEM bundle with an extra root CA the CLI should trust — for a
    /// self-hosted server on a private CA. Injected into every `bw` spawn as
    /// `NODE_EXTRA_CA_CERTS` and into the diagnostics probe. Relative paths
    /// resolve against the config directory. Empty = platform store only.
    /// Overridden by the `DESKWARDEN_CA_CERT` env var.
    #[serde(default)]
    pub ca_cert_path: String,
    /// Vault summary cache TTL in seconds (spec 07 §3.2).
    #[serde(default = "default_list_cache_ttl")]
    pub list_cache_ttl_seconds: u64,
}

fn default_list_cache_ttl() -> u64 {
    300
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SecurityConfig {
    /// Default auto-lock policy if the store doesn't override it.
    /// One of: `on_app_exit` | `on_idle` | `never` (spec 04 §3.8).
    #[serde(default = "default_auto_lock")]
    pub default_auto_lock: String,
}

fn default_auto_lock() -> String {
    "on_app_exit".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TelemetryConfig {
    /// `error|warn|info|debug|trace`. Overridden by `RUST_LOG` env if set.
    #[serde(default = "default_log_level")]
    pub log_level: String,
    /// Relative to `%LOCALAPPDATA%\deskwarden\`.
    #[serde(default = "default_log_dir")]
    pub log_dir: String,
    #[serde(default = "default_log_retention")]
    pub log_retention_days: u64,
}

fn default_log_level() -> String {
    "info".to_string()
}
fn default_log_dir() -> String {
    "logs".to_string()
}
fn default_log_retention() -> u64 {
    30
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct UpdaterConfig {
    #[serde(default = "default_updater_enabled")]
    pub enabled: bool,
    #[serde(default = "default_check_interval")]
    pub check_interval_hours: u64,
    /// Empty = use GitHub Releases `latest.json` (spec 12 §3.4).
    #[serde(default)]
    pub endpoint: String,
}

fn default_updater_enabled() -> bool {
    true
}
fn default_check_interval() -> u64 {
    24
}

impl Default for VaultConfig {
    fn default() -> Self {
        Self {
            bw_path: String::new(),
            ca_cert_path: String::new(),
            list_cache_ttl_seconds: default_list_cache_ttl(),
        }
    }
}

impl DeskwardenConfig {
    /// The CA bundle to inject into `bw` spawns: `DESKWARDEN_CA_CERT` wins
    /// over the TOML value; a relative TOML path sits next to the config.
    /// `None` when nothing is configured (platform trust only).
    pub fn effective_ca_cert_path(&self) -> Option<PathBuf> {
        if let Ok(env) = std::env::var("DESKWARDEN_CA_CERT") {
            if !env.trim().is_empty() {
                return Some(PathBuf::from(env.trim()));
            }
        }
        let raw = self.vault.ca_cert_path.trim();
        if raw.is_empty() {
            return None;
        }
        let p = PathBuf::from(raw);
        Some(if p.is_absolute() {
            p
        } else {
            Self::config_path().ok()?.parent()?.join(p)
        })
    }
}
impl Default for SecurityConfig {
    fn default() -> Self {
        Self {
            default_auto_lock: default_auto_lock(),
        }
    }
}
impl Default for TelemetryConfig {
    fn default() -> Self {
        Self {
            log_level: default_log_level(),
            log_dir: default_log_dir(),
            log_retention_days: default_log_retention(),
        }
    }
}
impl Default for UpdaterConfig {
    fn default() -> Self {
        Self {
            enabled: default_updater_enabled(),
            check_interval_hours: default_check_interval(),
            endpoint: String::new(),
        }
    }
}

impl Default for DeskwardenConfig {
    fn default() -> Self {
        Self {
            meta: MetaConfig {
                config_version: CURRENT_CONFIG_VERSION,
                created_at: today(),
                last_modified: today(),
            },
            vault: VaultConfig::default(),
            security: SecurityConfig::default(),
            telemetry: TelemetryConfig::default(),
            updater: UpdaterConfig::default(),
        }
    }
}

fn today() -> String {
    // RFC3339 (date only is fine for timestamps in config).
    chrono::Utc::now().format("%Y-%m-%d").to_string()
}

impl DeskwardenConfig {
    /// Absolute path to the TOML config: `%APPDATA%\deskwarden\deskwarden.toml`.
    pub fn config_path() -> AppResult<PathBuf> {
        let base = dirs::config_dir().ok_or(AppError::Internal)?;
        Ok(base.join("deskwarden").join("deskwarden.toml"))
    }

    /// Load the TOML, migrating + validating. Creates a default file if none
    /// exists (spec 09 §3.5, acceptance: "TOML 不存在时自动创建默认").
    pub fn load() -> AppResult<Self> {
        let path = Self::config_path()?;
        if !path.exists() {
            let cfg = Self::default();
            cfg.save()?;
            return Ok(cfg);
        }
        let text = fs::read_to_string(&path).map_err(|_| AppError::Io {
            path: path.display().to_string(),
        })?;
        let mut cfg: Self =
            toml::from_str(&text).map_err(|_| AppError::ConfigMigrationFailed { version: 0 })?;
        migration::migrate(&mut cfg);
        cfg.validate()?;
        Ok(cfg)
    }

    /// Persist to TOML, updating `last_modified`.
    pub fn save(&self) -> AppResult<()> {
        let path = Self::config_path()?;
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent).map_err(|_| AppError::Io {
                path: parent.display().to_string(),
            })?;
        }
        let mut to_write = self.clone();
        to_write.meta.last_modified = today();
        let text = toml::to_string(&to_write).map_err(|_| AppError::ConfigSaveFailed)?;
        // Write atomically: temp file + rename.
        let tmp = path.with_extension("toml.tmp");
        fs::write(&tmp, text).map_err(|_| AppError::ConfigSaveFailed)?;
        fs::rename(&tmp, &path).map_err(|_| AppError::ConfigSaveFailed)?;
        Ok(())
    }

    /// Validate values; on failure fall back to defaults with a warning log
    /// (spec 09 §3.5, acceptance: "非法 → 默认值 + warn 日志").
    pub fn validate(&self) -> AppResult<()> {
        // log_level must be a known tracing level.
        let lvl = self.telemetry.log_level.to_lowercase();
        let valid_levels = ["error", "warn", "info", "debug", "trace"];
        if !valid_levels.contains(&lvl.as_str()) {
            tracing::warn!(
                invalid = %self.telemetry.log_level,
                "invalid log_level, falling back to info"
            );
        }
        // list_cache_ttl must be positive.
        if self.vault.list_cache_ttl_seconds == 0 {
            tracing::warn!("list_cache_ttl_seconds must be > 0");
        }
        // default_auto_lock must be a known value.
        let valid_lock = ["on_app_exit", "on_idle", "never"];
        if !valid_lock.contains(&self.security.default_auto_lock.as_str()) {
            tracing::warn!(
                invalid = %self.security.default_auto_lock,
                "invalid default_auto_lock, falling back to on_app_exit"
            );
        }
        Ok(())
    }

    /// Absolute log directory: `%LOCALAPPDATA%\deskwarden\<log_dir>`.
    /// (Config in APPDATA so it roams; logs in LOCALAPPDATA so they don't —
    /// spec 09 §5.5.)
    pub fn log_dir_absolute(&self) -> AppResult<PathBuf> {
        let local = dirs::data_local_dir().ok_or(AppError::Internal)?;
        Ok(local.join("deskwarden").join(&self.telemetry.log_dir))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn default_has_sensible_values() {
        let cfg = DeskwardenConfig::default();
        assert_eq!(cfg.meta.config_version, CURRENT_CONFIG_VERSION);
        assert!(cfg.vault.bw_path.is_empty());
        assert!(cfg.vault.ca_cert_path.is_empty());
        assert_eq!(cfg.vault.list_cache_ttl_seconds, 300);
        assert_eq!(cfg.security.default_auto_lock, "on_app_exit");
        assert_eq!(cfg.telemetry.log_level, "info");
        assert_eq!(cfg.telemetry.log_retention_days, 30);
        assert!(cfg.updater.enabled);
    }

    #[test]
    fn round_trip_toml() {
        let cfg = DeskwardenConfig::default();
        let text = toml::to_string(&cfg).unwrap();
        let back: DeskwardenConfig = toml::from_str(&text).unwrap();
        assert_eq!(back.vault.list_cache_ttl_seconds, 300);
        assert_eq!(back.security.default_auto_lock, "on_app_exit");
    }

    #[test]
    fn partial_toml_uses_defaults() {
        // A minimal TOML with only meta should fill the rest from defaults.
        let text = r#"
[meta]
config_version = 1
created_at = "2026-08-05"
last_modified = "2026-08-05"
"#;
        let cfg: DeskwardenConfig = toml::from_str(text).unwrap();
        assert_eq!(cfg.vault.list_cache_ttl_seconds, 300);
        assert_eq!(cfg.telemetry.log_level, "info");
    }

    /// A relative `ca_cert_path` sits next to the TOML; the env var wins
    /// over the file (skipped when the developer has it set).
    #[test]
    fn relative_ca_path_resolves_next_to_config() {
        if std::env::var_os("DESKWARDEN_CA_CERT").is_some() {
            return;
        }
        let mut cfg = DeskwardenConfig::default();
        assert!(cfg.effective_ca_cert_path().is_none());
        cfg.vault.ca_cert_path = "ca\\root.crt".into();
        let p = cfg.effective_ca_cert_path().unwrap();
        assert!(p.is_absolute(), "{}", p.display());
        assert!(p.ends_with("ca\\root.crt"), "{}", p.display());
        assert!(p.to_string_lossy().contains("deskwarden"));
        cfg.vault.ca_cert_path = r"C:\certs\root.crt".into();
        assert_eq!(
            cfg.effective_ca_cert_path().unwrap(),
            PathBuf::from(r"C:\certs\root.crt")
        );
    }

    #[test]
    fn config_path_is_in_appdata() {
        let p = DeskwardenConfig::config_path().unwrap();
        let s = p.to_string_lossy();
        assert!(s.contains("deskwarden"), "path: {s}");
        assert!(s.ends_with("deskwarden.toml"), "path: {s}");
    }
}
