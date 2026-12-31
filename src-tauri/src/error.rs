//! Unified error type for all Tauri commands.
//!
//! Every Tauri command returns [`AppResult`]. Errors serialize to a stable
//! `{ code, message, context }` JSON payload that the frontend parses with a
//! single zod schema and maps to localized copy via `ERROR_I18N_MAP`
//! (see spec 08).
//!
//! # Security
//! [`AppError::error_context`] and the `message` produced by `Display` MUST
//! never contain secrets (master password, session key, TOTP, vault item
//! names). Underlying IO/CLI error text is sanitized before it can reach a
//! context field — password tools cannot leak via error objects or logs.

use serde::{Serialize, Serializer};

/// A single 2FA challenge method returned by `bw login` when a second factor
/// is required. The frontend renders the matching input UI based on `method`.
///
/// Values mirror Bitwarden's `TwoFactorProviderType` enum (verified against
/// `libs/common/src/auth/enums/two-factor-provider-type.ts`):
/// 0 = Authenticator (TOTP), 1 = Email, 2 = Duo, 3 = YubiKey, 7 = WebAuthn.
/// First version primarily handles method 0; the others are carried for UI.
#[derive(Debug, Clone, Serialize)]
pub struct TwoFactorProvider {
    pub method: u8,
    pub name: String,
}

/// The single unified error enum. Variants are grouped by domain prefix
/// (`Vault*` / `Autofill*` / `Config*` / `Io` / `Internal`) so the frontend
/// needs only one zod schema and one i18n map (see spec 08 §3.1).
#[derive(Debug, thiserror::Error)]
pub enum AppError {
    // --- Vault: authentication ---
    #[error("Not logged in")]
    VaultNotLoggedIn,
    #[error("Vault is locked")]
    VaultLocked,
    #[error("Vault session is invalid")]
    VaultSessionInvalid,
    #[error("Two-factor authentication required")]
    VaultTwoFactorRequired { providers: Vec<TwoFactorProvider> },
    #[error("Two-factor code invalid")]
    VaultTwoFactorInvalid,
    /// The requested two-step method is not enabled for the account (the
    /// server has several methods enrolled and the chosen one is not among
    /// them). The user has to pick another method.
    #[error("Two-factor method unavailable")]
    VaultTwoFactorMethodUnavailable { method: u8 },
    #[error("Authentication failed")]
    VaultAuthFailed,
    /// The CLI profile has no server configured, so `bw login` silently
    /// targeted Bitwarden cloud and the cloud rejected the credentials. The
    /// account may live on a self-hosted server or the EU region — the UI
    /// guides the user to pick the right server and retries.
    #[error("No vault server configured")]
    VaultServerUnconfigured { url: String },
    /// The CLI could not reach the configured server. `reason` is a coarse,
    /// sanitized category (`refused` | `timeout` | `dns` | `reset` |
    /// `unreachable` | `aborted` | `network`) — never the raw CLI text.
    #[error("Vault server unreachable")]
    VaultServerUnreachable { url: String, reason: String },
    /// The server presented a certificate the CLI does not trust (self-signed
    /// or private CA — the usual self-hosted Vaultwarden setup).
    #[error("Vault server certificate rejected")]
    VaultServerTlsRejected { url: String },
    /// A two-step code was rejected and the server's own clock differs from
    /// this machine's by more than the TOTP window, so no valid code could
    /// ever be accepted until the clock is fixed.
    #[error("Clock skew detected")]
    VaultClockSkew { skew_seconds: i64 },
    /// `bw config server` refused to switch servers while an account is still
    /// logged in ("Logout required before server config update.").
    #[error("Server change requires logout")]
    VaultServerChangeNeedsLogout,

    // --- Vault: data ---
    #[error("Bitwarden CLI not found")]
    VaultCliNotFound { searched_paths: Vec<String> },
    #[error("Bitwarden CLI error")]
    VaultCliError,
    #[error("Vault sync failed")]
    VaultSyncFailed,
    #[error("Vault item not found")]
    VaultItemNotFound { item_id: String },
    #[error("Vault list failed")]
    VaultListFailed,

    // --- Autofill ---
    #[error("Injection blocked")]
    AutofillInjectionBlocked,
    #[error("Item has no username")]
    AutofillNoUsername { item_id: String },
    #[error("Item has no password")]
    AutofillNoPassword { item_id: String },
    #[error("Target window focus lost")]
    AutofillTargetFocusLost,

