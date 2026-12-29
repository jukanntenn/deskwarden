# Autofill

`autofill/` 把用户名、密码或两者键入目标输入框。秘密由 Rust 通过 `bw get` 解析，WebView 只提供 `item_id` 与动作；取舍见 [decisions/sendinput-autofill.md](../decisions/sendinput-autofill.md)。

## 动作与序列

`AutofillAction`（serde snake_case）：`username`、`password`、`username_then_password`。`includes()` 返回需要解析的字段组合。

序列构建：

- `username` → 用户名。
- `password` → 密码。
- `username_then_password` → 用户名 + `\t` + 密码；`\t` 由注入器转成一次 Tab 键。

缺少所需字段时返回 `AutofillNoUsername { item_id }` 或 `AutofillNoPassword { item_id }`：解析阶段 CLI 报字段不存在先视为 `None`，到构建序列时再按动作报错。

## 注入流程

`inject_action(app, bw, item_id, action)` 计 `autofill_total` 并包住计时，结束后记录耗时与结果日志（失败时计 `autofill_failed`）。实际流程在 `inject_action_inner`：

1. 需要用户名时调用 `cli::get_username`（`bw get item`），需要密码时调用 `cli::get_password`（`bw get password`，结果包在 `Zeroizing` 中）；记录解析耗时。
2. 按要求构建键入序列。
3. 若 overlay 存在则先隐藏它；前端不负责隐藏，以保持解析期间进度条与错误提示可见。等待 50 ms 让前台交接稳定。
4. `restore_focus()` 把焦点切回召唤时记录的前台窗口。
5. `injector::type_text(&sequence)` 通过 `SendInput` 键入；记录注入耗时。
6. 对序列缓冲执行 `zeroize`（可能含密码），返回注入结果。

## 焦点恢复

`restore_focus` 取 `saved_hwnd::take_target()`（没有目标时直接返回成功）：

- 目标已是前台：直接返回。
- 否则用 `AttachThreadInput` 把当前线程输入队列挂到目标线程，`SetForegroundWindow` 与 `BringWindowToTop`，再解绑；等待 50 ms 后以 `GetForegroundWindow` 校验。
- 校验失败（窗口消失或跨 UIPI 边界）或取不到目标线程 id：返回 `AutofillInjectionBlocked`，不键入任何内容。

overlay 显示时抢走前台，会让裸 `SetForegroundWindow` 静默失效，这是必须先借用输入队列并校验的原因。

## SendInput 注入器

`injector.rs` 把字符串转成 `INPUT` 数组一次提交：非 `\t` 字符按 UTF-16 代码单元发 `KEYEVENTF_UNICODE`（代理对拆成两个单元），`\t` 发 Tab 虚拟键；每个按键含按下与抬起两个事件。Win32 调用由 `InputOps` trait 隔离（`mockall::automock` 生成测试 mock），生产实现是 `WinInputOps`。`SendInput` 返回值不足或调用失败返回 `AutofillInjectionBlocked`。单测用 `type_text_with(&mut impl InputOps, ...)` 校验键序列、代理对与失败映射；`sequence.rs` 校验动作的序列化与 `includes()`。

## 错误与指标

- 解析失败：CLI 层的 `VaultCliError`、`VaultItemNotFound` 等原样返回；缺字段映射为 `AutofillNoUsername` 或 `AutofillNoPassword`。
- 焦点或注入失败：`AutofillInjectionBlocked`（建议 `run_as_admin`）。
- `AUTOFILL_TARGET_FOCUS_LOST` 在错误契约中保留，但当前没有路径产生。
- 指标：`AUTOFILL_DURATION_MS` 累计每次 `inject_action` 的总耗时；成功与失败各记一条不含内容的日志。
