# Deskwarden 设计文档

Deskwarden 是 Windows 上的 Bitwarden 快速填充菜单：Tauri 2 桌面应用，Rust 后端通过短生命周期的 `bw.exe` 子进程访问 Bitwarden CLI，React 19 前端承载主窗口与光标旁的 overlay。当前仅支持 Windows。

本目录说明系统的当前行为、契约与设计取舍。代码回答“在哪里、怎么写”，这里回答“为什么这样、边界在哪、改动的后果是什么”。

## 阅读顺序

1. [architecture.md](architecture.md) — 组件、启动序列、窗口模型、命令与事件边界；改代码前先读。
2. 领域参考 — 按领域的接口、数据形状、默认值与失败模式，从 [vault.md](vault.md) 开始。
3. 决策记录 — 本地 `decision-*.md`，已生效决策与被放弃的替代方案。
4. [development.md](development.md) — 工具链、质量门、测试布局；[glossary.md](glossary.md) — 术语。

## 文档地图

| 文档 | 内容 |
| --- | --- |
| [AGENTS.md](AGENTS.md) | 本目录的写作规范、层级归属与词数预算 |
| [architecture.md](architecture.md) | 组成、启动顺序、窗口、命令与事件、状态流、扩展点 |
| [vault.md](vault.md) | `bw.exe` 调用、登录与两步验证、服务器配置与环境诊断、会话、缓存、vault 命令、数据模型 |
| [security.md](security.md) | 秘密类型、进程加固、WebView 边界与残余风险 |
| [overlay.md](overlay.md) | overlay 窗口、召唤、锚点级联、定位算法、失焦与宽限期 |
| [autofill.md](autofill.md) | 焦点恢复、填充序列、SendInput 注入与错误 |
| [config.md](config.md) | TOML 与 store 双层、字段、默认值、迁移、运行时消费情况 |
| [errors.md](errors.md) | `AppError`、错误码表、序列化、前端映射、错误呈现规则 |
| [i18n.md](i18n.md) | 前端 i18next 与后端文案表 |
| [telemetry.md](telemetry.md) | 日志初始化、脱敏、诊断插桩、指标、清理 |
| [frontend.md](frontend.md) | 路由、状态与主题、主窗口（登录/服务器/诊断/设置）、overlay 交互、快捷键 |
| [packaging.md](packaging.md) | 构建配置、版本真源、发布流水线与 updater |
| [development.md](development.md) | 开发流程、prek 质量门、Vitest/Playwright/e2e 栈与 CI |
| [glossary.md](glossary.md) | 领域术语 |
| `doc-budgets.json` | 每个文档的词数目标与上限，由 `python scripts/check_doc_budget.py` 校验 |

## 决策记录

每条记录首行 `Status: implemented`，正文为 `## Problem`、`## Decision`、`## Alternatives considered`、`## Consequences`。

| 记录 | 主题 |
| --- | --- |
| [decision-spawn-cli-not-serve.md](decision-spawn-cli-not-serve.md) | 以短命 `bw.exe` 子进程作为唯一后端 |
| [decision-memory-only-session.md](decision-memory-only-session.md) | 会话与秘密只驻留进程内存 |
| [decision-sendinput-autofill.md](decision-sendinput-autofill.md) | 焦点恢复加 SendInput 键入 |
| [decision-overlay-geometry.md](decision-overlay-geometry.md) | 紧凑窗口、Rust 定位与光标锚点级联 |
| [decision-current-user-nsis.md](decision-current-user-nsis.md) | 当前用户安装与 Ed25519 自动更新 |
| [decision-deferred-settings.md](decision-deferred-settings.md) | 仍已持久化但未接线的设置项 |

发版操作流程见仓库根目录的 `RELEASE.md`；与实现绑定的打包与更新事实见 [packaging.md](packaging.md)。
