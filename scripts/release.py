#!/usr/bin/env python3
"""Release helper: bump version, gate, commit, and tag.

Replaces `pnpm version:patch|minor|major` (whose default commit message
would fail the commitlint hook) with an explicit, fail-safe flow:

  1. Verify the git tree is clean.
  2. Run the full prek gate (`prek run --all-files` + the pre-push stage),
     i.e. exactly what CI runs. Never bypasses hooks.
  3. Bump package.json (level or explicit version), sync Cargo.toml +
     tauri.conf.json via sync_version.
  4. Commit `chore(release): vX.Y.Z` (Conventional Commits, hooks pass).
  5. Create annotated tag `vX.Y.Z` (v + strict semver; prereleases MUST
     use a hyphenated suffix, e.g. v1.0.0-rc.1).

Pushing the tag triggers the Release workflow, which creates a DRAFT
GitHub Release for manual confirmation. Release notes are extracted from
CHANGELOG.md (hand-written, user-facing) by CI — never generated from commit
messages. The changelog entry must exist (under [Unreleased], already reviewed)
before tagging; release.py enforces this.

Usage:
    python scripts/release.py patch
    python scripts/release.py minor --pre rc.1
    python scripts/release.py --version 2.0.0
"""

from __future__ import annotations

import argparse
import json
import re
import subprocess
import sys
from datetime import date
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(REPO_ROOT / "scripts"))
import sync_version  # noqa: E402

SEMVER_RE = re.compile(
    r"^(?P<major>\d+)\.(?P<minor>\d+)\.(?P<patch>\d+)"
    r"(?:-(?P<pre>[0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$"
)
LEVELS = ("patch", "minor", "major")


def run(cmd: list[str], *, gate: str = "", quiet: bool = False) -> subprocess.CompletedProcess[str]:
    print(f"$ {' '.join(cmd)}", flush=True)
    result = subprocess.run(cmd, cwd=REPO_ROOT, stdout=subprocess.DEVNULL if quiet else None)
    if result.returncode != 0:
        print(f"ERROR: {gate or cmd[0]} failed with exit {result.returncode}", file=sys.stderr)
        sys.exit(1)
    return result


def parse_version(version: str) -> tuple:
    """Parse semver into a comparable key: (major, minor, patch, is_release, pre_ids).

    Numeric prerelease identifiers compare numerically and rank below
    alphanumeric ones, per semver.org §11.
    """
    match = SEMVER_RE.match(version)
    if not match:
        print(f"ERROR: {version!r} is not valid semver (expected X.Y.Z with optional hyphenated prerelease)", file=sys.stderr)
        sys.exit(1)
    core = (int(match["major"]), int(match["minor"]), int(match["patch"]))
    if not match["pre"]:
        return (*core, 1, ())
    ids = tuple(
        (0, int(part), "") if part.isdigit() else (1, 0, part)
        for part in match["pre"].split(".")
    )
    return (*core, 0, ids)


