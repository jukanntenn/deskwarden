# 安全

本页描述秘密在内存中的形态、进程与 WebView 边界，以及当前接受的残余风险。会话不落盘的取舍见 [decision-memory-only-session.md](decision-memory-only-session.md)。

## 内存中的秘密

`secrets::secret` 提供 `SecretString` 与 `SecretBytes`：明文按“8 字节小端长度头 + 数据 + 零填充”打包到 16 字节（`CRYPTPROTECTMEMORY_BLOCK_SIZE`）的倍数，原地用 `CryptProtectMemory` 加 `CRYPTPROTECTMEMORY_SAME_PROCESS` 加密；结构体只保存密文。`expose()` 解密并返回 `Zeroizing<T>`，明文只在调用作用域内短暂存在；`Drop` 对密文缓冲 zeroize。`secrets::zero` 重导出 `Zeroizing` 并提供 `wipe`。

明文出现的位置与寿命：

| 秘密 | 所在位置 | 清理 |
| --- | --- | --- |
| 会话密钥 | `vault::session` 的 `SecretBytes` | 锁定、登出时清除；进程退出随内存销毁 |
| 主密码 | `commands::vault` 内的 `Zeroizing<String>`；子进程环境变量 `BW_PASSWORD`（`--passwordenv`） | 作用域结束 zeroize；子进程退出回收环境 |
| 条目密码 | `bw get password` 返回的 `Zeroizing<String>`；`autofill` 的序列缓冲 | 注入后 zeroize；序列缓冲显式 `zeroize` |
| 摘要缓存中的敏感字段 | 仅在 `into_summary` 期间存在于 `CipherResponse` | 转换后对 `password`、`totp`、`notes` zeroize，缓存只保存 `CipherSummary` |

## 进程加固

`hardening::init` 只在 Cargo feature `hardening`（依赖 `secmem-proc`）启用时调用 `harden_process()`，默认关闭；关闭时启动只记一条日志。原因与代价见决策记录。

## WebView 与权限边界

- 主密码与条目密码从不进入 WebView：前端只持有 `CipherSummary`，填充只发送 `item_id` 与 `action`。
- CSP（`tauri.conf.json`）：`default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self'; img-src 'self' data:`。
- capabilities 按窗口拆分：`main.json` 允许 core 默认、窗口 show/set-focus/hide、store/autostart/updater/global-shortcut 默认权限；`overlay.json` 只允许 core 默认、窗口 hide、事件默认与 store 默认权限。
- 后端不监听任何端口，Bitwarden 通信全部由子进程发起；环境诊断只探测 `<server>/api/config`，不携带凭据，见 [vault.md](vault.md)。
- 私有 CA 只通过 `NODE_EXTRA_CA_CERTS` 注入 `bw` 子进程与诊断探测（`[vault] ca_cert_path` / `DESKWARDEN_CA_CERT`），不关闭 TLS 校验。
- 错误对象不携带秘密：`message` 来自静态文案，`context` 只放 provider、item id、URL、归类后的原因标签、时钟偏移等非秘密字段；CLI 原始消息不复制进错误或日志（见 [errors.md](errors.md)）。
- 日志：文件层 `RedactingJsonLayer` 把事件与 span 字段都交给 `RedactingVisit` 脱敏；stdout 层用 `RedactingFields`；自由文本（CLI 消息、stderr）先经 `sanitize_text`（邮箱掩码、长 blob 替换、截断），见 [telemetry.md](telemetry.md)。

## 残余风险与当前不做的防护

- 不做 Windows 代码签名，安装时 SmartScreen 可能警告；`RELEASE.md` 预留了证书 secrets。
- 没有自动锁定计时器：会话在显式锁定、登出或进程退出前一直有效；`auto_lock` 设置只持久化不驱动行为（见 [config.md](config.md)）。
- 不做剪贴板填充与 TOTP 填充，避免秘密进入剪贴板历史或扩大泄露面。
- 目标窗口以管理员权限运行时，跨 UIPI 边界的注入会被 Win32 拒绝，应用在注入前通过完整性级别预检返回 `AutofillInjectionBlocked`，而非静默失败。
- 子进程继承当前用户环境，`BW_SESSION`、`BW_PASSWORD` 与 `NODE_EXTRA_CA_CERTS` 对该子进程可见；它们不写入磁盘，但能以同一用户身份调试目标进程的攻击者可读取进程内存。
- `CryptProtectMemory` 使用 `SAME_PROCESS`：密文不能跨进程解密，但不防御同一进程内被注入或调试的代码。
