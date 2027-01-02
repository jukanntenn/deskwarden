# 术语

| 术语 | 含义 |
| --- | --- |
| Vault | Bitwarden 账户中的加密条目集合，由 Bitwarden 服务端与 CLI 管理 |
| Cipher（条目） | vault 中的单条记录（登录、笔记、卡片等）；填充只处理登录条目 |
| CipherSummary | 供前端列表与过滤使用的条目摘要：`id`、`name`、`username`、`uris`、`cipher_type`、`favorite`、`folder_id`；不含密码、TOTP、备注 |
| 主密码 | 解锁 vault 的用户口令，只经 `BW_PASSWORD` 环境变量传给 `bw.exe` |
| 会话密钥 | `bw unlock`/`bw login` 返回的令牌，经 `BW_SESSION` 传给后续 `bw` 调用；只保存在本进程内存 |
| VaultState | `unauthenticated`（未登录）、`locked`（已登录但锁定）、`unlocked`（已解锁，进程持有会话） |
| bw envelope | `bw --response` 的 JSON 输出 `{success, data, message, errorCode}` |
| Overlay | 光标或输入框附近的填充菜单窗口 |
| Summon | 通过全局快捷键、托盘或命令显示 overlay 的动作 |
| Caret anchor | 弹窗锚点：目标输入框的光标位置；级联 UIA → 线程光标矩形 → 鼠标位置 |
| Work area | 显示器去掉任务栏后的可用矩形，物理像素 |
| Summon grace | 显示后 1000 ms 的窗口期，期间忽略失焦事件并延迟校验焦点 |
| Autofill action | 一次填充动作：`username`、`password`、`username_then_password` |
| Sequence | 要键入的字符串；`username_then_password` 以 `\t` 分隔，注入器转为 Tab 键 |
| Injection | 通过 Win32 `SendInput` 把序列作为键盘事件发往当前前台窗口 |
| Saved target | 召唤时记录的前台窗口句柄，填充前用于恢复焦点并做完整性预检 |
| Environment diagnosis | `vault_diagnose` 生成的报告：CLI 路径/版本/安装渠道、可用安装工具、服务器可达性/TLS 信任/时钟偏移 |
| Server probe | `vault_probe_server` 对候选 URL 的 `/api/config` 做的无凭据探测，不保存服务器 |
| Server profile | Bitwarden CLI 的本地配置（`bw config server` 写入），保存当前服务器地址 |
| Private CA bundle | `[vault] ca_cert_path` 或 `DESKWARDEN_CA_CERT` 指定的 PEM，经 `NODE_EXTRA_CA_CERTS` 注入 `bw` 与诊断探测 |
| Store | `tauri-plugin-store` 的 JSON 动态偏好文件 `deskwarden-settings.json` |
| TOML 配置 | `deskwarden.toml` 静态配置，启动时加载，可 `config_reload` |
| Refresher | 每 60 s 检查缓存、必要时同步并重新列条目的后台任务，进程内单实例 |
| Stale-while-revalidate | 命中缓存立即返回（即使过期），过期时后台刷新 |
| Operation (`op`) | `run_command` 为一次命令/快捷键操作分配的进程内单调 id，同一链路日志共享它 |
| Redaction | 日志脱敏：`SENSITIVE` 字段名匹配的值写成 `[REDACTED]`，自由文本经 `sanitize_text` 掩码/截断 |
