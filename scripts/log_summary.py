#!/usr/bin/env python3
"""Summarise a Deskwarden log file as a readable timeline.

The daily JSON log is the primary debugging artefact, but a wall of JSON is
hard to read. This script prints one line per event with the fields that
answer the questions a bug report needs answered: what was the app doing,
which bw command ran, how long did it take, and how did it fail?

Usage:
    python scripts/log_summary.py
    python scripts/log_summary.py "%LOCALAPPDATA%\\deskwarden\\logs\\deskwarden.log.2026-12-27"
    python scripts/log_summary.py --level warn
    python scripts/log_summary.py --grep bw.command
    python scripts/log_summary.py --last 40

The script only reads files; it never writes to or modifies the log.
"""

from __future__ import annotations

import argparse
import json
import os
import sys
from pathlib import Path

# Fields that are printed inline, in this order, when present.
INTERESTING = (
    "event",
    "command",
    "cmd",
    "op",
    "outcome",
    "error_code",
    "message_kind",
    "duration_ms",
    "sync_ms",
    "list_ms",
    "caret_ms",
    "count",
    "items",
    "exit_code",
    "stdout_bytes",
    "stderr_bytes",
    "anchor_source",
    "flipped",
    "shifted_x",
    "shifted_y",
    "direction",
    "keystrokes",
    "has_username",
    "has_password",
    "reason",
    "state",
    "fresh",
    "path",
    "version",
    "pid",
    "log_dir",
    "log_level",
)

LOG_DIR = Path(os.environ.get("LOCALAPPDATA", "")) / "deskwarden" / "logs"


def default_log_file() -> Path | None:
    """Today's log file, if one exists."""
    if not LOG_DIR.is_dir():
        return None
    candidates = sorted(LOG_DIR.glob("deskwarden.log.*"))
    if not candidates:
        return None
    return candidates[-1]


def format_event(entry: dict) -> str:
    fields = entry.get("fields", {}) or {}
    timestamp = entry.get("timestamp", "?")
    level = entry.get("level", "?")
    message = fields.get("message", "")
    parts = [f"{timestamp[11:23]:<12}", f"{level:<5}"]
    for name in INTERESTING:
        if name == "message":
            continue
        if name in fields:
            parts.append(f"{name}={fields[name]}")
    # The span context carries the operation id: every line of one user
    # action shares it, which is what makes the timeline reconstructable.
    for span in entry.get("spans", []) or []:
        if "op" in span:
            parts.append(f"op={span['op']}")
        if "command" in span:
            parts.append(f"command={span['command']}")
    line = " ".join(parts)
    if message:
        line = f"{line} | {message}"
    return line


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "path",
        nargs="?",
        help="log file to read (default: the newest log in LOCALAPPDATA)",
    )
    parser.add_argument(
        "--level",
        choices=("error", "warn", "info", "debug", "trace"),
        help="only show this level and above",
    )
    parser.add_argument("--grep", help="only show events whose text contains this")
    parser.add_argument("--last", type=int, help="only show the last N events")
    args = parser.parse_args(argv)

    path = Path(args.path) if args.path else default_log_file()
    if path is None or not path.is_file():
        print("no log file found", file=sys.stderr)
        return 1

    order = {"error": 0, "warn": 1, "info": 2, "debug": 3, "trace": 4}
    min_level = order.get((args.level or "").lower(), 99)

    lines: list[str] = []
    for raw in path.read_text(encoding="utf-8", errors="replace").splitlines():
        raw = raw.strip()
        if not raw:
            continue
        try:
            entry = json.loads(raw)
        except json.JSONDecodeError:
            continue
        level = str(entry.get("level", "")).lower()
        if order.get(level, 99) > min_level:
            continue
        rendered = format_event(entry)
        if args.grep and args.grep.lower() not in rendered.lower():
            continue
        lines.append(rendered)

    if args.last:
        lines = lines[-args.last :]

    print(f"# {path} ({len(lines)} events)")
    for line in lines:
        print(line)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
