//! Field redaction for the log file (spec 11 §3.2, approved deviation).
//!
//! [`RedactingVisit`] renders every recorded field as one JSON object; any
//! field whose name matches [`SENSITIVE`] is written as `"[REDACTED]"`
//! instead of its real value. Non-sensitive fields are written verbatim as
//! JSON.
//!
//! This replaces the spec's `RedactingVisitor + with_visitor_factory` design
//! (the latter API does not exist in tracing-subscriber 0.3, and a bare `Visit`
//! cannot rewrite another layer's output).
//!
//! # Why the file layer does not use the built-in JSON formatter
//!
//! tracing-subscriber's JSON formatter serializes the event's field map
//! directly and never consults the configured `FormatFields`, so attaching
//! a redactor with `fmt_fields(...)` had no effect on the event's own
//! fields: `password` and `session` values were written verbatim into the
//! log file. The file layer therefore uses
//! [`super::json_layer::RedactingJsonLayer`], which renders every field --
//! event and span -- through this visitor.

use std::fmt::{self, Write};

use tracing::field::{Field, Visit};
use tracing_subscriber::field::RecordFields;
use tracing_subscriber::fmt::format::{FormatFields, Writer};

/// Field names whose values must never appear in logs. Matched as a substring
/// (case-insensitive) so `master_password`, `password_hash`, `session_key`,
/// `auth_token`, etc. are all caught.
const SENSITIVE: &[&str] = &[
    "password",
    "session",
    "totp",
    "secret",
    "token",
    "master_password",
    "authtoken",
    // Extended set: names that only appear in credentials or personal data.
    // Matching stays substring-based, so `api_key`/`apikey`/`private_key`
    // are covered by one entry each. Bare "key" and "code" are deliberately
    // NOT in the list: they would swallow useful diagnostics
    // (`error_code`, `item_key`, `message_kind`).
    "credential",
    "api_key",
    "apikey",
    "private_key",
    "passphrase",
    "bearer",
    "cookie",
    "master",
    "otp",
];

/// True iff `name` looks sensitive.
pub fn is_sensitive(name: &str) -> bool {
    let lower = name.to_lowercase();
    SENSITIVE.iter().any(|s| lower.contains(s))
}

/// Maximum length of a sanitized free-text snippet written to the log.
pub const MAX_TEXT_LEN: usize = 240;

/// Minimum length of a blob that is treated as a possible secret.
const MIN_BLOB_LEN: usize = 24;

/// Scrub free-form text (a CLI message, a stderr tail) before it is written
/// to the log.
///
/// The CLI's failure text is the single most useful diagnostic Deskwarden
/// has — `"Vault is locked."`, `"node is not recognized"` — but it is
/// uncontrolled text that may echo the account address or a session key.
/// This scrubs it in three passes:
/// 1. e-mail addresses → `***@***` (the CLI's "You are already logged in
///    as <email>" message carries the account address).
/// 2. Long base64/hex-looking blobs → `***` (a session key is base64 and
///    must never reach a log file, spec 11 §3.2).
/// 3. Whitespace collapsing + truncation to [`MAX_TEXT_LEN`].
///
/// The result is a *diagnostic*, not a faithful copy: long enough to
/// classify a failure, short and scrubbed enough to be safe to keep.
pub fn sanitize_text(input: &str) -> String {
    let scrubbed = scrub_secrets(input);
    let mut out: String = scrubbed.chars().take(MAX_TEXT_LEN).collect();
    if scrubbed.chars().count() > MAX_TEXT_LEN {
        out.push_str(" [truncated]");
    }
    out
}

/// Mask an e-mail address for logging: keeps the domain (which identifies
/// the server/account) and the first character of the local part.
///
/// `user@example.com` → `u***@example.com`. Returns `"***"` when the
/// input does not look like an address.
pub fn mask_email(email: &str) -> String {
    let Some((local, domain)) = email.split_once('@') else {
        return "***".to_string();
    };
    if local.is_empty() || domain.is_empty() {
        return "***".to_string();
    }
    let first: String = local.chars().take(1).collect();
    format!("{first}***@{domain}")
}

/// Replace secret-shaped substrings and collapse whitespace.
fn scrub_secrets(input: &str) -> String {
    let chars: Vec<char> = input.chars().collect();
    let mut out = String::with_capacity(input.len());
    let mut i = 0;

    while i < chars.len() {
        let c = chars[i];

        // Whitespace (newlines included) collapses to a single space so a
        // multi-line CLI error stays on one log line.
        if c.is_whitespace() {
            if !out.is_empty() && !out.ends_with(' ') {
                out.push(' ');
            }
            i += 1;
            continue;
        }

        // E-mail address: local part before '@', domain after it.
        if c == '@' {
            let start = email_local_start(&chars, i);
            let end = email_domain_end(&chars, i);
            if start < i && end > i {
                out.push_str("***@***");
                i = end;
                continue;
            }
        }

        // Blob scan: a run of base64/hex characters is either a secret
        // (redact) or ordinary text (keep).
        if is_blob_char(c) {
            let start = i;
            while i < chars.len() && is_blob_char(chars[i]) {
                i += 1;
            }
            let run: String = chars[start..i].iter().collect();
            if run.chars().count() >= MIN_BLOB_LEN && looks_like_secret(&run) {
                out.push_str("***");
            } else {
                out.push_str(&run);
            }
            continue;
        }

        out.push(c);
        i += 1;
    }

    out.trim().to_string()
}

