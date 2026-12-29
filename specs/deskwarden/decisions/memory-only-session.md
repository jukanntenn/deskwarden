# 会话与秘密只驻留进程内存

Status: implemented

## Problem

解锁期间会话密钥与主密码的存放方式决定泄露面。Bitwarden 官方客户端可以把会话放进系统凭证存储，但本应用希望最小化可被同用户进程读取的持久秘密；同时多进程 WebView2 架构与激进进程加固存在兼容性风险。

## Decision

- 会话密钥只在进程内，以 DPAPI `CryptProtectMemory`（`SAME_PROCESS`）包装的 `SecretBytes` 保存，不落盘。
- 主密码与条目密码只作为 `Zeroizing` 临时值存在；锁、登出或进程退出即失效。
- `secmem-proc` 的 `harden_process()` 通过 Cargo feature `hardening` 提供，默认关闭。
- 不实现自动锁定计时器；`auto_lock` 只持久化不驱动行为。

## Alternatives considered

- 把会话写入 Windows Credential Manager（`keyring`）持久化：延长秘密驻留时间，重启后无需主密码即可解锁，超出“仅进程生命周期”的暴露窗口。
- 默认开启 `harden_process()`：限制调试与内存转储，但与 Tauri/WebView2 多进程及注入路径的兼容性未经验证，失败会阻断启动。
- 用定时器实现 `auto_lock`：需要空闲检测与后台锁定流程，当前未接线。

## Consequences

- 应用完全退出后必须重新输入主密码；`bw unlock` 产出的会话不跨进程复用。
- `SAME_PROCESS` 只保证同一进程可解密，不防御以同一用户身份调试或注入本进程的攻击者；需要更强防护的用户必须自行以 `--features hardening` 构建。
- `auto_lock` 设置只持久化不生效，相关接线需同时更新 [config.md](../subsystems/config.md) 与 [security.md](../subsystems/security.md)。
