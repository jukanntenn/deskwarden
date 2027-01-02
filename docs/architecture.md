# 架构

改 `src-tauri/` 或跨窗口行为前先读本页；领域细节见 [README.md](README.md) 的文档地图，取舍见各 `decision-*.md`。

## 组成

单个 Tauri 2 进程，Rust 后端加一个 Vite 构建产物里的两套前端入口。所有 Bitwarden 访问都由短生命周期 `bw.exe` 子进程完成：应用自身不实现加密与同步，不监听本地端口，不保留常驻 CLI 服务。

| 模块 | 职责 |
| --- | --- |
| `src-tauri/src/vault/` | `bw.exe` 定位与调用（`cli.rs`）、环境诊断与服务探测（`diagnose.rs`）、会话密钥（`session.rs`）、密文模型与摘要（`models.rs`）、列表缓存与后台刷新（`cache.rs`） |
| `src-tauri/src/secrets/` | `SecretString`/`SecretBytes`（DPAPI `CryptProtectMemory`）与 zeroize 辅助 |
| `src-tauri/src/autofill/` | 焦点恢复、填充序列、Win32 `SendInput` 注入、目标窗口句柄记录 |
| `src-tauri/src/overlay/` | overlay 召唤/隐藏/切换、光标锚点级联（`caret.rs`）、纯定位函数（`position.rs`） |
| `src-tauri/src/hotkey/` | 全局快捷键注册与重注册 |
| `src-tauri/src/tray/` | 托盘图标与中英文菜单 |
| `src-tauri/src/config/` | TOML 配置模型、加载/保存/校验、版本迁移 |
| `src-tauri/src/telemetry/` | 双层日志（stdout + 自写 JSON 层）、字段脱敏、命令级诊断插桩（`diagnostics.rs`）、原子计数指标、过期日志清理 |
| `src-tauri/src/commands/` | 20 个 Tauri 命令的薄封装与事件发射 |
| `src-tauri/src/error.rs` | 统一 `AppError`/`AppResult` 与手写序列化 |
| `src-tauri/src/i18n.rs` | 后端托盘/错误文案表与系统语言解析 |
| `src-tauri/src/win.rs` | 在 `windows` 0.61（tauri 链接）与 0.62（本 crate 直接依赖）之间转换 HWND，以及进程完整性级别查询 |
| `src/` | React 19 前端：`app/` 主窗口、`overlay/` 填充菜单、`lib/` 状态、主题、诊断与 invoke 边界、`locales/` 文案 |

## 启动序列

`lib.rs` 的 `run()` 先注册 global-shortcut、store、autostart、updater 四个插件，`.setup()` 内按顺序执行：

1. `DeskwardenConfig::load()`：读取、迁移、校验 TOML；解析日志目录与私有 CA 路径，并把 CA 交给 `vault::cli::set_ca_cert`（`config_reload` 会重新设置）。
2. 创建日志目录，`telemetry::init_logging`，记一条 `app.start`（版本、pid、日志目录、配置路径、会话是否存在），随后 `cleanup::run` 清理过期日志。
3. `hardening::init()`：`hardening` feature 关闭时只记一条日志。
4. 把配置放入 managed state（`Mutex<DeskwardenConfig>`）。
5. 从 store 读快捷键（默认 `Ctrl+Alt+\`）并注册，失败只记 warn。
6. 构建托盘，失败只记 warn。
7. 后台探测 `bw status`：已是 `unlocked` 则预热缓存并启动刷新任务。

主窗口的 `CloseRequested` 被拦截为隐藏，进程由托盘保活；退出由托盘菜单的 quit 触发。

## 窗口模型

两个窗口共用 `index.html`，由 `location.hash` 分流：`#overlay` 加载 `OverlayApp`，其余加载 `App`；前端初始化 i18n 后才渲染，两个入口都被 `ThemeProvider` 与 `QueryClientProvider` 包裹。

