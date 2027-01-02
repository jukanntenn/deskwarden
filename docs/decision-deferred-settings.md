# 仍已持久化但未接线的设置项

Status: implemented

## Problem

设置界面与配置文件里仍有几项偏好没有运行时消费者。删除字段会让 schema 与界面反复，保留字段则需要明确当前行为，避免维护者误以为设置已经生效。

## Decision

这些字段保留在 schema、校验与设置界面中，运行时按固定行为执行：

- `autofill_default_action` 只被设置页回显与保存；overlay 键位固定映射（Enter 密码、Ctrl/Cmd+Enter 用户名后密码、Alt+Enter 用户名），不读取它。
- `auto_lock` 只被设置页回显与保存；没有自动锁定计时器。
- TOML 的 `vault.list_cache_ttl_seconds`、`security.default_auto_lock`、`updater.enabled`、`updater.check_interval_hours`、`updater.endpoint` 不被运行时读取。

`theme`、`language`、`last_email`、`hotkey` 与 `overlay_width`/`overlay_height` 已经接线，行为记录在 [config.md](config.md)，不属于本决策范围。

## Alternatives considered

- 从界面与 schema 移除这些项：用户可见的界面回退，后续接线需要重新迁移与重建 UI。
- 等接线时再修正文档：文档与仓库现状不一致，误导维护者。

## Consequences

- 用户修改 `autofill_default_action` 与 `auto_lock` 会被保存并回显，但不改变行为。
- 接线时同一提交内更新 [config.md](config.md) 的“运行时消费/读取方”列与相关领域页（[overlay.md](overlay.md)、[frontend.md](frontend.md)、[packaging.md](packaging.md)、[security.md](security.md)），并新增或更新对应测试。
