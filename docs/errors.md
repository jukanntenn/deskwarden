# 错误处理

所有 Tauri 命令返回 `AppResult<T> = Result<T, AppError>`（`src-tauri/src/error.rs`）。`AppError` 是唯一错误枚举，按域分组并共享一个序列化形状；前端用一个 zod schema 解析、两张映射表本地化。

## 序列化契约

`Serialize` 手写为 JSON 对象：

- `code`：`error_code()` 返回的 SCREAMING_SNAKE_CASE（不超过 50 字符，仅大写字母、数字、下划线）。
- `message`：`Display` 文本（英文静态文案，来自 `#[error(...)]`）。
- `context`：`error_context()` 返回的对象；没有结构化上下文时为 `null`。
- `suggestion`：`suggestion()` 返回的键，仅在非 `None` 时出现。

`From<tauri::Error>` 记 warn 后映射为 `Internal`，不透传底层文本。`message`、`context` 与日志都不得包含秘密；CLI 原始消息只在分类时使用，不复制进错误对象。

## 错误码表

context 列写出 JSON 键；suggestion 列是 `SUGGESTION_I18N_MAP` 的键，`—` 表示无。

| 错误码 | 变体 | context | suggestion |
| --- | --- | --- | --- |
| `VAULT_NOT_LOGGED_IN` | `VaultNotLoggedIn` | 无 | `go_login` |
| `VAULT_LOCKED` | `VaultLocked` | 无 | `go_unlock` |
| `VAULT_SESSION_INVALID` | `VaultSessionInvalid` | 无 | `go_unlock` |
| `VAULT_TWO_FACTOR_REQUIRED` | `VaultTwoFactorRequired { providers }` | `providers` | 无 |
| `VAULT_TWO_FACTOR_INVALID` | `VaultTwoFactorInvalid` | 无 | `retry_totp` |
| `VAULT_TWO_FACTOR_METHOD_UNAVAILABLE` | `VaultTwoFactorMethodUnavailable { method }` | `method` | `choose_two_factor_method` |
| `VAULT_AUTH_FAILED` | `VaultAuthFailed` | 无 | `check_credentials` |
| `VAULT_SERVER_UNCONFIGURED` | `VaultServerUnconfigured { url }` | `url` | `set_server_url` |
| `VAULT_SERVER_UNREACHABLE` | `VaultServerUnreachable { url, reason }` | `url`、`reason` | `check_server` |
| `VAULT_SERVER_TLS_REJECTED` | `VaultServerTlsRejected { url }` | `url` | `trust_server_cert` |
| `VAULT_CLOCK_SKEW` | `VaultClockSkew { skew_seconds }` | `skewSeconds` | `sync_clock` |
| `VAULT_SERVER_CHANGE_NEEDS_LOGOUT` | `VaultServerChangeNeedsLogout` | 无 | `logout_first` |
| `VAULT_CLI_NOT_FOUND` | `VaultCliNotFound { searched_paths }` | `searchedPaths` | `install_cli` |
| `VAULT_CLI_ERROR` | `VaultCliError` | 无 | `check_bw_status` |
| `VAULT_SYNC_FAILED` | `VaultSyncFailed` | 无 | `retry_later` |
| `VAULT_ITEM_NOT_FOUND` | `VaultItemNotFound { item_id }` | `itemId` | 无 |
| `VAULT_LIST_FAILED` | `VaultListFailed` | 无 | `retry_later` |
| `AUTOFILL_INJECTION_BLOCKED` | `AutofillInjectionBlocked` | 无 | `run_as_admin` |
| `AUTOFILL_NO_USERNAME` | `AutofillNoUsername { item_id }` | `itemId` | 无 |
| `AUTOFILL_NO_PASSWORD` | `AutofillNoPassword { item_id }` | `itemId` | 无 |
| `AUTOFILL_TARGET_FOCUS_LOST` | `AutofillTargetFocusLost` | 无 | `retry` |
| `CONFIG_INVALID_HOTKEY` | `ConfigInvalidHotkey { hotkey }` | `hotkey` | 无 |
| `CONFIG_INVALID_SERVER_URL` | `ConfigInvalidServerUrl { url }` | `url` | `check_server_url` |
| `CONFIG_SAVE_FAILED` | `ConfigSaveFailed` | 无 | 无 |
| `CONFIG_MIGRATION_FAILED` | `ConfigMigrationFailed { version }` | `version` | 无 |
| `IO_ERROR` | `Io { path }` | `path` | 无 |
| `INTERNAL_ERROR` | `Internal` | 无 | `report_issue` |

