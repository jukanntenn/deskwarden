# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

条目为**手写**，只描述面向用户的变化；conventional commits 只是素材，
不能替代 changelog 条目。发版前条目必须先写好并通过 review，`release.py`
会检查对应版本段落存在，CI 从本文件提取 GitHub Release notes。

## [0.2.0-alpha.6] - 2026-12-30

### Added

- 登录页新增**环境检查**：显示找到了哪个 Bitwarden CLI（版本、安装渠道）、它指向哪台
  服务器（未配置时明确说明默认使用 Bitwarden 云端）、服务器是否可达、证书是否受信任、
  与服务器时钟的偏差；可直接在界面里设置自建服务器地址（`bw config server`）。
- 自签名 / 私有 CA 支持：`[vault] ca_cert_path`（或环境变量 `DESKWARDEN_CA_CERT`）
  指定的 CA 会注入到每次 `bw` 调用中，无需关闭 TLS 校验。
- 端到端验证基建：`docker compose up -d` 一键拉起 Vaultwarden（Caddy HTTPS 私有 CA，
  证书持久化）、Mailpit（真实邮件二段验证）、自动造数与 2FA 注册、时钟同步边车；
  `scripts/e2e.ps1` 覆盖 up / trust-ca / test / build / install / launch 全流程。

### Changed

- 未安装 Bitwarden CLI 时的指引按本机已装工具排序（有 Node 时优先 `npm i -g @bitwarden/cli`），
  命令可一键复制，并说明 winget 需在**非管理员**终端运行（管理员终端会报
  "The requested operation is not permitted from an administrator context"）。
- 服务器连接失败、证书不受信任、本机与服务器时钟不一致（导致验证器验证码被拒）、
  登录状态下切换服务器等情形现在都有明确的错误类型和修复提示，不再是笼统的
  "Bitwarden CLI 出错"。
- 全新 UI/UX（Quiet Vault 设计系统）：统一配色、圆角、阴影、排版与图标，重做登录 /
  解锁 / 设置页、关于与更新弹窗、悬浮填充菜单以及加载、空列表、无搜索结果、填充中状态。
- 导航条只保留一个语言下拉；主题改为浅色 / 深色 / 跟随系统的三选下拉（每项带图标），
  并移除设置页里重复的语言与主题控件。
- 重新规划主窗口与弹窗布局，消除非预期垂直滚动条；环境检查、安装指引等较长内容改为在
  弹窗内部滚动。
- 设置页精简为「保管库操作 / 偏好设置」两张卡片并采用乐观保存与「已保存」提示；悬浮菜单在
  填充失败后保持打开，方便查看错误提示并重试。

### Fixed

- 环境检查在「未配置服务器且不可达」时不再重复显示两个「设置服务器地址」按钮；补齐安装
  指引中「查找位置与自定义路径」的中英文文案。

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

[Unreleased]: https://github.com/SAARTowb/deskwarden/compare/v0.2.0-alpha.6...HEAD
[0.2.0-alpha.6]: https://github.com/SAARTowb/deskwarden/compare/v0.2.0-alpha.5...v0.2.0-alpha.6
[0.2.0-alpha.5]: https://github.com/SAARTowb/deskwarden/compare/v0.2.0-alpha.4...v0.2.0-alpha.5
[0.2.0-alpha.4]: https://github.com/SAARTowb/deskwarden/compare/v0.2.0-alpha.3...v0.2.0-alpha.4
[0.2.0-alpha.3]: https://github.com/SAARTowb/deskwarden/compare/v0.2.0-alpha.2...v0.2.0-alpha.3
[0.2.0-alpha.2]: https://github.com/SAARTowb/deskwarden/compare/v0.2.0-alpha.1...v0.2.0-alpha.2
[0.2.0-alpha.1]: https://github.com/SAARTowb/deskwarden/commits/v0.2.0-alpha.1
