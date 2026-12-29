# 焦点恢复加 SendInput 键入

Status: implemented

## Problem

填充菜单需要把用户名与/或密码写入用户触发菜单前的目标输入框。可选方式是模拟键盘、写剪贴板、或通过 UI Automation 直接写控件值；overlay 显示时会抢走前台，而 Windows 限制非前台线程调用 `SetForegroundWindow`。

## Decision

召唤时记录前台窗口句柄（`saved_hwnd`）。填充时在 Rust 内用 `bw get` 取秘密，先隐藏 overlay，再通过 `AttachThreadInput` 借用前台线程的输入队列切回目标窗口并等待 50 ms 校验；校验通过后用 `SendInput` 发送 UTF-16 Unicode 键盘事件（序列中的 `\t` 转为 Tab 虚拟键），最后 zeroize 序列缓冲。焦点无法验证时返回 `AUTOFILL_INJECTION_BLOCKED`，不键入任何内容。

## Alternatives considered

- 剪贴板粘贴：秘密进入系统剪贴板及其历史，其他进程可读，还需要额外的恢复与清空逻辑。
- UI Automation `ValuePattern`：受目标控件类型限制，部分应用不支持，且绕过键盘布局与输入法语义。
- 第三方输入模拟库（如 `enigo`）：额外抽象层降低对按键事件的控制力，直接调用 `SendInput` 与官方自动填充机制一致。

## Consequences

- 目标窗口以更高完整性级别运行时，跨 UIPI 注入被拒绝，用户看到错误提示而非静默失败。
- `SendInput` 按 Unicode 发送，不依赖输入法，但会触发目标应用的正常键盘事件处理。
- 序列在内存中短暂同时包含用户名与密码，依赖 `zeroize` 清理；Win32 调用被 `InputOps` trait 隔离以便单测。
- 注入前 overlay 必须先隐藏并留出 50 ms 前台交接窗口，否则焦点切不回目标输入框。