`VAULT_SYNC_FAILED` 与 `AUTOFILL_TARGET_FOCUS_LOST` 当前没有产生路径，仍属于错误契约。context 的 JSON 键使用 camelCase（`searchedPaths`、`reason` 等），与 Rust 结构体的 snake_case 字段名（`searched_paths`、`skew_seconds`）不同；`VaultState` 与 `CipherSummary` 等模型字段则保持 snake_case。`VaultServerUnreachable.reason` 是归类后的短标签（`refused`/`timeout`/`dns`/`reset`/`network`），不是 CLI 原文。

## 前端解析与本地化

- `ErrorSchema`（zod）：`code: string`、`message: string`、`context: record | null | optional`、`suggestion: string | optional`。`parseError` 对不符合 schema 的输入回退为 `INTERNAL_ERROR`。
- `ERROR_I18N_MAP`（`src/lib/errors/codes.ts`）把 27 个错误码映射到 `vault:*`、`settings:*`、`errors:*` 键，未命中回退 `errors:internalError`。`CONFIG_INVALID_HOTKEY` 映射到 `settings:hotkey.invalid`，`CONFIG_INVALID_SERVER_URL` 映射到 `vault:invalidServerUrl`，`CONFIG_SAVE_FAILED` 映射到 `settings:saveFailed`，`CONFIG_MIGRATION_FAILED` 映射到 `errors:internalError`。
- `SUGGESTION_I18N_MAP` 把 17 个 suggestion 键映射到 `errors:suggestion.*`。
- `formatError` 生成 `{title, description, suggestion?}`：`title` 取错误码译文；`description` 默认取 `message`，`VAULT_TWO_FACTOR_REQUIRED` 用 `context.providers[].name` 逗号拼接替换，`VAULT_SERVER_UNCONFIGURED` 追加含 `url` 的说明，`VAULT_SERVER_UNREACHABLE` 追加 `url` 与本地化后的 `reason`（`serverReason` 把未知值归一为 `unknown`），`VAULT_SERVER_TLS_REJECTED` 与 `VAULT_CLOCK_SKEW` 追加对应说明（时钟取绝对值秒数），`VAULT_CLI_NOT_FOUND` 在 `message` 后追加搜索路径（`vault:cliNotFoundPaths`）；`suggestion` 仅在映射命中时给出。
- `useErrorHandler` 用 sonner toast 展示 `formatError` 的结果，开发模式额外 `console.error`。

## 错误呈现规则

- 每个新失败模式都要有独立的 `AppError` 变体、SCREAMING_SNAKE 错误码、suggestion 键以及 `src/locales/{en,zh}/vault.json` / `errors.json` 中的中英文案；不得扩大 `VAULT_CLI_ERROR` 的语义来兜底。
- 按稳定结构分类：信封 `errorCode`、`FetchError: request to <url> failed, reason: <node code>`、带引号的服务器时间；绝不按本地化文案匹配，CLI 原文不进入 `AppError` context 或日志。
- 传输失败映射为 `VaultServerUnreachable { url, reason }`，证书失败为 `VaultServerTlsRejected { url }`，TOTP 被拒且服务器时钟偏移超过阈值时为 `VaultClockSkew { skew_seconds }`。
- npm shim 与官方 `bw.exe` 都是 Node 包：私有 CA 通过 `NODE_EXTRA_CA_CERTS` 注入（来自 `[vault] ca_cert_path` / `DESKWARDEN_CA_CERT`，在 `vault::cli::bw_command` 设置），绝不通过关闭校验实现。