| 窗口 | label | 几何与属性 | 行为 |
| --- | --- | --- | --- |
| 主窗口 | `main` | 700×520，初始隐藏、有边框、居中 | 登录/解锁/设置；关闭即隐藏 |
| overlay | `overlay` | 420×400（store 可覆盖）、透明、无阴影、置顶、不占任务栏、URL `index.html#overlay` | 召唤时由 Rust 设置尺寸与位置；失焦隐藏 |

overlay 显示与隐藏只复用同一窗口，不销毁重建。失焦策略：召唤后 1000 ms 宽限期内忽略 `Focused(false)`，宽限期结束时再校验前台是否确为 overlay，不是则隐藏；宽限期外立即隐藏。详见 [overlay.md](overlay.md)。

## 命令与事件边界

前端只通过 `src/lib/settings.ts` 的封装调用 20 个命令，全部返回 `AppResult`（见 [errors.md](errors.md)）：

| 域 | 命令 |
| --- | --- |
| vault | `vault_status`、`vault_diagnose`、`vault_set_server`、`vault_probe_server`、`vault_login`、`vault_unlock`、`vault_lock`、`vault_logout`、`vault_sync`、`vault_list_items` |
| overlay | `overlay_summon`、`overlay_hide` |
| autofill | `autofill_inject` |
| settings / config | `settings_get`、`settings_update`、`config_reload` |
| updater | `updater_check`、`updater_install`、`updater_relaunch`、`app_version` |

事件（Rust → 前端）：

- `vault:state-changed`：载荷为小写 `VaultState` 字符串（`unauthenticated`/`locked`/`unlocked`）；登录、解锁、锁定、登出及托盘操作后发射。
- `overlay:opened`：载荷 `{direction: "up" | "down"}`；overlay 每次显示后发射，前端据此重置查询、选区、焦点并重新拉取列表。

## 状态与数据流

- 会话密钥只存在于 Rust 进程内（`vault::session`）：登录/解锁成功写入，锁定、登出或 CLI 报未登录时清除。前端拿不到会话密钥，也拿不到密码。
- 登录/解锁成功后先把摘要缓存预热完，再发 `unlocked`，避免首次召唤付冷启动成本（`bw` 各命令实测 3–6 s）。预热失败只记 warn，不阻断状态切换。
- 列表缓存采用 stale-while-revalidate：命中即返回（即使过期），过期时后台刷新；后台刷新任务每 60 s 检查一次，仅在持有会话且缓存过期时刷新，进程内单实例。见 [vault.md](vault.md)。
- 填充路径不经过前端取值：`autofill_inject(item_id, action)` 由 Rust 用 `bw get` 取用户名/密码，在进程内完成还原焦点与键入。见 [autofill.md](autofill.md)。
- 配置分两层：TOML 静态配置（启动时加载，可 `config_reload`）与 store 动态偏好（`settings_*` 命令）；见 [config.md](config.md)。
- 服务器地址写在 CLI profile（`bw config server`），由 `vault_set_server` 校验并写入；`vault_diagnose`/`vault_probe_server` 只探测 `<server>/api/config`，不携带凭据。未配置服务器的登录失败会被细化为 `VAULT_SERVER_UNCONFIGURED`，引导选择服务器。见 [vault.md](vault.md)。

## 扩展点与测试缝

- `vault/cli.rs` 是唯一与 `bw` 对话的地方，命令层不直接拼参数。
- `vault/diagnose.rs` 是唯一做网络探测与服务事实收集的地方，独立于 vault 状态。
- `autofill/injector.rs` 用 `InputOps` trait 隔离 Win32 调用，单测注入 mock。
- `overlay/position.rs` 的 `compute_popup_position_detailed` 是纯函数，几何逻辑不依赖窗口。
- `commands::vault::bw_path` 是 CLI 路径的唯一解析入口（配置覆盖优先，其次自动探测），overlay、autofill 与诊断共享。
- 前端 `lib/settings.ts` 是唯一 invoke 封装点，组件不直接调用 Tauri API。
