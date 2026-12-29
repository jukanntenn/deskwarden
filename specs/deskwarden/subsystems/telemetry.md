# 可观测性

`telemetry/` 提供双层日志、字段脱敏、业务指标与过期日志清理。目标是本地可诊断、默认不泄露秘密、不引入外部遥测服务。

## 日志初始化

`init_logging(&TelemetryConfig, &Path)` 在启动序列中调用一次：

- 过滤器：`EnvFilter::try_from_default_env()`（即 `RUST_LOG`）优先，否则用配置 `telemetry.log_level`。
- stdout 层：人类可读格式，不做脱敏，依赖调用点不传秘密。
- 文件层：JSON 格式，写入日志目录下的 `deskwarden.log`，按天轮转（`RollingFileAppender` + `Rotation::DAILY`），字段经 `RedactingFields` 处理。
- 初始化幂等：重复调用（如测试）只 `eprintln` 提示，不 panic。

## 敏感字段脱敏

`RedactingFields` 实现 `FormatFields`：字段名包含 `SENSITIVE` 中任一子串（大小写不敏感）时，值替换为字符串 `[REDACTED]`。敏感子串为 `password`、`session`、`totp`、`secret`、`token`、`master_password`、`authtoken`。`RedactingVisit` 手写 JSON 转义以满足 `serde` 的 visitor 契约；`is_sensitive(name)` 暴露同一判断供测试。

日志调用点只应传错误码、耗时、长度、动作枚举等，不传用户输入或秘密；stdout 层与未匹配规则的字段仍会原样输出。

## 指标

`metrics.rs` 以静态 `AtomicU64` 保存业务计数与累计耗时（`Ordering::Relaxed`），不引入 OpenTelemetry，不携带敏感数据（无 item id、无密码）：

- 计数器：`vault_list_total`、`vault_list_cache_hits`、`autofill_total`、`autofill_failed`、`vault_state_transitions`。前两者在 `vault_list_items` 记录，`autofill_*` 在 `inject_action` 记录，`vault_state_transitions` 在 `emit_state_changed` 记录。
- 累计毫秒：`VAULT_LIST_DURATION_MS` 在每次 `vault_list_items` 结束时累加；`AUTOFILL_DURATION_MS` 累加每次 `inject_action` 的总耗时（含 `bw get`）。用累计值除以对应总数得到平均耗时。
- `take_snapshot()` 返回 `Snapshot`；`log_snapshot()` 以一条 info 日志输出全部字段。快照按需调用，没有定时输出任务。

## 过期日志清理

启动时 `cleanup::run(&log_dir, retention_days)` 扫描日志目录，删除文件名以 `deskwarden.log` 开头且修改时间早于 `retention_days` 天的文件；目录不可读或删除失败记 warn 并继续；删除数量大于 0 时记一条 info。
