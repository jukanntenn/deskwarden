# Deskwarden

**[English](./README.md)** | **[简体中文](./README_zh.md)**

A Bitwarden quick-fill menu that appears near the cursor on Windows. Deskwarden is a **graphical wrapper around the Bitwarden CLI (`bw`)** — it spawns the system-installed `bw.exe` for every vault operation and presents a fast, cursor-anchored overlay for searching and injecting credentials.

> First version is **Windows-only**. Cross-platform (macOS/Linux) may come later; mobile is out of scope.

## Features

- **Cursor-anchored overlay**: press a global hotkey, get a compact search menu next to the cursor.
- **Bitwarden CLI backend**: every vault read goes through `bw.exe` (stateless, short-lived process). Decrypted vault data never crosses a localhost socket.
- **Win32 `SendInput` injection**: UTF-16, batched, with `Tab` sequences for `username ⭾ password`. Mirrors the official Bitwarden Desktop autotype engine.
- **Security-aligned with the official client**: DPAPI `CryptProtectMemory` wraps the in-memory session key, master password is `zeroize`d after use, secrets never reach the WebView.
- **Configurable global hotkey and language** (en + zh).

## Prerequisites

- Windows 10/11
- **Bitwarden CLI installed** (`bw --version` works) — via `winget install Bitwarden.CLI`, `choco install bitwarden-cli`, or the npm global package.
- Node.js 22+, pnpm 11+
- Rust toolchain (for Tauri)

## Quick Start

```bash
pnpm install          # install frontend dependencies
pnpm tauri dev        # run the full app (frontend + Rust backend)
```

First run: the main window opens to the **login** view. After you log in and unlock in the app, the overlay becomes available via the configured hotkey (default `Ctrl+Alt+\`).

## Commands

All commands run from the repo root.

```bash
pnpm dev               # Vite dev server only (frontend, port 5173)
pnpm tauri dev         # Full Tauri app (frontend + Rust backend)
pnpm tauri build       # Production desktop installer (NSIS)

pnpm quality           # full quality gate (prek run --all-files)
pnpm test              # vitest (frontend)
pnpm test:rust         # cargo test (src-tauri crate)
pnpm typecheck         # tsc --noEmit

python scripts/check_doc_budget.py         # design-doc word budgets
python scripts/release.py patch            # bump + sync version + commit + tag
```

### Pre-commit hooks (setup once per clone)

```bash
prek install            # Install git hooks (pre-commit + pre-push + commit-msg)
prek run --all-files    # Run all hooks manually
```

Formatting, linting and checks (prettier, oxlint, tsc, rustfmt, cargo clippy, tests) are defined in `prek.toml` and its workspace configs; CI runs the same prek commands. See [`specs/deskwarden/development.md`](./specs/deskwarden/development.md).

## Project Structure

```
src-tauri/src/          Rust backend (Tauri 2), organized by domain
  vault/                bw.exe wrapper, cipher models, summary cache
  secrets/              DPAPI-wrapped SecretString / SecretBytes, zeroize
  autofill/             Win32 SendInput injection, AutofillAction
  overlay/              Overlay window summon/hide/positioning
  hotkey/               Global shortcut registration
  tray/                 System tray
  config/               TOML + store layered settings
  telemetry/            tracing dual-layer logging, redaction, metrics
  commands/             Tauri command layer (vault/overlay/autofill/settings/updater)
src/                    React 19 frontend (Vite, Tailwind v4, base-ui)
  app/                  Main window (login / unlock / settings)
  overlay/              Overlay window (search, list, filling progress)
  components/ui/        base-ui primitives
  lib/                  state, i18n, errors, utils
  locales/              en / zh translation namespaces
specs/deskwarden/       Design documentation (architecture, subsystems, decisions)
```

## How it works

1. Press the global hotkey. Rust resolves the anchor point (focused input caret via UI Automation, then the thread caret, then the mouse cursor), locates the monitor under it, computes the overlay geometry, and shows the compact overlay window.
2. Search the vault summary list (decrypted names/usernames only — no passwords in the WebView). The list is pre-warmed after unlock, so it appears in milliseconds.
3. Pick an item. Rust spawns `bw get` (a short-lived process), types the username/password (or username, Tab, password) with `SendInput`, and restores focus to the previous window first. The plaintext password is `zeroize`d immediately after.

The ~4s cost of each `bw` spawn is accepted as the price of the CLI-wrapper architecture; the overlay shows a "filling…" progress indicator during that window.

## Security Notes

- The Bitwarden **session key** lives only in Deskwarden's process memory, wrapped with DPAPI `CryptProtectMemory` (`SAME_PROCESS`). It is never written to disk or to the Windows Credential Manager. Restarting the app requires re-entering the master password.
- The **master password** is used once to spawn `bw login`/`bw unlock` through the `BW_PASSWORD` environment variable (`--passwordenv`), then `zeroize`d.
- `bw` is invoked with `BW_SESSION` via environment variable (never `--session` on the command line) and `CREATE_NO_WINDOW` to suppress console popups.
- The WebView never receives passwords, TOTP, the session key, or the master password.

## Specifications

The design documentation lives in [`specs/deskwarden/`](./specs/deskwarden/). Start with [architecture.md](./specs/deskwarden/architecture.md), then the [subsystems](./specs/deskwarden/subsystems/README.md) and [decisions](./specs/deskwarden/decisions/README.md).

## License

MIT License — see LICENSE file for details.
