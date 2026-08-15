# ZCode hooks — thin adapters over prek

`hooks/post_tool_use.py` (PostToolUse, Edit|Write) runs
`prek run --group fmt --files <edited>`: prek routes the file to the right
project formatter (prettier, oxlint --fix, cargo fmt, builtin fixers) with
the correct cwd. It never blocks; errors go to stderr.

`hooks/stop.py` (Stop) runs `prek run --group lint --all-files` (oxlint,
tsc, clippy, site tsc). On non-zero exit it emits `{"decision":"block"}`
once per turn, guarded by `stop_hook_active`.

No formatter or lint logic lives in this directory — prek
(prek.toml + site/prek.toml + src-tauri/prek.toml) is the single source of
truth, shared with git hooks and CI, so these adapters cannot drift.

Requirements: `prek` and `python` on PATH.
