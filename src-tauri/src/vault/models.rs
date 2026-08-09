//! Cipher data models (spec 07 §5.1, §5.2).
//!
//! [`CipherResponse`] deserializes the full `bw list items` output (including
//! the decrypted password). It is converted immediately into a
//! [`CipherSummary`] that strips `password` / `totp` / `notes`, and the full
//! struct is then zeroized so plaintext only lives in memory briefly.
//!
//! # Schema notes (verified against bitwarden-clients source)
//! - `CipherType`: 1=Login 2=SecureNote 3=Card 4=Identity 5=SSHKey
//!   (`libs/common/src/vault/enums/cipher-type.ts`).
//! - `FieldType`: 0=Text 1=Hidden **2=Boolean 3=Linked**
//!   (`libs/common/src/vault/enums/field-type.enum.ts`). NOTE: spec 07 §2.1
//!   swapped Boolean/Linked; this module uses the CORRECT on-disk values.
//! - `login.password` / `login.totp` are `null` when the org policy
//!   `viewPassword=false` (`apps/cli/src/models/response/login.response.ts`).

use serde::{Deserialize, Serialize};
use zeroize::Zeroize;

use crate::error::AppResult;

/// Full cipher as returned by `bw list items` / `bw get item` (decrypted).
///
/// Only the fields used by Deskwarden are deserialized; `passwordHistory`,
/// `attachments`, etc. are skipped to minimize plaintext memory residency
/// (spec 07 §5.2).
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CipherResponse {
    pub id: String,
    #[serde(default)]
    pub organization_id: Option<String>,
    #[serde(default)]
    pub folder_id: Option<String>,
    #[serde(rename = "type")]
    pub cipher_type: u8,
    pub name: String,
    #[serde(default)]
    pub notes: Option<String>,
    #[serde(default)]
    pub favorite: bool,
    #[serde(default)]
    pub fields: Vec<FieldResponse>,
    #[serde(default)]
    pub login: Option<LoginResponse>,
    #[serde(default)]
    pub collection_ids: Vec<String>,
    #[serde(default)]
    pub revision_date: String,
}

#[derive(Debug, Clone, Deserialize)]
pub struct LoginResponse {
    #[serde(default)]
    pub username: Option<String>,
    #[serde(default)]
    pub password: Option<String>,
    #[serde(default)]
    pub totp: Option<String>,
    #[serde(default)]
    pub uris: Vec<LoginUriResponse>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct LoginUriResponse {
    #[serde(default)]
    pub uri: Option<String>,
    #[serde(default)]
    pub r#match: Option<i32>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct FieldResponse {
    #[serde(default)]
    pub name: Option<String>,
    #[serde(default)]
    pub value: Option<String>,
    #[serde(rename = "type", default)]
    pub field_type: u8,
}

/// Password-stripped summary that is safe to send to the WebView (spec 07
/// §3.1, 04 §3.7). Contains no `password`, `totp`, or `notes`.
#[derive(Debug, Clone, Serialize)]
pub struct CipherSummary {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub username: Option<String>,
    pub uris: Vec<String>,
    pub cipher_type: u8,
    #[serde(default)]
    pub favorite: bool,
    #[serde(default)]
    pub folder_id: Option<String>,
}

impl CipherResponse {
    /// Convert into a [`CipherSummary`], dropping all secret-bearing fields.
    /// `self` is consumed and should be zeroized by the caller after this.
    pub fn into_summary(mut self) -> CipherSummary {
        let username = self.login.as_ref().and_then(|l| l.username.clone());
        let uris = self
            .login
            .as_ref()
            .map(|l| {
                l.uris
                    .iter()
                    .filter_map(|u| u.uri.clone())
                    .collect::<Vec<_>>()
            })
            .unwrap_or_default();

        // Best-effort wipe of the secret-bearing fields on the full struct
        // before it is dropped. `notes`, login.password, login.totp are the
        // sensitive ones; the rest (id/name/username) are low-sensitivity and
        // also live in the summary.
        if let Some(ref mut login) = self.login {
            login.password.zeroize();
            login.totp.zeroize();
        }
        self.notes.zeroize();

        CipherSummary {
            id: self.id,
            name: self.name,
            username,
            uris,
            cipher_type: self.cipher_type,
            favorite: self.favorite,
            folder_id: self.folder_id,
        }
    }
}

/// The Bitwarden client session state (spec 07 §5.4). `bw status` returns
/// one of three `status` values: `unauthenticated` / `locked` / `unlocked`.
#[derive(Debug, Clone, Copy, Serialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum VaultState {
    Unauthenticated,
    Locked,
    Unlocked,
}

