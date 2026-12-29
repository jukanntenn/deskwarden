# 已持久化但未接线的设置项

Status: implemented

## Problem

设置界面与配置文件已经包含若干偏好项，但运行时只实现了其中一部分消费者。删除字段会造成 schema 与界面反复，保留字段则需要明确其当前行为，避免维护者误以为设置已生效。

## Decision

字段保留在 schema、校验与设置界面中，运行时按固定行为执行：

- 主题固定使用亮色 token（`.dark` 样式存在但没有切换逻辑）。
- 没有自动锁定计时器。
- overlay 快捷键固定映射（Enter 密码、Ctrl/Cmd+Enter 用户名后密码、Alt+Enter 用户名），不读取 `autofill_default_action`。
- `last_email` 没有写入控件，也不预填登录表单。
- 前端启动语言由 localStorage 与 navigator 决定，不读取 store 的 `language`；设置页写入该键只用于回显。
- TOML 的 `vault.list_cache_ttl_seconds`、`security.default_auto_lock`、`updater.enabled`、`updater.check_interval_hours`、`updater.endpoint` 不被运行时读取。

## Alternatives considered

- 从界面与 schema 移除这些项：用户可见的界面回退，后续接线需要重新迁移与重建 UI。
- 等接线时再修正文档：文档与仓库现状不一致，误导维护者。

## Consequences

- 用户修改这些设置会被保存并回显，但不改变行为。
- 接线时同一提交内更新 [config.md](../subsystems/config.md) 的“运行时消费”列与相关 subsystem 页（[overlay.md](../subsystems/overlay.md)、[frontend.md](../subsystems/frontend.md)、[packaging.md](../subsystems/packaging.md)、[security.md](../subsystems/security.md)）；主题切换需同时驱动 `.dark` 类与 `themeAtom`，自动锁定需新增锁定流程与设置页测试。
