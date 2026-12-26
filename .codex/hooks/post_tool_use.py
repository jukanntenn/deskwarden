#!/usr/bin/env python3
"""PostToolUse adapter (Codex): format apply_patch-edited files via prek.

Codex edits arrive as apply_patch command strings rather than a
file_path field, so the touched paths are parsed from the patch headers
(*** Update File: / *** Add File: / *** Move to:). Each path is then
formatted by prek's fmt group — prek is the single source of truth; this
script holds no formatter logic.

Runs from the repo root (hook cwd). Exit 0 = clean, 1 = files modified
(expected for a formatter) — both are success here. Any other failure is
reported to stderr but never blocks the session.
"""

from __future__ import annotations

import json
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]

PATCH_FILE_PREFIXES = ("*** Update File: ", "*** Add File: ")
MOVE_TO_PREFIX = "*** Move to: "


def patch_paths(command: str) -> list[str]:
    paths: list[str] = []
    pending: str | None = None
    for line in command.splitlines():
        if line.startswith(PATCH_FILE_PREFIXES):
            pending = line.split(": ", 1)[1].strip()
        elif line.startswith(MOVE_TO_PREFIX):
            if pending is not None:
                paths.append(line[len(MOVE_TO_PREFIX) :].strip())
                pending = None
        elif pending is not None:
            paths.append(pending)
            pending = None
    if pending is not None:
        paths.append(pending)
    return paths


def main() -> None:
    try:
        payload = json.load(sys.stdin)
    except json.JSONDecodeError:
        return

    command = (payload.get("tool_input") or {}).get("command")
    if not isinstance(command, str):
        return

    paths = [p for p in patch_paths(command) if Path(p).is_file() or (ROOT / p).is_file()]
    if not paths:
        return

    try:
        result = subprocess.run(
            ["prek", "run", "--group", "fmt", "--files", *paths],
            cwd=ROOT,
            capture_output=True,
            text=True,
            timeout=55,
        )
    except (subprocess.TimeoutExpired, OSError) as exc:
        print(f"prek fmt: {exc}", file=sys.stderr)
        return

    if result.returncode not in (0, 1):
        print(f"prek fmt failed (exit {result.returncode}):", file=sys.stderr)
        print(result.stdout, file=sys.stderr)
        print(result.stderr, file=sys.stderr)


if __name__ == "__main__":
    main()
    sys.exit(0)
