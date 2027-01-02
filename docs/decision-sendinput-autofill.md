# 焦点恢复加 SendInput 键入

Status: implemented

## Problem

填充菜单需要把用户名与/或密码写入用户触发菜单前的目标输入框。可选方式是模拟键盘、写剪贴板、或通过 UI Automation 直接写控件值；overlay 显示时会抢走前台，而 Windows 限制非前台线程调用 `SetForegroundWindow`，跨完整性级别时 `SendInput` 还会被静默丢弃。

## Decision

召唤时记录前台窗口句柄（`saved_hwnd`）。填充时在 Rust 内用 `bw get` 取秘密；注入前先预检目标窗口仍存在且完整性级别不高于本进程（否则返回 `AUTOFILL_INJECTION_BLOCKED`，不隐藏 overlay）。随后隐藏 overlay，通过 `AttachThreadInput` 借用前台线程的输入队列切回目标窗口，以 `GetForegroundWindow()` 为准确认切换成功（总时限 500 ms），再等待 60 ms 让内部焦点落定并复核前台仍是目标。校验通过后用 `SendInput` 发送 UTF-16 Unicode 键盘事件（序列中的 `\t` 转为 Tab 虚拟键），最后 zeroize 序列缓冲。`inject_action` 用原子闩锁保证同一进程同时只有一次注入，重复触发直接忽略。

## Alternatives considered

- 剪贴板填充：秘密进入剪贴板历史且依赖用户手动粘贴。
- UI Automation 直接设置控件值：对多数输入框不可写，兼容性差。
- 不预检/不复核直接 `SetForegroundWindow` + `SendInput`：焦点被抢或 UIPI 拦截时会静默键入到错误窗口或什么也不发生。

## Consequences

- 前端必须在注入完成后才隐藏 overlay 并结束进度状态；失败时 overlay 保留以展示可读的错误提示。
- 目标为管理员权限窗口时无法填充，只能提示用户以管理员身份运行或手动复制。
