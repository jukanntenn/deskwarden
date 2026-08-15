#!/usr/bin/env python3
"""Stop adapter: full-tree lint gate via prek's lint group.

prek is the single source of truth for linting; this script only converts
prek's exit code into the hook protocol's block decision. Fires once per
turn (guarded by stop_hook_active). Always exits 0 — the JSON decision on
stdout drives the block, not the process exit code.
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

    if payload.get("stop_hook_active"):
        return

    try:
        result = subprocess.run(
            ["prek", "run", "--group", "lint", "--all-files"],
            cwd=ROOT,
            capture_output=True,
            text=True,
            timeout=290,
        )
    except (subprocess.TimeoutExpired, OSError) as exc:
        print(f"prek lint: {exc}", file=sys.stderr)
        return

    if result.returncode != 0:
        diagnostics = (result.stdout + "\n" + result.stderr).strip()
        print(
            json.dumps(
                {
                    "decision": "block",
                    "reason": (
                        "prek lint failed — lint errors must be fixed before "
                        "finishing:\n" + diagnostics
                    ),
                }
            )
        )


if __name__ == "__main__":
    main()
    sys.exit(0)
