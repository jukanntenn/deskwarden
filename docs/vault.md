# Vault

`vault/` 封装 Bitwarden CLI：定位 `bw.exe`、构造命令、解析 `--response` 信封、维护进程内会话与摘要缓存、诊断运行环境，并向命令层提供 `vault_*` 命令。取舍见 [decision-spawn-cli-not-serve.md](decision-spawn-cli-not-serve.md)。

## 定位 `bw.exe`

`commands::vault::bw_path` 先看 managed config 的 `vault.bw_path`（仅当路径存在且为文件才生效），否则走 `cli::find_bw_program` 的固定顺序：

1. 环境变量 `DESKWARDEN_BW_PATH`（存在即用，否则记入 searched）。
2. `%LOCALAPPDATA%\Microsoft\WinGet\Links\bw.exe`。
3. `C:/Program Files\Bitwarden CLI\bw.exe`。
4. `C:/Program Files (x86)\Bitwarden CLI\bw.exe`。
5. `%APPDATA%\npm\bw.cmd`，其次 `%APPDATA%\npm\bw.exe`（不依赖 PATH，覆盖 GUI 进程 PATH 过期的情况）。
6. `PATH` 按 `PATHEXT` 扩展名查找。

全部失败返回 `VaultCliNotFound { searched_paths }`，前端在描述后追加搜索过的路径。

## 子进程不变量

每次操作新建短命 `bw.exe`。`run_bw_envelope` 统一设置 stdin 为 null、捕获 stdout/stderr，并把 stdout 解析为 `{success, data, message, errorCode}`。`bw_command` 固定附加：

- `--nointeraction --response`：非交互并返回结构化信封。
- 有会话时经 `BW_SESSION` 环境变量注入（`session::inject_env`），不使用 `--session` 参数。
- 配置了私有 CA 时设置 `NODE_EXTRA_CA_CERTS`（来自 `effective_ca_cert_path()`，在 `bw_command` 内读取当前 `ca_cert()`），不关闭 TLS 校验；`lib.rs` 启动时与 `config_reload` 时更新该路径。
- Windows 下 `CREATE_NO_WINDOW`，并调用 `ensure_node_on_path` 把当前 PATH 中 `node.exe` 所在目录以及 `C:/Program Files\nodejs`、`C:/Program Files (x86)\nodejs` 补进子进程 PATH，避免 npm 安装的 `bw.cmd` 因 GUI 进程 PATH 过期而找不到 node。
- 需要主密码的命令使用 `bw_command_with_password`：把密码写入子进程环境变量 `BW_PASSWORD` 并附加 `--passwordenv BW_PASSWORD`，不放在参数列表里；stdin 不是受支持的密码来源。

## 信封形状

`bw` 2026.7.0 的 `--response` 形状并不统一，`cli.rs` 按命令分别读取：

| 命令 | 读取位置 | 说明 |
| --- | --- | --- |
| `bw status` | `data.template`，缺失时退回 `data` | 取 `status`、`serverUrl`、`userEmail`；`status` 缺失按 `unauthenticated` |
| `bw login` | `data.raw` | 成功时即会话密钥；为空则回退调用 `unlock` 取回 |
| `bw unlock` | `data.raw` | 空值返回 `VaultAuthFailed` |
| `bw list items` | `data.data`（`data.object == "list"` 时），否则 `data` 本身 | 结果不是数组返回 `VaultListFailed` |
| `bw get password <id>` | `data.data`（`StringResponse`），或 `data` 本身为字符串 | 空值返回 `AutofillNoPassword`；取不到字符串返回 `VaultItemNotFound` |
| `bw get item <id>` | `data.login.username` | 缺失或空返回 `AutofillNoUsername` |

## 失败分类

`run_bw` 在 `success:false` 时调用 `classify_failure(error_code, message)`：`errorCode == 6` 作为旧版 CLI 的 2FA 兼容分支；随后先把 `FetchError: request to <url> failed, reason: <node error>` 归类为传输错误，再按消息归类。原始 `message` 不进入任何 `AppError` 字段或日志。

