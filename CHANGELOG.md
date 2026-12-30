# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

Entries are hand-written in English and describe user-facing changes only;
commit messages are not changelog entries. The entry for a version must exist
before tagging — `release.py` checks it and CI extracts the GitHub Release
notes from this file.

## [0.2.0-alpha.6] - 2026-12-30

### Added

- **Environment check** on the sign-in screen: shows the detected Bitwarden
  CLI, the server in use, reachability, certificate trust and clock skew, and
  lets you change the server address in place.
- **Private CA support**: set `[vault] ca_cert_path` in the config file or
  `DESKWARDEN_CA_CERT` to trust a self-signed CA without disabling TLS
  verification.
- **CLI install guide**: when `bw` is missing, recommends the best install
  method for this machine with one-click copy commands and shows where
  Deskwarden looked.

### Changed

- **Specific connection and sign-in errors** with suggested fixes for
  unreachable servers, untrusted certificates, clock skew, and switching
  servers while signed in.
- **New look and feel**: consistent colors, typography, icons and spacing
  across sign-in, unlock, settings, dialogs and the quick-fill menu.
- **Header controls**: a single language dropdown (English / 中文) and a
  Light / Dark / System theme dropdown with icons; duplicate controls in
  Settings are gone.
- **No stray scrollbars**: sign-in, unlock and settings fit the window, and
  long dialogs scroll inside themselves.
- **Settings** is now two cards (Vault, Autofill & security) with instant
  saves and a brief "Saved" confirmation.
- **Quick-fill menu**: clearer search hints, result counts and states; it now
  stays open after a failed fill so you can read the error and retry.

### Fixed

- Choosing Light or Dark in the theme menu now applies the theme immediately.

## [0.2.0-alpha.5] - 2026-12-27

### Fixed

- Autofill now checks which window has focus before typing, so credentials
  can't be typed into unintended windows.

## [0.2.0-alpha.4] - 2026-12-27

### Added

- About dialog with version, tech stack, manual update check and a GitHub link.
- "About & Updates" section in Settings.

### Fixed

- Update checks work again and no longer report "up to date" as an error.

## [0.2.0-alpha.1] - 2026-12-26

### Added

- First alpha: Deskwarden quick-fill menu — press `Ctrl+Alt+\` near any field
  to search your vault and fill usernames and passwords.
- Windows installer (per-user, no admin rights) and initial in-app updates.

[Unreleased]: https://github.com/SAARTowb/deskwarden/compare/v0.2.0-alpha.6...HEAD
[0.2.0-alpha.6]: https://github.com/SAARTowb/deskwarden/compare/v0.2.0-alpha.5...v0.2.0-alpha.6
[0.2.0-alpha.5]: https://github.com/SAARTowb/deskwarden/compare/v0.2.0-alpha.4...v0.2.0-alpha.5
[0.2.0-alpha.4]: https://github.com/SAARTowb/deskwarden/compare/v0.2.0-alpha.3...v0.2.0-alpha.4
[0.2.0-alpha.1]: https://github.com/SAARTowb/deskwarden/commits/v0.2.0-alpha.1
