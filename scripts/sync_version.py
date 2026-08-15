#!/usr/bin/env python3
"""Synchronize the root package.json version to src-tauri/Cargo.toml and
src-tauri/tauri.conf.json (spec 12 §3.5 three-way sync).

Default mode writes both files. `--check` only verifies and exits non-zero
on drift (used by the prek `version-sync` hook).

Usage:
    python scripts/sync_version.py           # sync (write)
    python scripts/sync_version.py --check   # verify only
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent
PACKAGE_JSON = REPO_ROOT / "package.json"
CARGO_TOML = REPO_ROOT / "src-tauri" / "Cargo.toml"
TAURI_CONF = REPO_ROOT / "src-tauri" / "tauri.conf.json"

# First `version = "..."` at line start is the [package] version.
CARGO_VERSION_RE = re.compile(r'^version = "(?P<version>[^"]*)"$', re.MULTILINE)


def read_package_version() -> str:
    version = json.loads(PACKAGE_JSON.read_text(encoding="utf-8")).get("version")
    if not version:
        print("ERROR: no version field in package.json", file=sys.stderr)
        sys.exit(1)
    return version


def cargo_version() -> str | None:
    match = CARGO_VERSION_RE.search(CARGO_TOML.read_text(encoding="utf-8"))
    return match.group("version") if match else None


def tauri_version() -> str | None:
    return json.loads(TAURI_CONF.read_text(encoding="utf-8")).get("version")


def write_sync(version: str) -> None:
    # Cargo.toml: replace the package version in place.
    cargo = CARGO_TOML.read_text(encoding="utf-8")
    if not CARGO_VERSION_RE.search(cargo):
        print("ERROR: no version field found in src-tauri/Cargo.toml", file=sys.stderr)
        sys.exit(1)
    CARGO_TOML.write_text(
        CARGO_VERSION_RE.sub(f'version = "{version}"', cargo, count=1),
        encoding="utf-8",
        newline="",
    )

    # tauri.conf.json: rewrite with 2-space indent + trailing newline
    # (prettier-compatible formatting).
    conf = json.loads(TAURI_CONF.read_text(encoding="utf-8"))
    conf["version"] = version
    TAURI_CONF.write_text(
        json.dumps(conf, indent=2, ensure_ascii=False) + "\n",
        encoding="utf-8",
        newline="",
    )


def check(version: str) -> int:
    drift = [
        (str(CARGO_TOML), cargo_version()),
        (str(TAURI_CONF), tauri_version()),
    ]
    stale = [(path, found) for path, found in drift if found != version]
    if stale:
        for path, found in stale:
            print(f"ERROR: {path} version is {found!r}, expected {version!r}", file=sys.stderr)
        print(
            "Fix: run `python scripts/sync_version.py` to sync, "
            "or use `python scripts/release.py` for releases.",
            file=sys.stderr,
        )
        return 1
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true", help="verify only; never write")
    args = parser.parse_args()

    version = read_package_version()

    if args.check:
        return check(version)

    write_sync(version)
    print(f"Synced version {version} to Cargo.toml + tauri.conf.json")
    return 0


if __name__ == "__main__":
    sys.exit(main())
