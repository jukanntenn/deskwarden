//! A JSON log layer that redacts every field it writes.
//!
//! # Why this exists
//!
//! tracing-subscriber's built-in JSON formatter serializes the event's field
//! map *directly* (`format/json.rs`: `serialize_entry("fields",
//! &event.field_map())`). A custom `FormatFields` is never consulted for
//! the event's own fields -- that hook only applies to span fields. So the
//! redactor the design called for (`fmt_fields(RedactingFields)`) silently did
//! nothing: every field, including `password` and `session`, was written
//! verbatim into the log file. The redaction was a safety net with a hole in
//! it.
//!
//! This layer writes the JSON itself and routes every field -- event fields
//! and span fields alike -- through [`super::redact::RedactingVisit`], so a
//! sensitive value can no longer reach the disk.

use std::io::Write as IoWrite;

use tracing::span;
use tracing::{Event, Subscriber};
use tracing_subscriber::fmt::format::Writer;
use tracing_subscriber::fmt::time::{FormatTime, SystemTime};
use tracing_subscriber::fmt::MakeWriter;
use tracing_subscriber::layer::Context;
use tracing_subscriber::registry::LookupSpan;
use tracing_subscriber::Layer;

use super::redact::RedactingVisit;

/// The rendered (and redacted) fields of a span, kept in the span's
/// extensions so every event of that span can repeat them.
#[derive(Clone, Debug)]
struct SpanFields(String);

/// A log layer that writes one redacted JSON object per line.
pub struct RedactingJsonLayer<W> {
    make_writer: W,
}

impl<W> RedactingJsonLayer<W> {
    /// Build a layer that writes through `make_writer`.
    pub fn new(make_writer: W) -> Self {
        Self { make_writer }
    }
}

impl<S, W> Layer<S> for RedactingJsonLayer<W>
where
    S: Subscriber + for<'lookup> LookupSpan<'lookup>,
    W: for<'a> MakeWriter<'a> + 'static,
{
    fn on_new_span(&self, attrs: &span::Attributes<'_>, id: &span::Id, ctx: Context<'_, S>) {
        // Render the span's fields once, redacted, and keep them with the
        // span. The operation id and the command name live here, which is
        // what makes the lines of one user action correlatable.
        let mut rendered = String::new();
        {
            let mut visitor = RedactingVisit::new(&mut rendered);
            let _ = visitor.open();
            attrs.record(&mut visitor);
            let _ = visitor.close();
        }
        if let Some(span) = ctx.span(id) {
            let mut extensions = span.extensions_mut();
            extensions.insert(SpanFields(rendered));
        }
    }

    fn on_event(&self, event: &Event<'_>, ctx: Context<'_, S>) {
        let mut writer = self.make_writer.make_writer();
        let line = render_event(event, &ctx);
        if writeln!(writer, "{line}").is_err() {
            // A log write must never take the app down.
        }
    }
}

/// Render one event as a JSON object.
fn render_event<S>(event: &Event<'_>, ctx: &Context<'_, S>) -> String
where
    S: Subscriber + for<'lookup> LookupSpan<'lookup>,
{
    let meta = event.metadata();
    let mut out = String::new();

    out.push_str("{\"timestamp\":\"");
    out.push_str(&timestamp());
    // The pid disambiguates two instances that write to the same log file
    // (a second copy of the app, a dev build next to an installed one).
    out.push_str("\",\"pid\":");
    out.push_str(&std::process::id().to_string());
    out.push_str(",\"level\":\"");
    out.push_str(&meta.level().to_string());
    out.push_str("\",\"target\":");
    push_json_string(&mut out, meta.target());

    // The event's own fields, through the redacting visitor.
    out.push_str(",\"fields\":");
    {
        let mut visitor = RedactingVisit::new(&mut out);
        let _ = visitor.open();
        event.record(&mut visitor);
        let _ = visitor.close();
    }

    // The span context: the operation id and command name of the action this
    // event belongs to.
    if let Some(scope) = ctx.event_scope(event) {
        let spans: Vec<_> = scope.from_root().collect();
        if !spans.is_empty() {
            out.push_str(",\"spans\":[");
            for (index, span) in spans.iter().enumerate() {
                if index > 0 {
                    out.push(',');
                }
                out.push_str("{\"name\":");
                push_json_string(&mut out, span.name());
                if let Some(SpanFields(fields)) = span.extensions().get::<SpanFields>() {
                    if let Some(inner) = strip_braces(fields) {
                        if !inner.is_empty() {
                            out.push(',');
                            out.push_str(inner);
                        }
                    }
                }
                out.push('}');
            }
            out.push(']');
        }
    }

    out.push('}');
    out
}

/// The current time, formatted like tracing-subscriber's own JSON output.
fn timestamp() -> String {
    let mut buffer = String::new();
    {
        let mut writer = Writer::new(&mut buffer);
        let _ = SystemTime.format_time(&mut writer);
    }
    buffer
}

/// Append a JSON string literal (including the quotes) to `out`.
fn push_json_string(out: &mut String, value: &str) {
    out.push('"');
    for c in value.chars() {
        match c {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            '\t' => out.push_str("\\t"),
            c if (c as u32) < 0x20 => {
                out.push_str(&format!("\\u{:04x}", c as u32));
            }
            c => out.push(c),
        }
    }
    out.push('"');
}

/// The content of a JSON object without its braces, or `None` when the value
/// is not a JSON object.
fn strip_braces(value: &str) -> Option<&str> {
    let trimmed = value.trim();
    let inner = trimmed.strip_prefix('{')?;
    inner.strip_suffix('}')
}
