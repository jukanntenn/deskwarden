# 配置

配置分两层：TOML 静态配置由 Rust 启动时读取并校验；动态偏好写入 `tauri-plugin-store` 的 JSON 文件，前端经 `settings_*` 命令读写。两层都不保存秘密（会话密钥只在内存，见 [security.md](security.md)）。未接线字段的取舍见 [decision-deferred-settings.md](decision-deferred-settings.md)。

## TOML 静态配置

位置为 `dirs::config_dir()/deskwarden/deskwarden.toml`（Windows 通常为 `%APPDATA%\deskwarden\deskwarden.toml`）。`DeskwardenConfig::load` 在文件不存在时写出默认文件；解析失败映射为 `ConfigMigrationFailed { version: 0 }`；加载后依次迁移与校验。

| 段 | 字段 | 默认值 | 运行时消费 |
| --- | --- | --- | --- |
| `meta` | `config_version` | `1` | 迁移读取 |
| `meta` | `created_at` / `last_modified` | 当天日期 | `save` 刷新 `last_modified` |
| `vault` | `bw_path` | `""` | `bw_path` 解析时优先（仅当指向存在的文件） |
| `vault` | `ca_cert_path` | `""` | 额外根 CA 的 PEM 路径：`DESKWARDEN_CA_CERT` 环境变量优先，相对路径相对配置文件目录；经 `NODE_EXTRA_CA_CERTS` 注入每次 `bw` 调用与诊断/服务器探测，见 [vault.md](vault.md) |
| `vault` | `list_cache_ttl_seconds` | `300` | 未读取（缓存 TTL 为代码常量 300 s） |
| `security` | `default_auto_lock` | `"on_app_exit"` | 未读取（无自动锁定逻辑） |
| `telemetry` | `log_level` | `"info"` | `init_logging` 使用；`RUST_LOG` 存在时被覆盖 |
| `telemetry` | `log_dir` | `"logs"` | 相对 `data_local_dir()/deskwarden/` 解析 |
| `telemetry` | `log_retention_days` | `30` | 启动清理使用 |
| `updater` | `enabled` | `true` | 未读取（更新检查总在主窗口挂载时执行一次） |
| `updater` | `check_interval_hours` | `24` | 未读取（无定时检查） |
| `updater` | `endpoint` | `""` | 未读取（端点来自 `tauri.conf.json`） |

- `validate()` 只记 warn，不拒绝也不修改内存值：`log_level` 不在允许集合时告警并声明回退 `info`；`list_cache_ttl_seconds == 0` 告警；`default_auto_lock` 不在允许集合时告警并声明按 `on_app_exit` 处理。实现上非法的 `log_level` 仍留在结构体里，但日志过滤器会退回自身默认值。
- 日志目录绝对路径为 `dirs::data_local_dir()/deskwarden/<log_dir>`（Windows 通常为 `%LOCALAPPDATA%\deskwarden\logs`）；配置放在漫游目录，日志放在本地目录。
- `save()` 写临时文件（`deskwarden.toml.tmp`）后重命名替换，并刷新 `last_modified`。
- 迁移（`migration.rs`）：`config_version` 为 0 时只把版本提到 1；未知版本记 warn 并重置为默认配置。
- `config_reload` 重新 `load` 并替换 managed state，同时把新的 CA 路径交给 `vault::cli::set_ca_cert`；不触碰 store。

## 动态偏好（store）

文件名 `deskwarden-settings.json`，由 `tauri-plugin-store` 放在应用配置目录。`Settings` 全字段 `Option`，`settings_update` 只写入提供的键；写入前校验 theme/language/auto_lock/autofill_default_action，非法值返回 `ConfigInvalidHotkey { hotkey: "<key>=<value>" }`（复用该错误码），热键额外要求能解析为 `Shortcut`。校验通过后写 store 并 `save()`；若本次改了热键则立即重新注册，失败只记 warn，不回滚已保存值。

| 键 | 允许值 | 读取方 |
| --- | --- | --- |
| `theme` | `light` / `dark` / `system` | `ThemeProvider` 启动时读取并应用 `.dark` 类与 `color-scheme`；`system` 跟随 OS 并监听其变化；主窗口头部的主题下拉调用 `settings_update` 写入（乐观更新，失败回滚并 toast） |
| `language` | `en` / `zh` | 主窗口 `App` 与 overlay 挂载时读取并调用 `setLanguage`；主窗口头部的语言下拉写入此键；`setLanguage` 另写 localStorage 供下次启动首屏使用 |
| `hotkey` | 可解析的快捷键字符串 | 启动注册、`settings_get` 回显与重注册 |
| `autofill_default_action` | `username` / `password` / `username_then_password` | 仅设置页回显与保存；overlay 键位固定映射，不读取此键 |
| `auto_lock` | `on_app_exit` / `on_idle` / `never` | 仅设置页回显与保存；无自动锁定实现 |
| `last_email` | 任意字符串 | 登录成功后前端写入；主窗口启动时读取并预填登录邮箱 |
| `overlay_width` / `overlay_height` | 正整数（数字或字符串） | `overlay::overlay_size` 召唤时读取 |

`settings_get` 的 `hotkey` 始终返回实际生效值（`effective_hotkey`：store 值，缺失时 `Ctrl+Alt+\`）；其余键按 store 原样返回，缺失为 `null`。

## 两层关系

TOML 只由 Rust 读取；store 同时被 Rust（热键、overlay 尺寸）与前端（主题、语言、设置页、登录邮箱预填）访问。上表标注“未读取/仅回显”的字段已经声明并校验，当前行为由固定实现决定。服务器地址不在这两层，而由 `bw config server` 写入 CLI profile，见 [vault.md](vault.md)。