| 匹配规则 | 结果 |
| --- | --- |
| `FetchError` 且 reason 含证书/TLS 关键字（`certificate`、`self signed`、`unable_to_verify`、`handshake` 等） | `VaultServerTlsRejected { url }` |
| `FetchError` 且 reason 含 `econnrefused` / 超时或不可达 / DNS / reset 关键字 | `VaultServerUnreachable { url, reason: refused\|timeout\|dns\|reset\|network }` |
| 精确 `code is required.` 或 `login failed. no provider selected.` | `VaultTwoFactorRequired`（仅 TOTP provider） |
| 精确 `login failed.` | `VaultTwoFactorInvalid` |
| 前缀 `invalid totp code`、`token is invalid`、`token has expired`、`no token available`、`two-step token is invalid` | `VaultTwoFactorInvalid`；若文案带 `server time: <UTC>` 且与本机相差 ≥ 30 s，则 `VaultClockSkew { skew_seconds }` |
| 包含 `username or password` | `VaultAuthFailed` |
| 包含 `not logged in` 或 `you are not logged in` | `VaultSessionInvalid` |
| 包含 `locked` | `VaultLocked` |
| 包含 `logout required before server config update` | `VaultServerChangeNeedsLogout` |
| 其余，或 stdout 不是合法 JSON、进程无法启动 | `VaultCliError` |

传输错误里的 URL 只保留 `scheme://host[:port]` 作为 `url`。`refine_login_error` 还会把"profile 未登录且未配置服务器时的 `VaultAuthFailed`"改写为 `VaultServerUnconfigured { url: <Bitwarden 云默认地址> }`，让登录页引导用户选择服务器，而不是提示密码错误。

## 登录与两步验证

`cli::login` 执行 `bw login <email> --passwordenv BW_PASSWORD [--method <m>] [--code <c>]`，返回 `LoginOutcome`（serde 以 `status` 为标签、camelCase）：

- `{"status":"loggedIn"}`：已取得会话密钥并写入 `session`。
- `{"status":"twoFactorCodeSent","method":1}`：CLI 已向账号邮箱发出验证码，登录仍需用户输入验证码。仅在 `method = 1`、未带 `code`、且 CLI 回复 `code is required.` 时产生。

两步验证规则：

- 客户端固定提供 4 种 provider：0 Authenticator、1 Email、2 Duo、3 YubiKey。CLI 不返回账号实际启用的列表，由服务端裁决；WebAuthn（7）需要交互式浏览器流程，不在 `--nointeraction` 能力内，不提供。
- 回复 `Code is required.`：带 `method=1` 且无 `code` 时返回 `TwoFactorCodeSent`；否则返回 `VaultTwoFactorRequired { providers: 上述四种 }`。
- 回复 `Login failed. No provider selected.`：带了 `method` 返回 `VaultTwoFactorMethodUnavailable { method }`；未带返回 `VaultTwoFactorRequired`。
- 回复 `Invalid two factor provider`：返回 `VaultTwoFactorMethodUnavailable { method }`（未带 method 时记 0）。
- CLI 已为同一账号登录时回复 `You are already logged in as <email>.`：邮箱匹配则用同一主密码走 `unlock` 并视为 `LoggedIn`；邮箱不同返回 `VaultAuthFailed`。

`vault_login` 成功后刷新缓存、发射 `vault:state-changed(unlocked)` 并启动后台刷新任务。

## 环境诊断与服务器配置

`vault_diagnose` 返回 `VaultDiagnostics`，供登录页环境检查与设置页诊断面板使用；它不读取 vault 内容，也不携带凭据：

- `cli`：`found`、`path`、`kind`（`official`/`winget`/`choco`/`npm`/`scoop`/`unknown`）、`version`、`nodeOnPath`、`installTools { node, npm, winget, choco }`、`searchedPaths`。
- `status` 与 `statusError`：最近一次 `bw status` 的结果或失败错误码。
- `server`：`configured`（profile 是否写入过服务器；否则 CLI 用 `https://vault.bitwarden.com` 默认云）、`url`、`reachable`、`latencyMs`、`httpStatus`、`issue`（`refused`/`timeout`/`dns`/`tls`/`unknown`；连接被重置也归入 `refused`）、`tlsTrusted`、`clockSkewSeconds`（服务器 `Date` 减本机时钟，秒）。
- `caCert`：当前生效的 CA 路径。

探测只请求 `<server>/api/config`（Bitwarden 云与 Vaultwarden 都提供），TLS 校验使用系统证书库加配置的 CA。

