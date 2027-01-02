# Overlay

`overlay/` 负责光标附近的填充菜单窗口：何时显示、显示在哪、如何获得与失去焦点。窗口几何全部在 Rust 侧以物理像素计算，WebView 只渲染内部 UI（见 [frontend.md](frontend.md)）；取舍见 [decision-overlay-geometry.md](decision-overlay-geometry.md)。

## 窗口与默认值

- 窗口 label 为 `overlay`，主窗口 label 为 `main`（常量在 `overlay/mod.rs`）。
- 默认尺寸 420×400；store 键 `overlay_width`、`overlay_height` 可覆盖（仅接受正数，字符串或数字均可），每次召唤时读取。
- 属性来自 `tauri.conf.json`：透明、`alwaysOnTop`、`skipTaskbar`、`shadow: false`、无边框，URL 为 `index.html#overlay`。
- 显示与隐藏复用同一窗口：`hide` 只调用 `window.hide()`；`toggle` 可见时隐藏、否则召唤，由全局快捷键触发。
- 全局快捷键默认 `Ctrl+Alt+\`，从 store 的 `hotkey` 读取（`hotkey::effective_hotkey`）；注册时先 `unregister_all` 再解析并注册，失败返回 `ConfigInvalidHotkey`。`handle_shortcut` 只在按键按下时调用 `overlay::toggle`，并包在 `run_command_sync("hotkey_toggle")` 中记录耗时与结果。

## 召唤流程

`overlay::summon(app)`：

1. 会话门禁：`session::is_set()` 为假时记录 `overlay.summon.blocked`（`reason = "no_session"`），显示并聚焦主窗口，返回 `Ok(())`，不显示 overlay。
2. 记录当前前台窗口句柄（`autofill::saved_hwnd::save`），供填充前恢复焦点。
3. 解析锚点 `caret::resolve_caret_with_source()`（见下节），返回屏幕坐标与来源（`uia`/`thread_caret`/`mouse`）；非 Windows 可能为 `None`。
4. 解析工作区：以锚点调用 `monitor_from_point` 取该显示器工作区（排除任务栏）；失败退回 `current_monitor`；再失败退回 0,0–1920,1080 的矩形。锚点缺失时取工作区中心（来源记为 `center`）。
5. 用 `compute_popup_position_detailed(cursor, workarea, size, 12)` 得到位置、方向与是否翻转/平移。
6. 依次 `set_size`、`set_position`、打开召唤宽限期、`show`，`focus_overlay` 尝试取前台并把焦点移入 WebView；若窗口与 WebView 都未取得前台（例如前台是低完整性/沉浸式 shell 表面），记 warn（含前台窗口类名、pid、完整性级别）后立即隐藏并返回，不留下无法接收键盘的弹窗。
7. 取前台成功后发射 `overlay:opened { direction }`，记录 `overlay.summon` 日志：总耗时、`caret_ms`、`anchor_source`、方向、翻转/平移标志、弹窗坐标与工作区。

`overlay_summon` 命令在 `spawn_blocking` 线程执行 `summon`；`overlay_hide` 调用 `hide`。

## 锚点级联

`caret::resolve_caret_with_source` 按优先级尝试，命中即返回屏幕坐标与来源：

1. UI Automation `TextPattern2`：取光标处文本范围的选区起点，再映射到所属元素的左上角；Chromium 目标会重试一次（间隔 150 ms），等待可访问性树就绪。
2. `GetGUIThreadInfo` 的 `rcCaret`：把焦点线程的客户区光标矩形经 `ClientToScreen` 转成屏幕坐标（对经典 Win32 输入框有效）。
3. `GetCursorPos` 鼠标位置：始终可用，是最终兜底。

鼠标兜底使锚点解析不会成为硬失败；UIA 与线程光标只影响弹窗是否贴着输入框而不是鼠标。

## 定位算法

`position::compute_popup_position_detailed` 移植 Floating UI 的 `flip`、`shift` 与 `detectOverflow` 语义，输入输出均为物理像素：

- 首选 `bottom-start`：弹窗左上角对齐锚点，向下展开。
- 底部溢出时 `flip` 为 `top-start`（弹窗底边对齐锚点上方）；两侧都溢出时取总溢出（各边正溢出之和）更小的方向。
- `shift` 把弹窗夹回工作区：水平方向保留 12 px 边距（`left+12` 到 `right-width-12`），垂直方向只夹在 `top` 与 `bottom-height` 之间（不留边距）。
- 返回方向 `Direction::{Up, Down}` 随 `overlay:opened` 下发（小写 `up`/`down`），供前端调整样式；返回值还带 `flipped`、`shifted_x`、`shifted_y` 供日志记录。

## 失焦与宽限期

- 召唤时把 `SUMMON_GRACE_UNTIL_MS` 设为当前时间加 1000 ms（`SUMMON_GRACE_MS`）。宽限期覆盖 window → WebView2 → 搜索框转移焦点产生的瞬态 `Focused(false)`。
- 宽限期内的失焦不隐藏：忽略该事件，并启动延迟任务在宽限期加 300 ms 后检查；若 overlay 仍可见且 `GetForegroundWindow()` 不是 overlay 的 HWND，则记 warn 并隐藏（防止从未获得焦点的弹窗留在屏幕上）。
- 宽限期外的 `Focused(false)` 立即隐藏。
- `focus_overlay` 通过 `AttachThreadInput` 借用当前前台线程的输入队列，循环尝试 `SetForegroundWindow` / `BringWindowToTop`（最多 3 轮），每轮以 `GetForegroundWindow` 确认是否已切到 overlay；返回是否取得前台。随后 `webview.set_focus()` 把键盘焦点交入 WebView，否则键盘事件进不了页面。HWND 转换经 `win::hwnd_of`（tauri 链接 `windows` 0.61，本 crate 直接依赖 0.62）。