#[derive(Debug, Clone, Serialize)]
pub struct VaultStatus {
    pub state: VaultState,
    #[serde(default)]
    pub server_url: Option<String>,
    #[serde(default)]
    pub user_email: Option<String>,
}

impl VaultState {
    /// Map the raw `status` string from `bw status` JSON to the enum.
    pub fn from_status_str(s: &str) -> AppResult<Self> {
        match s {
            "unauthenticated" => Ok(VaultState::Unauthenticated),
            "locked" => Ok(VaultState::Locked),
            "unlocked" => Ok(VaultState::Unlocked),
            other => {
                tracing::warn!(status = %other, "unknown bw status, treating as unauthenticated");
                Ok(VaultState::Unauthenticated)
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn deserializes_full_cipher_and_strips_password() {
        let json = serde_json::json!([{
            "object": "item",
            "id": "abc-123",
            "organizationId": null,
            "folderId": "folder-1",
            "type": 1,
            "name": "GitHub",
            "notes": "secret notes",
            "favorite": true,
            "fields": [{ "name": "pin", "value": "1234", "type": 1 }],
            "login": {
                "username": "user@example.com",
                "password": "super-secret-password",
                "totp": "totp-secret",
                "uris": [{ "uri": "https://github.com", "match": null }]
            },
            "collectionIds": [],
            "revisionDate": "2026-08-05T00:00:00Z"
        }]);
        let arr: Vec<CipherResponse> = serde_json::from_value(json).unwrap();
        assert_eq!(arr.len(), 1);
        let summary = arr.into_iter().next().unwrap().into_summary();
        assert_eq!(summary.id, "abc-123");
        assert_eq!(summary.name, "GitHub");
        assert_eq!(summary.username.as_deref(), Some("user@example.com"));
        assert_eq!(summary.uris, vec!["https://github.com"]);
        assert_eq!(summary.cipher_type, 1);
        assert!(summary.favorite);
        assert_eq!(summary.folder_id.as_deref(), Some("folder-1"));
        // Summary must not contain secret fields.
        let serialized = serde_json::to_string(&summary).unwrap();
        assert!(!serialized.contains("super-secret-password"));
        assert!(!serialized.contains("totp-secret"));
        assert!(!serialized.contains("secret notes"));
    }

    #[test]
    fn handles_null_password_from_viewpassword_policy() {
        let json = serde_json::json!([{
            "id": "x", "type": 1, "name": "n", "favorite": false,
            "login": { "username": "u", "password": null, "totp": null, "uris": [] },
            "fields": [], "collectionIds": [], "revisionDate": "x"
        }]);
        let arr: Vec<CipherResponse> = serde_json::from_value(json).unwrap();
        let s = arr.into_iter().next().unwrap().into_summary();
        assert_eq!(s.username.as_deref(), Some("u"));
        assert!(s.uris.is_empty());
    }

    #[test]
    fn handles_missing_login() {
        // SecureNote (type 2) has no login object.
        let json = serde_json::json!([{
            "id": "x", "type": 2, "name": "note", "favorite": false,
            "fields": [], "collectionIds": [], "revisionDate": "x"
        }]);
        let arr: Vec<CipherResponse> = serde_json::from_value(json).unwrap();
        let s = arr.into_iter().next().unwrap().into_summary();
        assert_eq!(s.cipher_type, 2);
        assert!(s.username.is_none());
        assert!(s.uris.is_empty());
    }

    #[test]
    fn vault_state_from_status_string() {
        assert_eq!(
            VaultState::from_status_str("unlocked").unwrap(),
            VaultState::Unlocked
        );
        assert_eq!(
            VaultState::from_status_str("locked").unwrap(),
            VaultState::Locked
        );
        assert_eq!(
            VaultState::from_status_str("unauthenticated").unwrap(),
            VaultState::Unauthenticated
        );
        // Unknown falls back to unauthenticated.
        assert_eq!(
            VaultState::from_status_str("garbage").unwrap(),
            VaultState::Unauthenticated
        );
    }
}
