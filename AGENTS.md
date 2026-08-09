# AGENTS.md

Guidance for AI coding agents (Claude Code, Codex, ZCode, Cursor) working in this repository.
This file is the single source of truth; `CLAUDE.md` is a byte-for-byte copy kept in sync by a precommit hook.

## Project Description

Deskwarden is a Bitwarden quick-fill menu that appears near the cursor on Windows. It is a Tauri 2 desktop application with a Rust backend and a React 19 frontend, wrapping the Bitwarden CLI (`bw.exe`). First version is Windows-only.

- **`src-tauri/`** — Rust backend (Tauri 2), organized by domain: `vault/` (bw.exe wrapper + cipher models + cache), `secrets/` (DPAPI-wrapped secrets + zeroize), `autofill/` (Win32 `SendInput` injection), `overlay/`, `hotkey/`, `tray/`, `config/`, `telemetry/`, `commands/`. Every Bitwarden operation spawns a short-lived `bw.exe` process; decrypted vault data lives only inside that process.
- **`src/`** — React 19 frontend (Vite 8, Tailwind CSS 4, @base-ui/react). Split into `app/` (main window: login/unlock/settings) and `overlay/` (cursor-anchored quick-fill menu), sharing `components/ui/`, `lib/`, and `locales/`.
- **`specs/deskwarden/`** — Authoritative design specifications (18 files). Start with `00-introduction.md` and `16-decision-log.md`.
- **`docs/archive/`** — Archived DropVoice-era documentation (reference only).

## Commands

All commands run from the repo root unless noted. The project uses **pnpm** (>=11) and **Cargo**.

### Development

```bash
pnpm dev               # Vite dev server only (frontend, port 5173)
pnpm tauri dev         # Full Tauri app (frontend + Rust backend)
```

### Quality gate (run before every commit)

```bash
pnpm quality           # typecheck + lint + format:check + test
pnpm test:rust         # cargo test (src-tauri crate)
pnpm test:all          # pnpm test + pnpm test:rust
```

### Build

```bash
pnpm tauri build       # Production desktop installer (NSIS)
```

### Lint / Format (individual)

```bash
pnpm lint              # oxlint (frontend)
pnpm lint:fix          # oxlint --fix
pnpm format            # prettier --write
pnpm format:check      # prettier --check
cargo fmt --manifest-path src-tauri/Cargo.toml   # Rust format
cargo clippy --manifest-path src-tauri/Cargo.toml -- -D warnings   # Rust lint
```

### Pre-commit hooks (setup once per clone)

```bash
prek install            # Install git hooks (pre-commit + commit-msg)
prek run --all-files    # Run all hooks manually
```

### Versioning & release

```bash
pnpm version:patch      # Bump patch + sync version to Cargo.toml + tauri.conf.json
pnpm version:minor
pnpm version:major
```

## Project Structure

```
src-tauri/src/
  main.rs                 Entry stub (windows_subsystem)
  lib.rs                  Tauri Builder setup, plugins, invoke_handler, tray, startup sequence
  error.rs                Unified AppError + AppResult (thiserror, manual serde)
  hardening.rs            secmem-proc process hardening (hardening feature gate)
  i18n.rs                 Backend i18n (tray menu translations)
  vault/                  Cipher domain (spec 03, 07)
    cli.rs                bw.exe thin wrapper (status/login/unlock/lock/logout/sync/list/get)
    session.rs            Session key lifecycle (DPAPI-wrapped, BW_SESSION env injection)
    models.rs             CipherResponse / LoginResponse / CipherSummary (passwords stripped)
    cache.rs              Vault summary cache + warmup-after-unlock
  secrets/                Secret protection layer (spec 04)
    secret.rs             SecretString / SecretBytes (DPAPI CryptProtectMemory-wrapped)
    zero.rs               zeroize helpers
  autofill/               Fill injection (spec 06)
    mod.rs                inject_action top-level interface
    sequence.rs           AutofillAction enum (Username / Password / UsernameThenPassword)
    injector.rs           Win32 SendInput (UTF-16 + batched, mirrors official autotype)
  overlay/                Overlay window management (spec 05)
    mod.rs                summon / hide / toggle
    position.rs           Pure fn compute_popup_position (unit-testable)
  hotkey/mod.rs           Global shortcut register/reregister
  tray/mod.rs             System tray icon + i18n menu
  config/                 Config management (spec 09)
    mod.rs                DeskwardenConfig + load/save/default + validate
    migration.rs          Version migration
  telemetry/              Observability/logging (spec 11)
    logging.rs            Dual-layer (stdout + JSON file, daily rotation)
    redact.rs             Sensitive-field redacting FormatFields
    metrics.rs            AtomicU64 business counters
    cleanup.rs            Expired-log cleanup
  commands/               Tauri command layer (thin wrappers)
    vault.rs              vault_* commands
    overlay.rs            overlay_* commands
    autofill.rs           autofill_* commands
    settings.rs           settings_* / config_reload
    updater.rs            updater_check / updater_install / updater_relaunch
src/
  main.tsx                Entry: routes OverlayApp / App by window.location.hash
  app/                    Main window UI (login / unlock / settings)
  overlay/                Overlay UI (search, list, status, filling progress)
  components/ui/          base-ui primitives (button/input/dialog/tooltip/switch/select/progress/alert)
  lib/                    state, i18n, settings, errors, utils
  locales/{en,zh}/        i18n resources (common/vault/errors/settings namespaces)
  styles/                 theme.css (Tailwind v4 @theme) + index.css
specs/deskwarden/         Authoritative specifications (read first)
docs/archive/             Archived DropVoice documentation (reference only)
```