    // --- Config ---
    #[error("Invalid hotkey")]
    ConfigInvalidHotkey { hotkey: String },
    /// A user-entered server URL that is not a plain http(s) origin.
    #[error("Invalid server URL")]
    ConfigInvalidServerUrl { url: String },
    #[error("Config save failed")]
    ConfigSaveFailed,
    #[error("Config migration failed")]
    ConfigMigrationFailed { version: u32 },

    // --- Generic ---
    #[error("IO error: {path}")]
    Io { path: String },
    #[error("Internal error")]
    Internal,
}

impl AppError {
    /// Stable SCREAMING_SNAKE_CASE code, prefixed by domain. Max 50 chars.
    /// The frontend uses this as the `ERROR_I18N_MAP` key.
    pub fn error_code(&self) -> &'static str {
        match self {
            AppError::VaultNotLoggedIn => "VAULT_NOT_LOGGED_IN",
            AppError::VaultLocked => "VAULT_LOCKED",
            AppError::VaultSessionInvalid => "VAULT_SESSION_INVALID",
            AppError::VaultTwoFactorRequired { .. } => "VAULT_TWO_FACTOR_REQUIRED",
            AppError::VaultTwoFactorInvalid => "VAULT_TWO_FACTOR_INVALID",
            AppError::VaultTwoFactorMethodUnavailable { .. } => {
                "VAULT_TWO_FACTOR_METHOD_UNAVAILABLE"
            }
            AppError::VaultAuthFailed => "VAULT_AUTH_FAILED",
            AppError::VaultServerUnconfigured { .. } => "VAULT_SERVER_UNCONFIGURED",
            AppError::VaultServerUnreachable { .. } => "VAULT_SERVER_UNREACHABLE",
            AppError::VaultServerTlsRejected { .. } => "VAULT_SERVER_TLS_REJECTED",
            AppError::VaultClockSkew { .. } => "VAULT_CLOCK_SKEW",
            AppError::VaultServerChangeNeedsLogout => "VAULT_SERVER_CHANGE_NEEDS_LOGOUT",
            AppError::VaultCliNotFound { .. } => "VAULT_CLI_NOT_FOUND",
            AppError::VaultCliError => "VAULT_CLI_ERROR",
            AppError::VaultSyncFailed => "VAULT_SYNC_FAILED",
            AppError::VaultItemNotFound { .. } => "VAULT_ITEM_NOT_FOUND",
            AppError::VaultListFailed => "VAULT_LIST_FAILED",
            AppError::AutofillInjectionBlocked => "AUTOFILL_INJECTION_BLOCKED",
            AppError::AutofillNoUsername { .. } => "AUTOFILL_NO_USERNAME",
            AppError::AutofillNoPassword { .. } => "AUTOFILL_NO_PASSWORD",
            AppError::AutofillTargetFocusLost => "AUTOFILL_TARGET_FOCUS_LOST",
            AppError::ConfigInvalidHotkey { .. } => "CONFIG_INVALID_HOTKEY",
            AppError::ConfigInvalidServerUrl { .. } => "CONFIG_INVALID_SERVER_URL",
            AppError::ConfigSaveFailed => "CONFIG_SAVE_FAILED",
            AppError::ConfigMigrationFailed { .. } => "CONFIG_MIGRATION_FAILED",
            AppError::Io { .. } => "IO_ERROR",
            AppError::Internal => "INTERNAL_ERROR",
        }
    }

    /// Structured context for the frontend (e.g. `{ providers }`,
    /// `{ itemId }`, `{ searched_paths }`). MUST NOT contain secrets.
    pub fn error_context(&self) -> serde_json::Value {
        match self {
            AppError::VaultTwoFactorRequired { providers } => serde_json::json!({
                "providers": providers,
            }),
            AppError::VaultTwoFactorMethodUnavailable { method } => serde_json::json!({
                "method": method,
            }),
            AppError::VaultCliNotFound { searched_paths } => serde_json::json!({
                "searchedPaths": searched_paths,
            }),
            AppError::VaultServerUnreachable { url, reason } => serde_json::json!({
                "url": url,
                "reason": reason,
            }),
            AppError::VaultServerUnconfigured { url } => serde_json::json!({
                "url": url,
            }),
            AppError::VaultServerTlsRejected { url } => serde_json::json!({
                "url": url,
            }),
            AppError::VaultClockSkew { skew_seconds } => serde_json::json!({
                "skewSeconds": skew_seconds,
            }),
            AppError::VaultItemNotFound { item_id }
            | AppError::AutofillNoUsername { item_id }
            | AppError::AutofillNoPassword { item_id } => serde_json::json!({
                "itemId": item_id,
            }),
            AppError::ConfigInvalidHotkey { hotkey } => serde_json::json!({
                "hotkey": hotkey,
            }),
            AppError::ConfigInvalidServerUrl { url } => serde_json::json!({
                "url": url,
            }),
            AppError::ConfigMigrationFailed { version } => serde_json::json!({
                "version": version,
            }),
            AppError::Io { path } => serde_json::json!({ "path": path }),
            // Variants with no structured context.
            _ => serde_json::Value::Null,
        }
    }

    /// Optional suggestion key the frontend maps via `SUGGESTION_I18N_MAP`
    /// to a remediation hint (e.g. "install the CLI", "run as admin").
    pub fn suggestion(&self) -> Option<&'static str> {
        match self {
            AppError::VaultNotLoggedIn => Some("go_login"),
            AppError::VaultLocked | AppError::VaultSessionInvalid => Some("go_unlock"),
            AppError::VaultTwoFactorInvalid => Some("retry_totp"),
            AppError::VaultTwoFactorMethodUnavailable { .. } => Some("choose_two_factor_method"),
            AppError::VaultAuthFailed => Some("check_credentials"),
            AppError::VaultServerUnconfigured { .. } => Some("set_server_url"),
            AppError::VaultServerUnreachable { .. } => Some("check_server"),
            AppError::VaultServerTlsRejected { .. } => Some("trust_server_cert"),
            AppError::VaultClockSkew { .. } => Some("sync_clock"),
            AppError::VaultServerChangeNeedsLogout => Some("logout_first"),
            AppError::VaultCliNotFound { .. } => Some("install_cli"),
            AppError::VaultCliError => Some("check_bw_status"),
            AppError::VaultSyncFailed | AppError::VaultListFailed => Some("retry_later"),
            AppError::VaultItemNotFound { .. } => None,
            AppError::VaultTwoFactorRequired { .. } => None,
            AppError::AutofillInjectionBlocked => Some("run_as_admin"),
            AppError::AutofillNoUsername { .. } | AppError::AutofillNoPassword { .. } => None,
            AppError::AutofillTargetFocusLost => Some("retry"),
            AppError::ConfigInvalidHotkey { .. } => None,
            AppError::ConfigInvalidServerUrl { .. } => Some("check_server_url"),
            AppError::ConfigSaveFailed => None,
            AppError::ConfigMigrationFailed { .. } => None,
            AppError::Io { .. } => None,
            AppError::Internal => Some("report_issue"),
        }
    }
}

