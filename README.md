# Deskwarden

**[English](./README.md)** | **[简体中文](./README_zh.md)**

A Bitwarden quick-fill menu that appears near the cursor on Windows. Deskwarden is a **graphical wrapper around the Bitwarden CLI (`bw`)** — it spawns the system-installed `bw.exe` for every vault operation and presents a fast, cursor-anchored overlay for searching and injecting credentials.

> First version is **Windows-only**. Cross-platform (macOS/Linux) may come later; mobile is out of scope.

## Features

- **Cursor-anchored overlay**: press a global hotkey, get a compact search menu next to the cursor.
- **Bitwarden CLI backend**: every vault read goes through `bw.exe` (stateless, short-lived process). Decrypted vault data never crosses a localhost socket.
- **Win32 `SendInput` injection**: UTF-16, batched, with `Tab` sequences for `username ⭾ password`. Mirrors the official Bitwarden Desktop autotype engine.
- **Security-aligned with the official client**: DPAPI `CryptProtectMemory` wraps the in-memory session key, master password is `zeroize`d after use, secrets never reach the WebView.
- **Configurable hotkey, theme, language** (en + zh), autofill action.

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

First run: the main window opens to the **login** view. After you `bw login` and unlock, the overlay becomes available via the configured hotkey (default `Ctrl+Alt+\`).

## Commands

All commands run from the repo root.

```bash
pnpm dev               # Vite dev server only (frontend, port 5173)
pnpm tauri dev         # Full Tauri app (frontend + Rust backend)

pnpm quality           # typecheck + lint + format:check + test (frontend + Rust)
pnpm test              # vitest (frontend)
pnpm test:rust         # cargo test (src-tauri crate)
pnpm test:all          # pnpm test && pnpm test:rust

pnpm tauri build       # Production desktop installer (NSIS)

pnpm lint              # oxlint (frontend)
pnpm format            # prettier --write
cargo fmt --manifest-path src-tauri/Cargo.toml
cargo clippy --manifest-path src-tauri/Cargo.toml -- -D warnings

pnpm version:patch     # Bump patch + sync version to Cargo.toml + tauri.conf.json
```

### Pre-commit hooks (setup once per clone)

```bash
prek install            # Install git hooks (pre-commit + commit-msg)
prek run --all-files    # Run all hooks manually
```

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
specs/deskwarden/       Authoritative design specifications (read these first)
docs/archive/           Archived DropVoice-era documentation (reference only)
```

## How it works

1. Press the global hotkey. Rust reads the cursor position, locates the target monitor, computes the overlay geometry, and shows the compact overlay window.
2. Search the vault summary list (decrypted names/usernames only — no passwords in the WebView). The list is pre-warmed after unlock, so it appears in milliseconds.
3. Pick an item. Rust spawns `bw get password` (a short-lived process), UTF-16-encodes the result, restores focus to the previous window, and injects `SendInput` keystrokes. The plaintext password is `zeroize`d immediately after.

The ~4s cost of each `bw` spawn is accepted as the price of the CLI-wrapper architecture; the overlay shows a "filling…" progress indicator during that window.

## Security Notes

- The Bitwarden **session key** lives only in Deskwarden's process memory, wrapped with DPAPI `CryptProtectMemory` (`SAME_PROCESS`). It is never written to disk or to the Windows Credential Manager. Restarting the app requires re-entering the master password.
- The **master password** is consumed once to spawn `bw unlock`, then `zeroize`d.
- `bw` is invoked with `BW_SESSION` via environment variable (never `--session` on the command line) and `CREATE_NO_WINDOW` to suppress console popups.
- The WebView never receives passwords, TOTP, the session key, or the master password.

## Specifications

The full design rationale, evidence, and rejected alternatives live in [`specs/deskwarden/`](./specs/deskwarden/). Start with [00-introduction.md](./specs/deskwarden/00-introduction.md) and [16-decision-log.md](./specs/deskwarden/16-decision-log.md).

## License

MIT License — see LICENSE file for details.
