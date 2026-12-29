# 决策记录

记录已生效的设计取舍：问题、决策、被否决的替代方案、后果。决策已落地，正文用现在时描述当前事实；没有取舍的地方不写记录。

每条记录的结构：

- 首行 `Status: implemented`。
- `## Problem`：要解决的问题与约束。
- `## Decision`：当前采用的方案与关键机制。
- `## Alternatives considered`：被否决的方案与否决理由。
- `## Consequences`：接受的成本、限制与后续约束。

| 记录 | 主题 |
| --- | --- |
| [spawn-cli-not-serve.md](spawn-cli-not-serve.md) | 以短命 `bw.exe` 子进程作为唯一后端 |
| [memory-only-session.md](memory-only-session.md) | 会话与秘密只驻留进程内存 |
| [sendinput-autofill.md](sendinput-autofill.md) | 焦点恢复加 SendInput 键入 |
| [overlay-geometry.md](overlay-geometry.md) | 紧凑窗口、Rust 定位与光标锚点级联 |
| [current-user-nsis.md](current-user-nsis.md) | 当前用户安装与 Ed25519 自动更新 |
| [deferred-settings.md](deferred-settings.md) | 已持久化但未接线的设置项 |
