#!/usr/bin/env python3
"""PostToolUse adapter: format the edited file via prek's fmt group.

prek (prek.toml + site/prek.toml + src-tauri/prek.toml) is the single
source of truth for formatting; this script only translates the hook
protocol into a prek invocation. No formatter logic lives here, so it can
never drift from prek/CI.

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


def main() -> None:
    try:
        payload = json.load(sys.stdin)
    except json.JSONDecodeError:
        return

    file_path = (payload.get("tool_input") or {}).get("file_path")
    if not isinstance(file_path, str):
        return
    if not (Path(file_path).is_file() or (ROOT / file_path).is_file()):
        return

    try:
        result = subprocess.run(
            ["prek", "run", "--group", "fmt", "--files", file_path],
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
