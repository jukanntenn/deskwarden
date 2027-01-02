# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

条目为**手写**，只描述面向用户的变化；conventional commits 只是素材，
不能替代 changelog 条目。发版前条目必须先写好并通过 review，`release.py`
会检查对应版本段落存在，CI 从本文件提取 GitHub Release notes。

## [0.2.0-alpha.7] - 2027-01-02

### Added

- **Server selection on the sign-in screen**: a compact row always shows which
  vault server the CLI will use, and opens an inline picker for Bitwarden US,
  Bitwarden EU or a self-hosted address that is reachability-checked as you
  type.
- **Unconfigured-server recovery**: when `bw login` fails because no server is
  set (the CLI quietly targets Bitwarden cloud), Deskwarden explains what
  happened, opens the server picker with the right guidance, and retries the
  sign-in automatically once a server is saved.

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

- Autofill now verifies foreground window ownership before injecting,
  gating UIPI-blocked injection attempts. Prevents credential leakage
  into windows owned by other processes.

## [0.2.0-alpha.4] - 2026-12-27

### Fixed

- Update check fix: the updater endpoint now points to the correct release
  path, and "up to date" no longer surfaces as an error (previously every
  check failed).

### Added

- About dialog: shows version, description, tech stack, with manual
  update check and GitHub entry points.
- Settings page gains an "About & Updates" section.

## [0.2.0-alpha.3] - 2026-12-27

### Fixed

- 发布流水线修复（release notes 解析与 tag 对比基准），无用户可见变化。

## [0.2.0-alpha.2] - 2026-12-26

### Fixed

- 发布流水线修复（notes 对比基准解析），无用户可见变化。

## [0.2.0-alpha.1] - 2026-12-26

### Added

- 首个 alpha：Bitwarden 快速填充菜单 Deskwarden。在光标附近弹出快捷
  填充菜单，可搜索 vault 并填充用户名 / 密码。
- Windows 安装包（NSIS，当前用户安装，无需管理员权限）与应用内更新
  通道（updater）的初始版本。

[Unreleased]: https://github.com/jukanntenn/deskwarden/compare/v0.2.0-alpha.7...HEAD
[0.2.0-alpha.7]: https://github.com/jukanntenn/deskwarden/compare/v0.2.0-alpha.6...v0.2.0-alpha.7
[0.2.0-alpha.6]: https://github.com/jukanntenn/deskwarden/compare/v0.2.0-alpha.5...v0.2.0-alpha.6
[0.2.0-alpha.5]: https://github.com/jukanntenn/deskwarden/compare/v0.2.0-alpha.4...v0.2.0-alpha.5
[0.2.0-alpha.4]: https://github.com/jukanntenn/deskwarden/compare/v0.2.0-alpha.3...v0.2.0-alpha.4
[0.2.0-alpha.3]: https://github.com/jukanntenn/deskwarden/compare/v0.2.0-alpha.2...v0.2.0-alpha.3
[0.2.0-alpha.2]: https://github.com/jukanntenn/deskwarden/compare/v0.2.0-alpha.1...v0.2.0-alpha.2
[0.2.0-alpha.1]: https://github.com/jukanntenn/deskwarden/commits/v0.2.0-alpha.1
