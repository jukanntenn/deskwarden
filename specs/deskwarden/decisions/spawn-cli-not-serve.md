# 以后端子进程封装 Bitwarden CLI

Status: implemented

## Problem

应用需要完成登录、解锁、同步、列条目、取用户名与密码，同时保持与 Bitwarden 官方客户端同等的安全水位，不自行维护加密与协议实现。可选后端包括每次操作启动 CLI、常驻本地 HTTP 服务、官方 SDK、直连服务端 API。

## Decision

每次操作启动短命 `bw.exe --nointeraction --response` 子进程。会话密钥经 `BW_SESSION` 环境变量传入，主密码经 `BW_PASSWORD` 环境变量加 `--passwordenv` 传入；解密后的 vault 只在子进程内存在，Rust 侧只保留摘要。`src-tauri/src/vault/cli.rs` 是唯一封装点。

## Alternatives considered

- `bw serve`：在 localhost 开 HTTP 端口并持有常驻解密会话，增加本地进程与网页跨域攻击面，且其接口不是稳定契约。
- `bitwarden/sdk`：官方 Rust SDK 只覆盖 Secrets Manager（机器账户与 access token），不支持主密码登录与个人 vault 条目。
- 直接实现 Bitwarden HTTP 与加密协议：需要自行维护 KDF、密钥轮换、两步验证与同步，偏离官方实现，安全维护成本不可接受。

## Consequences

- CLI 冷启动耗时 3–6 s，因此有摘要缓存、后台刷新与登录/解锁后的预热（见 [vault.md](../subsystems/vault.md)）。
- `--response` 信封形状随 CLI 版本而变（`data.template`、`data.raw`、`data.data`、`list` 包装），解析层兼容多种形状，并在缺少稳定错误码时按 `message` 文本分类。
- 用户机器必须安装 Bitwarden CLI；定位失败时返回 `VAULT_CLI_NOT_FOUND` 并列出搜索过的路径。
