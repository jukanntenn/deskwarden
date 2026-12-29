#!/usr/bin/env python3
"""Check word budgets for the design specs under ``specs/deskwarden/``.

The manifest ``specs/deskwarden/doc-budgets.json`` is the single home for
every documented file's ``target`` and ``ceiling``. This script fails when:

* a Markdown file under ``specs/deskwarden/`` has no budget entry;
* a budget entry names a file that does not exist;
* a file exceeds its ceiling;
* an entry is malformed (missing/negative values, ``target > ceiling``).

Counts are prose units: each CJK ideograph counts as one, each latin word
(letters/digits/underscore runs) counts as one. Fenced code blocks are
excluded; tables and inline code are counted.
"""

from __future__ import annotations

import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SPECS = ROOT / "specs" / "deskwarden"
MANIFEST = SPECS / "doc-budgets.json"

FENCE_RE = re.compile(r"^```.*?^```\s*$", re.DOTALL | re.MULTILINE)
CJK_RE = re.compile(r"[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]")
LATIN_RE = re.compile(r"[A-Za-z0-9_]+")


def count_words(text: str) -> int:
    prose = FENCE_RE.sub("", text)
    return len(CJK_RE.findall(prose)) + len(LATIN_RE.findall(prose))


def load_manifest() -> dict[str, dict[str, int]]:
    raw = json.loads(MANIFEST.read_text(encoding="utf-8"))
    if not isinstance(raw, dict):
        raise ValueError("manifest must be a JSON object")
    return raw


def check() -> int:
    try:
        manifest = load_manifest()
    except (OSError, ValueError) as exc:
        print(f"error: cannot read {MANIFEST.relative_to(ROOT)}: {exc}", file=sys.stderr)
        return 2

    errors: list[str] = []
    documented = {p.relative_to(ROOT).as_posix() for p in SPECS.rglob("*.md")}

    for rel in sorted(documented - manifest.keys()):
        errors.append(f"{rel}: no budget entry")
    for rel in sorted(manifest.keys() - documented):
        errors.append(f"{rel}: budgeted file does not exist")

    rows: list[tuple[str, int, int, int]] = []
    for rel in sorted(documented & manifest.keys()):
        entry = manifest[rel]
        if (
            not isinstance(entry, dict)
            or not all(isinstance(entry.get(k), int) for k in ("target", "ceiling"))
            or entry["target"] < 0
            or entry["ceiling"] < 0
        ):
            errors.append(f"{rel}: entry needs non-negative integer target/ceiling")
            continue
        target, ceiling = entry["target"], entry["ceiling"]
        if target > ceiling:
            errors.append(f"{rel}: target {target} exceeds ceiling {ceiling}")
            continue
        words = count_words((ROOT / rel).read_text(encoding="utf-8"))
        rows.append((rel, words, target, ceiling))
        if words > ceiling:
            errors.append(f"{rel}: {words} words exceeds ceiling {ceiling}")

    width = max((len(r[0]) for r in rows), default=0)
    print(f"{'file':<{width}}  {'words':>6}  {'target':>6}  {'ceiling':>7}  status")
    for rel, words, target, ceiling in rows:
        status = "ok" if words <= ceiling else "OVER"
        print(f"{rel:<{width}}  {words:>6}  {target:>6}  {ceiling:>7}  {status}")

    if errors:
        print()
        for line in errors:
            print(f"error: {line}", file=sys.stderr)
        return 1
    print(f"\n{len(rows)} files within budget ({sum(r[1] for r in rows)} words total)")
    return 0


if __name__ == "__main__":
    raise SystemExit(check())
