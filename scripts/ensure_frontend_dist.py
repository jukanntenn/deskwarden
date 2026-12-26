#!/usr/bin/env python3
r"""Create the `frontendDist` placeholder Tauri's compile-time context needs.

`tauri::generate_context!()` panics at compile time when the configured
`frontendDist` directory (`../dist`) does not exist:

    help: message: The `frontendDist` configuration is set to `"../dist"`
    but this path doesn't exist

The Rust CI job never builds the frontend, so a fresh checkout could not
even be compiled by `cargo clippy` / `cargo test`. The same happened
locally on a fresh clone.

This script creates `dist/index.html` **only when it is missing**, so a
real frontend build is never overwritten. The directory is git-ignored, so
the placeholder cannot reach the commit history.

Usage:
    python scripts/ensure_frontend_dist.py
"""

from __future__ import annotations

import sys
from pathlib import Path


def repo_root() -> Path:
    """The repository root, derived from this script's location."""
    return Path(__file__).resolve().parent.parent


def main() -> int:
    dist = repo_root() / "dist"
    placeholder = dist / "index.html"
    if placeholder.exists():
        print(f"frontendDist placeholder: {placeholder} already exists - left untouched")
        return 0

    dist.mkdir(parents=True, exist_ok=True)
    placeholder.write_text(
        "<!doctype html>\n<title>Deskwarden frontend placeholder</title>\n",
        encoding="utf-8",
    )
    print(f"frontendDist placeholder created: {placeholder}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