impl Serialize for AppError {
    /// Serialize to `{ code, message, context }` so the frontend can parse
    /// every error with one zod schema (spec 08 §3.2). `suggestion` is also
    /// included for convenience.
    fn serialize<S>(&self, serializer: S) -> Result<S::Ok, S::Error>
    where
        S: Serializer,
    {
        use serde::ser::SerializeMap;

        let mut map = serializer.serialize_map(Some(4))?;
        map.serialize_entry("code", self.error_code())?;
        map.serialize_entry("message", &self.to_string())?;
        map.serialize_entry("context", &self.error_context())?;
        if let Some(suggestion) = self.suggestion() {
            map.serialize_entry("suggestion", suggestion)?;
        }
        map.end()
    }
}

/// Convenience alias used by every Tauri command.
pub type AppResult<T> = Result<T, AppError>;

/// Allow `?` to propagate Tauri's own error type. Sanitizes the underlying
/// message so sensitive strings can never leak via the error path.
impl From<tauri::Error> for AppError {
    fn from(e: tauri::Error) -> Self {
        tracing::warn!(error = ?e, "tauri error");
        AppError::Internal
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn code_is_screaming_snake_and_prefix() {
        let cases = [
            (AppError::VaultLocked, "VAULT_LOCKED"),
            (
                AppError::AutofillInjectionBlocked,
                "AUTOFILL_INJECTION_BLOCKED",
            ),
            (AppError::ConfigSaveFailed, "CONFIG_SAVE_FAILED"),
            (AppError::Internal, "INTERNAL_ERROR"),
        ];
        for (err, expected) in cases {
            let code = err.error_code();
            assert_eq!(code, expected);
            assert!(code.len() <= 50, "code {code} exceeds 50 chars");
            assert!(
                code.chars()
                    .all(|c| c.is_ascii_uppercase() || c == '_' || c.is_ascii_digit()),
                "code {code} must be SCREAMING_SNAKE"
            );
        }
    }

    #[test]
    fn two_factor_carries_providers() {
        let err = AppError::VaultTwoFactorRequired {
            providers: vec![TwoFactorProvider {
                method: 0,
                name: "Authenticator".into(),
            }],
        };
        let ctx = err.error_context();
        assert_eq!(ctx["providers"][0]["method"], 0);
        assert_eq!(ctx["providers"][0]["name"], "Authenticator");
    }

    #[test]
    fn item_context_carries_item_id() {
        let err = AppError::VaultItemNotFound {
            item_id: "abc-123".into(),
        };
        assert_eq!(err.error_context()["itemId"], "abc-123");
    }

    #[test]
    fn suggestion_map_is_complete() {
        // Ensure every variant has a defined suggestion mapping (None is valid).
        let all = [
            AppError::VaultNotLoggedIn,
            AppError::VaultLocked,
            AppError::VaultSessionInvalid,
            AppError::VaultTwoFactorRequired { providers: vec![] },
            AppError::VaultTwoFactorInvalid,
            AppError::VaultTwoFactorMethodUnavailable { method: 1 },
            AppError::VaultAuthFailed,
            AppError::VaultServerUnconfigured {
                url: "https://vault.bitwarden.com".into(),
            },
            AppError::VaultServerUnreachable {
                url: "https://vault.example.com".into(),
                reason: "timeout".into(),
            },
            AppError::VaultServerTlsRejected {
                url: "https://vault.example.com".into(),
            },
            AppError::VaultClockSkew { skew_seconds: -95 },
            AppError::VaultServerChangeNeedsLogout,
            AppError::VaultCliNotFound {
                searched_paths: vec![],
            },
            AppError::VaultCliError,
            AppError::VaultSyncFailed,
            AppError::VaultItemNotFound {
                item_id: "x".into(),
            },
            AppError::VaultListFailed,
            AppError::AutofillInjectionBlocked,
            AppError::AutofillNoUsername {
                item_id: "x".into(),
            },
            AppError::AutofillNoPassword {
                item_id: "x".into(),
            },
            AppError::AutofillTargetFocusLost,
            AppError::ConfigInvalidHotkey { hotkey: "x".into() },
            AppError::ConfigInvalidServerUrl { url: "x".into() },
            AppError::ConfigSaveFailed,
            AppError::ConfigMigrationFailed { version: 0 },
            AppError::Io { path: "x".into() },
            AppError::Internal,
        ];
        for err in all {
            let _ = err.suggestion();
            let _ = err.error_code();
            let _ = err.error_context();
        }
    }

    #[test]
    fn serializes_to_code_message_context() {
        let err = AppError::VaultLocked;
        let json = serde_json::to_value(&err).unwrap();
        assert_eq!(json["code"], "VAULT_LOCKED");
        assert_eq!(json["message"], "Vault is locked");
        assert!(json.get("context").is_some());
        assert_eq!(json["suggestion"], "go_unlock");
    }

    #[test]
    fn unconfigured_server_carries_cloud_url_and_set_server_hint() {
        let err = AppError::VaultServerUnconfigured {
            url: "https://vault.bitwarden.com".into(),
        };
        assert_eq!(err.error_code(), "VAULT_SERVER_UNCONFIGURED");
        assert_eq!(err.suggestion(), Some("set_server_url"));
        let json = serde_json::to_value(&err).unwrap();
        assert_eq!(json["code"], "VAULT_SERVER_UNCONFIGURED");
        assert_eq!(json["context"]["url"], "https://vault.bitwarden.com");
        assert_eq!(json["suggestion"], "set_server_url");
    }

    #[test]
    fn context_message_contain_no_secrets() {
        // Belt-and-suspenders: ensure no variant leaks secret-looking strings.
        let err = AppError::VaultCliError;
        let json = serde_json::to_string(&err).unwrap();
        assert!(!json.contains("password"));
        assert!(!json.contains("session"));
        assert!(!json.contains("totp"));
    }
}