/// Start index of the local part of the e-mail address ending at `at`.
fn email_local_start(chars: &[char], at: usize) -> usize {
    let mut start = at;
    while start > 0 && is_email_local_char(chars[start - 1]) {
        start -= 1;
    }
    start
}

/// End index (exclusive) of the domain of the e-mail address starting after
/// `at`. `None` when the domain has no dot (not an address).
fn email_domain_end(chars: &[char], at: usize) -> usize {
    let mut end = at + 1;
    while end < chars.len() && is_email_domain_char(chars[end]) {
        end += 1;
    }
    // A domain without a dot is not an e-mail domain.
    if !chars[at + 1..end].contains(&'.') {
        return at + 1;
    }
    end
}

fn is_email_local_char(c: char) -> bool {
    c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '%' | '+' | '-')
}

fn is_email_domain_char(c: char) -> bool {
    c.is_ascii_alphanumeric() || c == '.' || c == '-'
}

/// Characters that can occur inside a base64 / hex blob.
fn is_blob_char(c: char) -> bool {
    c.is_ascii_alphanumeric() || matches!(c, '+' | '/' | '=' | '_' | '-')
}

/// A long blob is treated as a secret when it carries base64/hex entropy:
/// it contains a digit, a '+'/'/'/'=' padding character, or it is a pure
/// hex string of at least 32 characters.
fn looks_like_secret(run: &str) -> bool {
    if run
        .chars()
        .any(|c| c.is_ascii_digit() || matches!(c, '+' | '/' | '='))
    {
        return true;
    }
    run.chars().count() >= 32 && run.chars().all(|c| c.is_ascii_hexdigit())
}

/// A [`FormatFields`] that redacts sensitive field values.
///
/// Rendering the fields as a JSON object keeps one implementation for both
/// log layers: the file layer writes JSON, and the console layer gets the
/// same values in the same shape -- so a value that is redacted in the file
/// is redacted on the console too.
#[derive(Default)]
pub struct RedactingFields;

impl<'a> FormatFields<'a> for RedactingFields {
    fn format_fields<R: RecordFields>(&self, writer: Writer<'_>, fields: R) -> fmt::Result {
        let mut visit = RedactingVisit::new(writer);
        visit.open()?;
        fields.record(&mut visit);
        visit.close()?;
        Ok(())
    }
}

/// Visitor that writes JSON fields, redacting sensitive values. The first
/// field writes without a leading comma; subsequent fields prepend one.
///
/// Generic over the sink so the same visitor can render an event's fields
/// into the log file (a `String`) and a span's fields into the span's
/// extensions.
pub(crate) struct RedactingVisit<W> {
    writer: W,
    first: bool,
}

impl<W: Write> RedactingVisit<W> {
    pub(crate) fn new(writer: W) -> Self {
        Self {
            writer,
            first: true,
        }
    }

    /// Open the JSON object.
    pub(crate) fn open(&mut self) -> fmt::Result {
        self.writer.write_str("{")
    }

    /// Close the JSON object.
    pub(crate) fn close(&mut self) -> fmt::Result {
        self.writer.write_str("}")
    }

    fn write_name(&mut self, name: &str) -> fmt::Result {
        if !self.first {
            self.writer.write_str(",")?;
        }
        self.first = false;
        // JSON-encode the field name (it is trusted but be safe).
        write!(self.writer, "\"{}\":", json_escape(name))
    }

    fn write_redacted(&mut self, name: &str) -> fmt::Result {
        self.write_name(name)?;
        self.writer.write_str("\"[REDACTED]\"")
    }
}

impl<W: Write> Visit for RedactingVisit<W> {
    fn record_str(&mut self, field: &Field, value: &str) {
        let name = field.name();
        let _ = if is_sensitive(name) {
            self.write_redacted(name)
        } else {
            self.write_name(name)
                .and_then(|()| write!(self.writer, "\"{}\"", json_escape(value)))
        };
    }

    fn record_bool(&mut self, field: &Field, value: bool) {
        let name = field.name();
        let _ = if is_sensitive(name) {
            self.write_redacted(name)
        } else {
            self.write_name(name)
                .and_then(|()| write!(self.writer, "{value}"))
        };
    }

    fn record_i64(&mut self, field: &Field, value: i64) {
        let name = field.name();
        let _ = if is_sensitive(name) {
            self.write_redacted(name)
        } else {
            self.write_name(name)
                .and_then(|()| write!(self.writer, "{value}"))
        };
    }

    fn record_u64(&mut self, field: &Field, value: u64) {
        let name = field.name();
        let _ = if is_sensitive(name) {
            self.write_redacted(name)
        } else {
            self.write_name(name)
                .and_then(|()| write!(self.writer, "{value}"))
        };
    }

