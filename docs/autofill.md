# Autofill

`autofill/` 把用户名、密码或两者键入目标输入框。秘密由 Rust 通过 `bw get` 解析，WebView 只提供 `item_id` 与动作；取舍见 [decision-sendinput-autofill.md](decision-sendinput-autofill.md)。

## 动作与序列

`AutofillAction`（serde snake_case）：`username`、`password`、`username_then_password`。`includes()` 返回需要解析的字段组合。

序列构建：

- `username` → 用户名。
- `password` → 密码。
- `username_then_password` → 用户名 + `\t` + 密码；`\t` 由注入器转成一次 Tab 键。

缺少所需字段时返回 `AutofillNoUsername { item_id }` 或 `AutofillNoPassword { item_id }`：解析阶段 CLI 报字段不存在先视为 `None`，到构建序列时再按动作报错。

## 注入流程

`inject_action(app, bw, item_id, action)` 先以 `AtomicBool` `INJECT_IN_FLIGHT` 做进程内单飞闩锁：已有注入进行中时记 warn 并直接返回 `Ok(())`，不排队也不重复键入；守卫对象在函数退出（含取消）时释放闩锁。随后计 `autofill_total` 并计时，结束后记录耗时与结果日志（失败时计 `autofill_failed`）。实际流程在 `inject_action_inner`：

1. 预检保存的目标窗口（`saved_hwnd::peek_target`）：窗口不存在，或目标进程完整性级别高于本进程（UIPI 会静默丢弃 `SendInput`）时，立即返回 `AutofillInjectionBlocked`，不消耗 `bw` 调用，也不隐藏 overlay，让错误提示可读。
2. 需要用户名时调用 `cli::get_username`（`bw get item`），需要密码时调用 `cli::get_password`（`bw get password`，结果包在 `Zeroizing` 中）；记录解析耗时与 `autofill.resolve`（只记字段是否存在，不记值）。
3. 按要求构建键入序列。
4. 若 overlay 存在则先隐藏它；前端不负责隐藏，以保持解析期间进度条与错误提示可见。等待 50 ms 让前台交接稳定。
5. `restore_focus()` 把焦点切回召唤时记录的前台窗口（`saved_hwnd::take_target`）。
6. `injector::type_text(&sequence)` 通过 `SendInput` 键入；记录注入耗时。
7. 对序列缓冲执行 `zeroize`（可能含密码），返回注入结果。

## 焦点恢复

`restore_focus` 取 `saved_hwnd::take_target()`（没有目标时直接返回成功），再调用 `restore_focus_to`：

- 循环请求前台：若 `GetForegroundWindow()` 已是目标则进入校验；否则用 `AttachThreadInput` 挂上当前前台线程，`SetForegroundWindow`（失败时退回 `SwitchToThisWindow`）与 `BringWindowToTop`，解绑后等待 25 ms 复查；总时限 500 ms。
- 到时前台仍不是目标，返回 `AutofillInjectionBlocked`。
- 到达目标后再等待 60 ms 让 WinUI/XAML 等框架完成内部焦点切换，并再次确认前台仍是目标；若被抢走同样返回 `AutofillInjectionBlocked`，不键入任何内容。

overlay 显示时抢走前台，会让裸 `SetForegroundWindow` 静默失效；UIPI 跨完整性级别或目标窗口消失时前台切换无法确认，因此注入前必须预检并在切换后双向校验。

## SendInput 注入器

`injector.rs` 把字符串转成 `INPUT` 数组一次提交：非 `\t` 字符按 UTF-16 代码单元发 `KEYEVENTF_UNICODE`（代理对拆成两个单元），`\t` 发 Tab 虚拟键；每个按键含按下与抬起两个事件。Win32 调用由 `InputOps` trait 隔离（`mockall::automock` 生成测试 mock），生产实现是 `WinInputOps`。`SendInput` 返回值不足或调用失败返回 `AutofillInjectionBlocked`。单测用 `type_text_with(&mut impl InputOps, ...)` 校验键序列、代理对与失败映射；`sequence.rs` 校验动作的序列化与 `includes()`。

## 错误与指标

- 解析失败：CLI 层的 `VaultCliError`、`VaultItemNotFound` 等原样返回；缺字段映射为 `AutofillNoUsername` 或 `AutofillNoPassword`。
- 预检、焦点或注入失败：`AutofillInjectionBlocked`（建议 `run_as_admin` 或 `retry`）。
- `AUTOFILL_TARGET_FOCUS_LOST` 在错误契约中保留，但当前没有路径产生。
- 指标：`AUTOFILL_DURATION_MS` 累计每次 `inject_action` 的总耗时；成功记 `autofill.finish outcome=ok`，失败记 `autofill.finish outcome=error`（含错误码、动作、item id、耗时），均不含秘密。
