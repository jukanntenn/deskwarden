# Deskwarden 设计文档

Deskwarden 是 Windows 上的 Bitwarden 快速填充菜单：Tauri 2 桌面应用，Rust 后端通过短生命周期的 `bw.exe` 子进程访问 Bitwarden CLI，React 19 前端承载主窗口与光标旁的 overlay。当前仅支持 Windows。

本目录说明系统的当前行为、契约与设计取舍。代码回答“在哪里、怎么写”，这里回答“为什么这样、边界在哪、改动的后果是什么”。

## 阅读顺序

1. [architecture.md](architecture.md) — 组件、启动序列、窗口模型、命令与事件边界；改代码前先读。
2. [subsystems/](subsystems/README.md) — 按领域的参考：接口、数据形状、默认值、失败模式。
3. [decisions/](decisions/README.md) — 已生效决策与被放弃的替代方案。
4. [development.md](development.md) — 工具链、质量门、测试布局；[glossary.md](glossary.md) — 术语。

## 文档地图

| 文档 | 内容 |
| --- | --- |
| [AGENTS.md](AGENTS.md) | 本目录的写作规范、层级归属与词数预算 |
| [architecture.md](architecture.md) | 组成、启动顺序、窗口、命令与事件、状态流、扩展点 |
| [subsystems/](subsystems/README.md) | vault、security、overlay、autofill、config、errors、i18n、telemetry、frontend、packaging |
| [decisions/](decisions/README.md) | 决策记录：问题、决策、被否决方案、后果 |
| [development.md](development.md) | 开发流程、prek 质量门、测试与 CI |
| [glossary.md](glossary.md) | 领域术语 |
| `doc-budgets.json` | 每个文档的词数目标与上限，由 `python scripts/check_doc_budget.py` 校验 |

发版操作流程见仓库根目录的 `RELEASE.md`；与实现绑定的打包与更新事实见 [subsystems/packaging.md](subsystems/packaging.md)。
