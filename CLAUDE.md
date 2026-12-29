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

All commands run from the repo root unless noted. The project uses **pnpm** (>=11), **Cargo**, and **prek** (>=0.4; install with `pipx install prek`).

### Development

```bash
pnpm dev               # Vite dev server only (frontend, port 5173)
pnpm tauri dev         # Full Tauri app (frontend + Rust backend)
```

### Quality gate — prek is the single source of truth

Everything CI runs is declared in the prek workspace configs (`prek.toml` + `site/prek.toml` + `src-tauri/prek.toml`); CI and the git hooks just invoke prek, so local green means CI green. Hooks are split into three groups:

- **fmt** — mutating fixers, auto-fix everything fixable: builtin whitespace/EOF/line-ending fixers, prettier, `oxlint --fix`, `cargo fmt`
- **lint** — read-only fast gates: oxlint, `tsc --noEmit`, `cargo clippy -D warnings`, site typecheck
- **check** — verification: read-only builtins, actionlint, lockfile freshness (`pnpm install --frozen-lockfile`, `cargo metadata --locked`), version three-way sync, AGENTS/CLAUDE sync. Slow checks (vitest, cargo test, site build) run on the **pre-push** stage.

```bash
prek install                            # once per clone (pre-commit + pre-push + commit-msg hooks)
prek run --all-files                    # full gate, exactly what CI runs (fmt + lint + checks)
prek run --all-files --stage pre-push   # tests & builds (also runs automatically on git push)
prek run --group fmt --files <path>     # auto-fix a single file (what the AI hooks run)
prek validate-config                    # validate all three prek configs
pnpm quality                            # alias for `prek run --all-files`
```

Generated files (`pnpm-lock.yaml`, `src-tauri/Cargo.lock`, `src-tauri/tauri.conf.json`, `src-tauri/gen/`) are exempt from the fmt fixers; their freshness is enforced by dedicated check hooks instead.

### AI tool hooks

`.claude/`, `.zcode/`, `.codex/`, `.opencode/` hold thin adapters with zero formatter/lint logic: PostToolUse runs `prek run --group fmt --files <edited>`, Stop runs `prek run --group lint --all-files`. (OpenCode has no Stop channel; it relies on the pre-commit gate and CI.)

### Build

```bash
pnpm tauri build       # Production desktop installer (NSIS)
```

### End-to-end (real server, real mail)

`e2e/` holds a docker compose stack (Vaultwarden behind Caddy HTTPS with a persistent private CA, Mailpit for the e-mail two-step codes, an API seeder for accounts/items/2FA, a chrony clock-keeper). `scripts/e2e.ps1` drives it; every action is idempotent.

```bash
./scripts/e2e.ps1 up        # compose up --build + wait ready + export CA to .local/e2e/ca/root.crt
./scripts/e2e.ps1 trust-ca  # once: install the CA into CurrentUser\Root
./scripts/e2e.ps1 test      # cargo e2e_vault / e2e_two_factor / e2e_email_two_factor (--ignored), env from e2e/seed/accounts.json
./scripts/e2e.ps1 build     # pnpm tauri build
./scripts/e2e.ps1 install   # silent per-user NSIS install
./scripts/e2e.ps1 launch    # installed app, pointed at the stack via DESKWARDEN_BW_PATH=<wrapper> + DESKWARDEN_CA_CERT
./scripts/e2e.ps1 doctor    # Docker backend (Hyper-V vs WSL2), ports, bw/node, drift, CA trust
./scripts/e2e.ps1 hyperv    # switch Docker Desktop to Hyper-V (needs the Containers Windows feature + reboot)
```

Live e2e tests are opt-in (`#[ignore]`); `scripts/e2e.ps1 test` sets `DESKWARDEN_E2E=1`, the server/CA env and the seeded credentials. Never point them at a real vault. See `e2e/README.md`.

### Release

Full procedure: `RELEASE.md` (spec) and `skills/releasing/SKILL.md` (agent runbook).

```bash
# 0. Local validation BEFORE any push (actionlint + act; RELEASE.md §8)
./scripts/local-ci.ps1
# 1. Full quality gate (identical to CI)
prek run --all-files && prek run --all-files --stage pre-push
# 2. Bump + sync + commit + tag
python scripts/release.py patch         # or minor | major | --version 2.0.0-rc.1
# 3. Push (triggers the Release workflow)
git push origin main --follow-tags
```

`release.py` runs the full prek gate itself, bumps `package.json`, syncs Cargo.toml + tauri.conf.json, commits `chore(release): vX.Y.Z`, and creates the annotated tag `vX.Y.Z` (v + strict semver; prereleases use a hyphenated suffix, e.g. `v1.2.3-rc.1`). The Release workflow gates the tag against the three-way version sync (metadata job) and builds a **draft** GitHub Release for manual confirmation. Do NOT use `pnpm version` (its commit message fails commitlint) and never commit with `--no-verify`.

### Scripts

