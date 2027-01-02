# 可观测性

`telemetry/` 提供双层日志、字段脱敏、命令级诊断插桩、业务指标与过期日志清理。目标是本地可诊断、默认不泄露秘密、不引入外部遥测服务。

## 日志初始化

`init_logging(&TelemetryConfig, &Path)` 在启动序列中调用一次：

- 过滤器：`EnvFilter::try_from_default_env()`（即 `RUST_LOG`）优先，否则用配置 `telemetry.log_level`。
- stdout 层：人类可读格式，`fmt_fields(RedactingFields)`，事件与 span 字段中的敏感名同样替换为 `[REDACTED]`。
- 文件层：`RedactingJsonLayer` 写入日志目录下的 `deskwarden.log.YYYY-MM-DD`（`RollingFileAppender` + `Rotation::DAILY`），每个事件一行 JSON 对象；不使用内建 JSON formatter，因为它直接序列化 event 的字段表、绕过 `FormatFields`。
- 初始化幂等：重复调用（如测试）只 `eprintln` 提示，不 panic；首次成功时记 `logging.init`（日志目录、级别、文件名模式）。启动时另记一条 `app.start`（版本、pid、日志目录、配置路径、会话是否存在）。

## 敏感字段脱敏

- `SENSITIVE` 子串表（大小写不敏感）：`password`、`session`、`totp`、`secret`、`token`、`master_password`、`authtoken`、`credential`、`api_key`、`apikey`、`private_key`、`passphrase`、`bearer`、`cookie`、`master`、`otp`。`is_sensitive(name)` 暴露同一判断；“key”“code” 故意不在表内，避免吞掉 `error_code` 等诊断字段。
- `RedactingFields` 实现 `FormatFields` 供 stdout 层使用；`RedactingVisit` 手写 JSON 转义并把每个事件/ span 字段渲染为一个 JSON 对象，是文件层 `RedactingJsonLayer` 的渲染器。命中字段的值统一写为字符串 `[REDACTED]`，其余字段原样输出。
- 自由文本（CLI 消息、stderr/stdout 尾部）写日志前经 `sanitize_text`：邮箱掩码为 `u***@domain`，长 base64/hex 形态的 blob 替换为 `***`，连续空白折叠，超过 `MAX_TEXT_LEN`（240）截断并追加 `[truncated]`。`mask_email` 单独暴露同一掩码规则。
- 日志调用点只传错误码、耗时、长度、动作枚举、归类后的服务器原因等；CLI 原始消息经 `sanitize_text` 后才写，原始密码与会话密钥不进入任何日志。

## 诊断插桩

`diagnostics.rs` 提供 `run_command(name, fut)` 与 `run_command_sync(name, f)`：

- 每次调用分配进程内单调递增的 `op` id，进入字段含 `op` 与 `command` 的 `cmd` span；被包裹的 `bw` 调用、缓存刷新、注入步骤等子日志继承同一 `op`，可把一次用户操作串成一条链路。
- 结束时必写一条 `cmd.finish`：成功为 `duration_ms` + `outcome = "ok"`；失败为 `outcome = <SCREAMING_SNAKE 错误码>` + `error`（脱敏后的 `Display`），warn 级别。成功后不打印结果载荷。
- Tauri 命令层全部用 `run_command` 包裹；全局快捷键与托盘入口用 `run_command_sync`。`vault::cli` 另外记录每次 `bw` 进程的耗时与退出状态。

## 指标

`metrics.rs` 以静态 `AtomicU64` 保存业务计数与累计耗时（`Ordering::Relaxed`），不引入 OpenTelemetry，不携带敏感数据（无 item id、无密码）：

- 计数器：`vault_list_total`、`vault_list_cache_hits`、`autofill_total`、`autofill_failed`、`vault_state_transitions`。前两者在 `vault_list_items` 记录，`autofill_*` 在 `inject_action` 记录，`vault_state_transitions` 在 `emit_state_changed` 记录。
- 累计毫秒：`VAULT_LIST_DURATION_MS` 在每次 `vault_list_items` 结束时累加；`AUTOFILL_DURATION_MS` 累加每次 `inject_action` 的总耗时（含 `bw get`）。用累计值除以对应总数得到平均耗时。
- `take_snapshot()` 返回 `Snapshot`；`log_snapshot()` 以一条 info 日志输出全部字段。快照按需调用，当前没有定时输出或 UI 入口。

## 过期日志清理

启动时 `cleanup::run(&log_dir, retention_days)` 扫描日志目录，删除文件名以 `deskwarden.log` 开头且修改时间早于 `retention_days` 天的文件；目录不可读或删除失败记 warn 并继续；删除数量大于 0 时记一条 info。