def bump(current: str, level: str, pre: str | None) -> str:
    match = SEMVER_RE.match(current)
    if not match:
        print(f"ERROR: current package.json version {current!r} is not semver", file=sys.stderr)
        sys.exit(1)
    major, minor, patch = int(match["major"]), int(match["minor"]), int(match["patch"])
    if level == "major":
        major, minor, patch = major + 1, 0, 0
    elif level == "minor":
        minor, patch = minor + 1, 0
    else:
        patch += 1
    version = f"{major}.{minor}.{patch}"
    if pre:
        version = f"{version}-{pre}"
    return version


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("level", nargs="?", choices=LEVELS, help="bump level (ignored with --version)")
    parser.add_argument("--version", help="explicit target version, e.g. 1.2.3 or 1.2.0-rc.1")
    parser.add_argument("--pre", help="prerelease suffix for a level bump, e.g. rc.1")
    args = parser.parse_args()

    if not args.version and not args.level:
        parser.error("provide a level (patch|minor|major) or --version")
    if args.version and args.pre:
        parser.error("--pre cannot be combined with --version (put the suffix in --version)")

    # 1. Clean tree.
    status = subprocess.run(["git", "status", "--porcelain"], cwd=REPO_ROOT, capture_output=True, text=True)
    if status.stdout.strip():
        print("ERROR: working tree is not clean; commit or stash first:", file=sys.stderr)
        print(status.stdout, file=sys.stderr)
        return 1

    # 1b. Never tag a commit that is behind origin/main: the Release workflow
    # reads .github/workflows/release.yml FROM the tagged commit, so a stale
    # tag ships a stale workflow (e.g. the pnpm action-setup version clash
    # that failed v0.2.0-alpha.2). Merge origin/main first.
    subprocess.run(["git", "fetch", "origin", "main"], cwd=REPO_ROOT, capture_output=True, text=True)
    ahead = subprocess.run(
        ["git", "merge-base", "--is-ancestor", "origin/main", "HEAD"],
        cwd=REPO_ROOT,
        capture_output=True,
        text=True,
    )
    if ahead.returncode != 0:
        print(
            "ERROR: HEAD is behind origin/main; merge origin/main before tagging "
            "(the Release workflow runs the workflow file from the tagged commit).",
            file=sys.stderr,
        )
        return 1

    # 2. Full prek gate — the same commands CI runs.
    run(["prek", "run", "--all-files"], gate="prek full gate")
    run(["prek", "run", "--all-files", "--stage", "pre-push"], gate="prek test gate")

    # 3. Compute and validate the target version.
    current = sync_version.read_package_version()
    new = args.version or bump(current, args.level, args.pre)
    if parse_version(new) <= parse_version(current):
        print(f"ERROR: {new} is not greater than the current version {current}", file=sys.stderr)
        return 1
    tag = f"v{new}"
    tags = subprocess.run(["git", "tag", "-l"], cwd=REPO_ROOT, capture_output=True, text=True).stdout.split()
    if tag in tags:
        print(f"ERROR: tag {tag} already exists", file=sys.stderr)
        return 1

    # 3b. Changelog gate: the hand-written, reviewed entry for this version
    # must exist before any tag is created. CI extracts release notes from
    # CHANGELOG.md; commit messages are raw material only, never the notes.
    changelog = REPO_ROOT / "CHANGELOG.md"
    if not changelog.is_file():
        print("ERROR: CHANGELOG.md is missing; create it and hand-write the release entry first", file=sys.stderr)
        return 1
    text = changelog.read_text(encoding="utf-8")
    released = re.search(rf"^## \[?{re.escape(new)}\]?", text, re.M) or re.search(rf"^## \[?{re.escape(tag)}\]?", text, re.M)
    unreleased = re.search(r"^## \[Unreleased\][^\n]*\n(.*?)(?=^## \[|\Z)", text, re.M | re.S)
    if not (released or (unreleased and unreleased.group(1).strip())):
        print(
            f"ERROR: CHANGELOG.md has no entry for {tag}. Hand-write the user-facing "
            "entry under [Unreleased], commit it, and get review approval before releasing.",
            file=sys.stderr,
        )
        return 1

    # 4. Bump + three-way sync.
    package_json = REPO_ROOT / "package.json"
    data = json.loads(package_json.read_text(encoding="utf-8"))
    data["version"] = new
    package_json.write_text(json.dumps(data, indent=2, ensure_ascii=False) + "\n", encoding="utf-8", newline="")
    sync_version.write_sync(new)
    # Cargo records the workspace package version in Cargo.lock; refresh it so
    # the lockfile stays consistent with Cargo.toml before the commit hooks run
    # (cargo clippy would otherwise rewrite it mid-commit and fail the hook).
    run(
        ["cargo", "metadata", "--manifest-path", "src-tauri/Cargo.toml", "--format-version", "1", "--offline"],
        gate="cargo metadata (sync Cargo.lock)",
        quiet=True,
    )

    # 5. Commit (hooks run and must pass) + annotated tag.
    run(["git", "add", "package.json", "src-tauri/Cargo.toml", "src-tauri/Cargo.lock", "src-tauri/tauri.conf.json"])
    run(["git", "commit", "-m", f"chore(release): {tag}"])

    # 5. Publish the changelog entry: rename [Unreleased] to the version
    # heading (Keep a Changelog practice — release day is a rename, not
    # archaeology) and commit BEFORE tagging, so the tagged commit carries
    # the notes CI extracts. No-op when [Unreleased] is absent.
    renamed = re.sub(r"^## \[Unreleased\][^\n]*$", f"## [{new}] - {date.today().isoformat()}", text, count=1, flags=re.M)
    if renamed != text:
        changelog.write_text(renamed, encoding="utf-8", newline="")
        run(["git", "add", "CHANGELOG.md"])
        run(["git", "commit", "-m", f"docs(changelog): record {tag}"])

    run(["git", "tag", "-a", tag, "-m", f"Release {tag}"])

    print(
        f"\nReleased {tag}. Next:\n"
        f"  git push origin main --follow-tags\n"
        f"The Release workflow builds a DRAFT GitHub Release whose notes are extracted "
        f"from CHANGELOG.md; confirm artifacts and publish after review."
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