`vault_set_server(url)` 用与 `vault_probe_server` 相同的规则规范化 URL：只接受 `http`/`https` 且有主机，去掉路径、查询、片段与尾部斜杠；随后执行 `bw config server <url>`（写入 CLI profile 的 `data.json`，不是 Deskwarden 配置），返回切换后的 `VaultStatus`。账号仍处于登录态时 CLI 拒绝切换，映射为 `VaultServerChangeNeedsLogout`。`vault_probe_server(url)` 不保存，只返回 `ServerProbe { reachable, latencyMs, httpStatus, issue, tlsTrusted, clockSkewSeconds }`，供服务器编辑器边输入边探测。

## 会话与缓存

`vault::session` 用 `OnceCell<Mutex<Option<SecretBytes>>>` 保存会话密钥：`set` 写入、`expose` 返回临时明文（`Zeroizing`）、`is_set` 查询、`clear` 清空、`inject_env` 在子进程上设置 `BW_SESSION`。密钥只存在于当前进程内存，不落盘。

`vault::cache`：

- `DEFAULT_TTL = 300s` 为代码常量；配置项 `vault.list_cache_ttl_seconds` 当前未被读取。
- `get` 命中即返回条目，不论是否过期；`is_fresh` 判断 `last_synced_at` 是否在 TTL 内；`clear` 同时清空条目与时间戳，由 lock/logout/sync 及托盘锁定/登出调用。
- `refresh` 用进程级异步互斥串行化；先 `bw sync`（失败只记 warn，继续用本地数据），再 `list_items` 并转为 `CipherSummary`。转换时对 cipher 的 `password`、`totp`、`notes` 做 zeroize，只保留摘要字段。
- `claim_refresher_slot` 保证后台刷新任务每进程最多启动一次。

`spawn_refresher` 每 60 s 醒一次：无会话跳过、缓存未过期跳过、否则刷新。`vault_list_items` 无会话直接返回空数组；缓存命中时计 `vault_list_cache_hits` 并记录耗时，过期则另起后台刷新并立即返回旧列表；缓存未命中时同步刷新（可能阻塞数秒）。

## Vault 命令

| 命令 | 行为 |
| --- | --- |
| `vault_status` | `bw status`，返回 `{state, server_url, user_email}` |
| `vault_diagnose` | 汇总 CLI、status 与服务器诊断（见上节） |
| `vault_set_server(url)` | 规范化并 `bw config server` 写入服务器，返回新 `VaultStatus`；已登录时拒绝 |
| `vault_probe_server(url)` | 探测候选 URL 的 `/api/config`，不保存 |
| `vault_login(email, password, method?, code?)` | 登录或应答两步验证；成功后预热缓存、发射 `unlocked`、启动后台刷新；返回 `LoginOutcome` |
| `vault_unlock(password)` | `bw unlock` 取会话；先预热缓存再发射 `unlocked` 并启动后台刷新 |
| `vault_lock` | `bw lock` 成功后清缓存、发射 `locked` |
| `vault_logout` | `bw logout` 成功后清缓存、发射 `unauthenticated` |
| `vault_sync` | 清缓存后同步刷新并返回摘要 |
| `vault_list_items` | 返回 `CipherSummary[]`，缓存语义见上节 |

不提供 `vault_get_password`：密码只经 `autofill_inject` 在 Rust 内使用（见 [autofill.md](autofill.md)）。

## 数据模型

- `VaultState`：`unauthenticated` / `locked` / `unlocked`（serde 小写），由 `bw status` 的 `status` 字符串解析。
- `VaultStatus`：`state`、`server_url`、`user_email`；后两者缺失时省略为 `None`。
- `CipherSummary`：`id`、`name`、`username`、`uris`、`cipher_type`、`favorite`、`folder_id`。`uris` 取自 `login.uris[].uri`，供前端过滤。
- `CipherResponse`、`LoginResponse`、`LoginUriResponse`、`FieldResponse` 只用于解析 `bw list items` 与 `bw get item`；`FieldType` 映射 2 = Boolean、3 = Linked，其余按文本。
- `TwoFactorProvider { method: u8, name: String }` 随 `VaultTwoFactorRequired` 的 context 下发。
- `VaultDiagnostics`、`CliDiagnosis`、`ServerDiagnosis`、`ServerProbe`、`InstallTools`（serde camelCase）只用于诊断与服务器面板，字段见上节。

缓存与登录/解锁的取舍见 [decision-spawn-cli-not-serve.md](decision-spawn-cli-not-serve.md)。