`scripts/` are Python by default (cross-platform): `sync-agents.py` (AGENTS/CLAUDE sync check), `sync_version.py` (three-way version sync; `--check` is used by prek), `ensure_frontend_dist.py` (creates the `dist/` placeholder `tauri::generate_context!()` needs; called by the `frontend-dist-placeholder` prek hook), `release.py` (the release flow above). Windows-only orchestration is PowerShell: `local-ci.ps1` (local Actions validation), `e2e.ps1` (the end-to-end stack).

## Project Structure

```
src-tauri/src/
  main.rs                 Entry stub (windows_subsystem)
  lib.rs                  Tauri Builder setup, plugins, invoke_handler, tray, startup sequence
  error.rs                Unified AppError + AppResult (thiserror, manual serde)
  hardening.rs            secmem-proc process hardening (hardening feature gate)
  i18n.rs                 Backend i18n (tray menu translations)
  vault/                  Cipher domain (spec 03, 07)
    cli.rs                bw.exe thin wrapper (status/login/unlock/lock/logout/sync/list/get, failure classification, CA injection)
    diagnose.rs           Environment report: which bw, which server, reachable / trusted / clock skew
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
  app/                    Main window UI (login / unlock / settings, environment check + CLI install guide)
  overlay/                Overlay UI (search, list, status, filling progress)
  components/ui/          base-ui primitives (button/input/dialog/tooltip/switch/select/progress/alert)
  lib/                    state, i18n, settings, errors, utils
  locales/{en,zh}/        i18n resources (common/vault/errors/settings namespaces)
  styles/                 theme.css (Tailwind v4 @theme) + index.css
e2e/                     docker compose stack for real end-to-end runs (Vaultwarden, Mailpit, Caddy, seeder, timesync)
specs/deskwarden/         Authoritative specifications (read first)
docs/archive/             Archived DropVoice documentation (reference only)
site/                     Marketing site (pnpm workspace member; own prek.toml)
scripts/                  Python tooling (sync-agents / sync_version / ensure_frontend_dist / release) + local-ci.ps1 (local Actions validation)
skills/releasing/          Release runbook for AI agents (SKILL.md)
prek.toml                 Quality-gate single source of truth (workspace root)
.claude/ .zcode/ .codex/ .opencode/   AI tool hooks (thin prek adapters)
```

### Tech stack (exact versions — see specs/deskwarden/02-tech-stack.md)

- **React** 19, **TypeScript** ^6, **Vite** ^8, **@base-ui/react** ^1.7, **Tailwind CSS** ^4
- **Tauri** 2.11 (CLI ^2, plugins: global-shortcut / store / autostart / updater ^2)
- **Rust** edition 2021
- **tokio** 1 (process), **thiserror** 2, **anyhow** 1, **serde** 1, **tracing** 0.1 + tracing-subscriber + tracing-appender
- **toml** 0.8, **dirs** 6, **keyring** 4 (Credential Manager via default `v1` feature), **zeroize** 1, **chrono** 0.4
- **windows** 0.62 (DPAPI + SendInput + windowing), **secmem-proc** 0.3 (optional `hardening` feature), **mockall** 0.15
- **jotai** 2, **@tanstack/react-query** 5, **react-hook-form** 7 + zod 4, **i18next** + react-i18next, **sonner**, **motion**, **lucide-react**
- **oxlint** ^1.77, **prettier** 3.6, **vitest** 4, **prek** >=0.4, **commitlint** 19
- **Node** >=22, **pnpm** >=11 (packageManager pnpm@11.0.0)

> Note: `framer-motion ^13` in spec 02 does not exist on npm (only an alpha; the library was renamed to `motion`). Deskwarden uses the `motion` package instead. `keyring`'s `windows-native` feature flag named in spec 02 does not exist; the default `v1` feature already enables the Windows backend. See `docs/` deviation notes.

## Error surfacing rules (spec 08)

- Every new failure mode gets its own `AppError` variant + SCREAMING_SNAKE code + suggestion key + en/zh copy in `src/locales/*/vault.json` / `errors.json`; never widen `VAULT_CLI_ERROR`.
- Classify by stable structure (envelope `errorCode`, `FetchError: request to <url> failed, reason: <node code>`, quoted server time), never by localized prose; raw CLI messages never reach `AppError` context or logs.
- Transport failures → `VaultServerUnreachable { url, reason }`, certificate failures → `VaultServerTlsRejected { url }`, a rejected TOTP with a drifted server clock → `VaultClockSkew { skew_seconds }`.
- The npm shim and the official `bw.exe` are Node bundles: private CAs are trusted through `NODE_EXTRA_CA_CERTS` (set from `[vault] ca_cert_path` / `DESKWARDEN_CA_CERT` in `vault::cli::bw_command`), never by disabling verification.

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
- Versioning & release: `python scripts/release.py patch|minor|major` (see Commands → Release). Tags are `v` + strict semver.

## Boundaries (do NOT directly edit)

1. **`Cargo.lock`** — auto-generated by Cargo. Do not hand-edit.
2. **`pnpm-lock.yaml`** — auto-generated by pnpm. Do not hand-edit.
3. **`AGENTS.md` vs `CLAUDE.md`** — `AGENTS.md` is the source; `CLAUDE.md` must be an identical copy. Edit `AGENTS.md`, then `cp AGENTS.md CLAUDE.md`. The precommit hook rejects commits where they differ.