### Tech stack (exact versions — see specs/deskwarden/02-tech-stack.md)

- **React** 19, **TypeScript** ^6, **Vite** ^8, **@base-ui/react** ^1.7, **Tailwind CSS** ^4
- **Tauri** 2.11 (CLI ^2, plugins: global-shortcut / store / autostart / updater ^2)
- **Rust** edition 2021
- **tokio** 1 (process), **thiserror** 2, **anyhow** 1, **serde** 1, **tracing** 0.1 + tracing-subscriber + tracing-appender
- **toml** 0.8, **dirs** 6, **keyring** 4 (Credential Manager via default `v1` feature), **zeroize** 1, **chrono** 0.4
- **windows** 0.62 (DPAPI + SendInput + windowing), **secmem-proc** 0.3 (optional `hardening` feature), **mockall** 0.15
- **jotai** 2, **@tanstack/react-query** 5, **react-hook-form** 7 + zod 4, **i18next** + react-i18next, **sonner**, **motion**, **lucide-react**
- **oxlint** ^1.77, **prettier** 3.6, **vitest** 4, **prek**, **commitlint** 19
- **Node** >=22, **pnpm** >=11 (packageManager pnpm@11.0.0)

> Note: `framer-motion ^13` in spec 02 does not exist on npm (only an alpha; the library was renamed to `motion`). Deskwarden uses the `motion` package instead. `keyring`'s `windows-native` feature flag named in spec 02 does not exist; the default `v1` feature already enables the Windows backend. See `docs/` deviation notes.

## Code Style

### Rust - error handling with AppError / AppResult (NOT anyhow for Tauri commands)

All Tauri commands return `AppResult<T>` (the unified `AppError` enum from `error.rs`). `anyhow` is only used at the top-level `run()` boundary.

```rust
use crate::error::AppResult;

fn some_operation() -> AppResult<MyData> {
    // Use ? for error propagation; map underlying errors into AppError at module boundaries.
    let value = some_fallible_call()?;
    Ok(value)
}
```

### TypeScript - functional components with hooks

```tsx
import { useState, useEffect } from 'react';
import { useTranslation } from 'react-i18next';

export function MyComponent({ onAction }: Props) {
  const { t } = useTranslation();
  const [state, setState] = useState<string>('');

  useEffect(() => {
    // side effects
  }, []);

  return <div>{t('key')}</div>;
}
```

### Naming conventions

- Rust: `snake_case` for functions/variables, `PascalCase` for types.
- TypeScript: `camelCase` for variables/functions, `PascalCase` for components/types.
- Tauri commands: `snake_case` function names, exposed via `invoke("command_name")`.

## Git Workflow

- **Conventional Commits** enforced by commitlint (types: feat, fix, docs, style, refactor, perf, test, chore, revert).
- Example: `feat(overlay): add adaptive popup positioning`
- Versioning: `pnpm version:patch|minor|major` bumps root + syncs to Cargo.toml + tauri.conf.json.

## Boundaries (do NOT directly edit)

1. **`Cargo.lock`** — auto-generated by Cargo. Do not hand-edit.
2. **`pnpm-lock.yaml`** — auto-generated by pnpm. Do not hand-edit.
3. **`AGENTS.md` vs `CLAUDE.md`** — `AGENTS.md` is the source; `CLAUDE.md` must be an identical copy. Edit `AGENTS.md`, then `cp AGENTS.md CLAUDE.md`. The precommit hook rejects commits where they differ.
