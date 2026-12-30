# 当前用户安装与 Ed25519 自动更新

Status: implemented

## Problem

当前只面向 Windows，需要免管理员安装、可持续自动更新，并且发布物在到达用户前可人工审核。

## Decision

- NSIS 安装包使用 `currentUser` 模式安装到用户目录，无需管理员。
- 更新使用 Tauri 官方 updater：Ed25519 签名，公钥在 `tauri.conf.json`，私钥在 GitHub Secrets，端点为 GitHub Releases 的 `latest.json`。
- 推送 `v*` 标签触发发布流水线：`metadata` job 校验严格 semver 与三处版本一致，并从手写 `CHANGELOG.md` 提取发布说明；`build` job 构建 NSIS 并创建 draft Release，人工确认后 Publish。
- 发版由 `scripts/release.py` 驱动：校验 changelog、跑 prek 质量门、bump 并同步版本、提交与打标签。

## Alternatives considered

- 机器级 MSI：需要管理员权限，对单用户桌面工具过重。
- 立即启用 Authenticode 代码签名：需要购买证书与额外 secrets，推迟到有证书时。
- 标签即自动发布：缺少人工确认，错误产物或说明会直接送达用户。

## Consequences

- 未签名安装包可能触发 SmartScreen 警告。
- 更新验签不可关闭；轮换公钥后旧版本用户需重装一次。
- draft 未发布前 `latest.json` 端点看不到新版本；`CHANGELOG.md` 缺少对应版本段落会让流水线失败，而不是退回提交列表。
- 预发布版本通过 `prerelease` 标记发布，稳定版用户不会自动升级到预发布版。