    fn record_f64(&mut self, field: &Field, value: f64) {
        let name = field.name();
        let _ = if is_sensitive(name) {
            self.write_redacted(name)
        } else {
            self.write_name(name)
                .and_then(|()| write!(self.writer, "{value}"))
        };
    }

    fn record_debug(&mut self, field: &Field, value: &dyn fmt::Debug) {
        let name = field.name();
        let _ = if is_sensitive(name) {
            self.write_redacted(name)
        } else {
            self.write_name(name)
                .and_then(|()| write!(self.writer, "\"{}\"", json_escape(&format!("{value:?}"))))
        };
    }
}

/// Minimal JSON string escaper (avoids pulling in serde just for field names).
fn json_escape(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for c in s.chars() {
        match c {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            '\t' => out.push_str("\\t"),
            c if (c as u32) < 0x20 => {
                let _ = write!(out, "\\u{:04x}", c as u32);
            }
            c => out.push(c),
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sensitive_names_detected() {
        assert!(is_sensitive("password"));
        assert!(is_sensitive("master_password"));
        assert!(is_sensitive("session_key"));
        assert!(is_sensitive("BW_SESSION"));
        assert!(is_sensitive("authToken"));
        assert!(!is_sensitive("vault_state"));
        assert!(!is_sensitive("item_id"));
        assert!(!is_sensitive("duration_ms"));
    }

    #[test]
    fn json_escape_quotes_and_backslashes() {
        assert_eq!(json_escape(r#"a"b\c"#), r#"a\"b\\c"#);
        assert_eq!(json_escape("line\nbreak"), "line\\nbreak");
    }

    #[test]
    fn redaction_predicate_covers_known_sensitive_names() {
        // The Visit dispatch routes by `is_sensitive(field.name())`; verify
        // the predicate catches every name the spec lists.
        for s in [
            "password",
            "master_password",
            "session_key",
            "totp",
            "secret",
            "token",
            "authToken",
        ] {
            assert!(is_sensitive(s), "expected sensitive: {s}");
        }
        for s in ["vault_state", "item_id", "duration_ms", "count"] {
            assert!(!is_sensitive(s), "expected non-sensitive: {s}");
        }
    }

    #[test]
    fn extended_sensitive_names_detected() {
        assert!(is_sensitive("api_key"));
        assert!(is_sensitive("apikey"));
        assert!(is_sensitive("private_key"));
        assert!(is_sensitive("client_secret"));
        assert!(is_sensitive("access_token"));
        assert!(is_sensitive("refresh_token"));
        assert!(is_sensitive("otp_code"));
        assert!(is_sensitive("credential_blob"));
        assert!(is_sensitive("Cookie"));
        // Diagnostics that must survive redaction.
        assert!(!is_sensitive("error_code"));
        assert!(!is_sensitive("message_kind"));
        assert!(!is_sensitive("item_key"));
        assert!(!is_sensitive("stdout_bytes"));
    }

    #[test]
    fn sanitize_redacts_email_addresses() {
        let s = sanitize_text("You are already logged in as deskwarden.e2e@example.com.");
        assert!(!s.contains("deskwarden.e2e@example.com"), "got: {s}");
        assert!(s.contains("***@***"), "got: {s}");
    }

    #[test]
    fn sanitize_redacts_base64_blobs() {
        // A bw session key is base64 and must never reach the log.
        let key = "c2Vzc2lvbi1rZXktdmFsdWUtZm9yLXRlc3Rpbmc=";
        let s = sanitize_text(&format!("session={key} done"));
        assert!(!s.contains(key), "got: {s}");
        assert!(s.contains("***"), "got: {s}");
    }

    #[test]
    fn sanitize_collapses_whitespace_and_truncates() {
        let s = sanitize_text("line one\nline two");
        assert_eq!(s, "line one line two");
        let long = "x".repeat(MAX_TEXT_LEN * 2);
        let s = sanitize_text(&long);
        assert!(
            s.ends_with("[truncated]"),
            "got tail: {:?}",
            &s[s.len().saturating_sub(20)..]
        );
        assert!(s.len() < long.len());
    }

    #[test]
    fn sanitize_keeps_ordinary_diagnostics_readable() {
        let s = sanitize_text("Vault is locked.");
        assert_eq!(s, "Vault is locked.");
        let s = sanitize_text(
            "Invalid TOTP code! Server time: 2026-12-27 05:01:05.239Z IP: 172.19.0.1",
        );
        assert!(s.contains("Invalid TOTP code!"), "got: {s}");
        assert!(s.contains("172.19.0.1"), "got: {s}");
    }

    #[test]
    fn mask_email_keeps_domain_only() {
        assert_eq!(mask_email("user@example.com"), "u***@example.com");
        assert_eq!(mask_email("not-an-email"), "***");
        assert_eq!(mask_email("@example.com"), "***");
    }

    #[test]
    fn visitor_is_generic_over_its_sink() {
        // Compile-check that the visitor can render into any fmt::Write sink
        // (the log file uses a String, the span fields use their own buffer).
        let mut buffer = String::new();
        let visitor = RedactingVisit::new(&mut buffer);
        let _ = visitor;
    }
}
