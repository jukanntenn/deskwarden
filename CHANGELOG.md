# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

Entries are hand-written, in English, and describe user-facing changes only;
commit messages are raw material, not changelog entries. The entry for a
version must be written before tagging — `release.py` checks that it exists and
CI extracts the GitHub Release notes from this file.

## [0.2.0-alpha.6] - 2026-12-30

### Added

- **Environment check on the sign-in screen.** A status pill opens a panel that
  shows which Bitwarden CLI Deskwarden uses (version and install source), which
  server it talks to (Bitwarden cloud by default when none is configured),
  whether that server is reachable, whether its certificate is trusted, and how
  far this computer's clock is from the server's. You can also change the server
  address — self-hosted Vaultwarden or Bitwarden — directly from the panel.
- **Self-signed and private CA support.** Point Deskwarden at your own CA bundle
  with `ca_cert_path` in the `[vault]` section of the config file, or with the
  `DESKWARDEN_CA_CERT` environment variable, and it is used for every Bitwarden
  CLI call — no need to disable TLS verification.
- **Guided Bitwarden CLI installation.** When the CLI is missing, the
  environment check recommends the easiest install method for this computer
  (npm when Node.js is present, otherwise WinGet, Chocolatey, Scoop or the
  official download), with commands you can copy with one click. It also notes
  that WinGet must run from a non-administrator terminal, lists where
  Deskwarden looked for `bw`, and shows how to point it at a binary installed
  elsewhere.

### Changed

- **Clearer connection and sign-in problems.** An unreachable server, an
  untrusted certificate, a clock that is out of sync with the server (which
  makes authenticator codes fail) and trying to switch servers while still
  signed in each show a specific message with the fix, instead of a generic
  "Bitwarden CLI error".
- **New look and feel.** Consistent colors, radii, shadows, typography and
  icons across sign-in, unlock, settings, the About and update dialogs, and the
  quick-fill menu — including its loading, empty, no-results and filling states.
- **One language menu, one theme menu.** The header has a single language
  dropdown (English / 中文) and a three-option theme dropdown (Light / Dark /
  System, each with an icon). The duplicate language and theme controls in
  Settings are gone.
- **No more unwanted scrollbars.** Sign-in, unlock and settings fit the main
  window without a page scrollbar; longer content such as the environment check
  and install guide scrolls inside its dialog instead.
- **Settings reorganized** into two cards (Vault, and Autofill & security) with
  instant saves, a brief "Saved" confirmation, and rollback with an error
  message if saving fails.
- **Quick-fill menu.** Search hints, result counts, keyboard navigation and
  fill progress were redesigned, and the menu now stays open when filling fails
  so the error stays readable and you can retry.

### Fixed

- Choosing Light or Dark in the theme menu now applies the theme immediately
  (the control previously had no effect).

## [0.2.0-alpha.5] - 2026-12-27

### Fixed

- Autofill now checks which window has focus before typing and stops if another
  process's window took focus, so credentials can no longer be typed into
  unintended windows.

## [0.2.0-alpha.4] - 2026-12-27

### Added

- About dialog showing the version, description and tech stack, with a manual
  update check and a link to the GitHub repository.
- Settings gained an "About & Updates" section.

### Fixed

- The update check works again: it queried the wrong release path, so every
  check failed, and "up to date" was reported as an error.

## [0.2.0-alpha.1] - 2026-12-26

### Added

- First alpha: Deskwarden, a Bitwarden quick-fill menu. Press `Ctrl+Alt+\` to
  open a searchable menu near the cursor and fill usernames and passwords from
  your vault.
- Windows installer (per-user NSIS, no administrator rights required) and the
  initial in-app update channel.

[Unreleased]: https://github.com/SAARTowb/deskwarden/compare/v0.2.0-alpha.6...HEAD
[0.2.0-alpha.6]: https://github.com/SAARTowb/deskwarden/compare/v0.2.0-alpha.5...v0.2.0-alpha.6
[0.2.0-alpha.5]: https://github.com/SAARTowb/deskwarden/compare/v0.2.0-alpha.4...v0.2.0-alpha.5
[0.2.0-alpha.4]: https://github.com/SAARTowb/deskwarden/compare/v0.2.0-alpha.3...v0.2.0-alpha.4
[0.2.0-alpha.1]: https://github.com/SAARTowb/deskwarden/commits/v0.2.0-alpha.1
