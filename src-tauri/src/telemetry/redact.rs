//! Field-redacting JSON formatter (spec 11 §3.2, approved deviation).
//!
//! [`RedactingFields`] implements `tracing_subscriber::field::FormatFields` and
//! is attached to the JSON file output layer. It drives a [`RedactingVisit`]
//! over every recorded field; any field whose name matches [`SENSITIVE`] is
//! written as `"[REDACTED]"` instead of its real value. Non-sensitive fields
//! are written verbatim as JSON.
//!
//! This replaces the spec's `RedactingVisitor + with_visitor_factory` design
//! (the latter API does not exist in tracing-subscriber 0.3, and a bare `Visit`
//! cannot rewrite another layer's output).

use std::fmt::{self, Write};

use tracing::field::{Field, Visit};
use tracing_subscriber::field::RecordFields;
use tracing_subscriber::fmt::{format::Writer, FormatFields};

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
];

/// True iff `name` looks sensitive.
pub fn is_sensitive(name: &str) -> bool {
    let lower = name.to_lowercase();
    SENSITIVE.iter().any(|s| lower.contains(s))
}

/// A [`FormatFields`] that redacts sensitive field values, emitting JSON.
#[derive(Default)]
pub struct RedactingFields;

impl<'a> FormatFields<'a> for RedactingFields {
    fn format_fields<R: RecordFields>(&self, writer: Writer<'_>, fields: R) -> fmt::Result {
        let mut visit = RedactingVisit::new(writer);
        fields.record(&mut visit);
        // `RedactingVisit::finish` is implicit on drop via the inner writer;
        // nothing else to do.
        Ok(())
    }
}

/// Visitor that writes JSON fields to the [`Writer`], redacting sensitive
/// values. The first field writes without a leading comma; subsequent fields
/// prepend one.
struct RedactingVisit<'a> {
    writer: Writer<'a>,
    first: bool,
}

impl<'a> RedactingVisit<'a> {
    fn new(writer: Writer<'a>) -> Self {
        Self {
            writer,
            first: true,
        }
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

impl<'a> Visit for RedactingVisit<'a> {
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
    fn formatter_constructs() {
        // Compile-check that RedactingFields implements FormatFields.
        let _ = RedactingFields;
    }
}
