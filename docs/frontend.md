# 前端

React 19、Vite 8、Tailwind CSS 4、`@base-ui/react`。两个窗口共用同一构建产物：`src/main.tsx` 读取 `location.hash`，`#overlay` 挂载 `OverlayApp` 并给根元素加 `overlay-root` 类（透明背景），其余挂载 `App`；`initI18n()` 完成后才渲染，根节点统一包在 `QueryClientProvider` 与 `ThemeProvider` 中。

## 状态层与主题

- `@tanstack/react-query`：`queryClient` 默认 `staleTime` 5 分钟、`refetchOnWindowFocus: false`、`retry: 1`；overlay 列表查询键为 `['vault-items']`，更新检查为 `['updater-check']`。
- 主题：`lib/theme.ts` 的 `normalizeTheme`/`resolveTheme` 把 store 的 `theme`（`light`/`dark`/`system`）与 OS 偏好解析为具体主题；`lib/theme-provider.tsx` 的 `ThemeProvider` 启动时读取 `settings_get`，给 `documentElement` 切 `.dark` 类、`data-theme` 与 `color-scheme`，并监听 `prefers-color-scheme` 变化。`setTheme` 乐观更新并 `settings_update`，失败回滚并 toast。
- 表单：`react-hook-form` 配合 `zod`（登录、解锁）；设置页用受控组件与乐观 patch（失败回滚并 toast），保存成功短暂显示 saved 状态。
- 所有 Tauri 调用经 `src/lib/settings.ts` 的类型化封装；事件监听用 `@tauri-apps/api/event`；错误经 `useErrorHandler` 转为 sonner toast。
- `lib/environment.ts` 的 `hasEnvironmentIssue` 判断诊断结果是否需要提示（CLI 缺失、服务器不可达、证书不受信或时钟偏移 ≥ 30 s）；`lib/installGuide.ts` 根据本机工具生成排序后的 CLI 安装选项；`lib/server.ts` 负责 US/EU/自建预设与 URL 形态检查；`lib/useVaultDiagnostics` 加载 `vault_diagnose` 并暴露 `retest`。

## 主窗口（`App`）

- 启动时并行探测 `vault_status` 与 `settings_get`，完成前显示加载态；探测结果决定初始视图：`unauthenticated` → 登录，`locked` → 解锁，`unlocked` → 设置；监听 `vault:state-changed` 实时切换。`settings_get` 还用于预填 `last_email`、恢复 `language`。探测失败只 toast，并落到登录视图，由环境栏解释原因。
- `Header`：品牌、保险库状态胶囊（未登录/已锁定/已解锁）、主题下拉与语言下拉；主题与语言是全局唯一入口，改动即写 store（语言同时 `setLanguage`，并持久化 localStorage）。
- 登录表单（`LoginForm`）：首次提交不传 `method` 与 `code`；收到 `VAULT_TWO_FACTOR_REQUIRED` 后展示 provider 选择器（0–3 的本地化标签）与验证码输入框；`VAULT_TWO_FACTOR_INVALID` 与 `VAULT_TWO_FACTOR_METHOD_UNAVAILABLE` 清空验证码；返回 `{status: "twoFactorCodeSent"}` 时提示已发码并聚焦验证码输入；选择 Email 时可点“发送验证码”（`method=1`、无 `code`）。收到 `VAULT_SERVER_UNCONFIGURED` 时不 toast“密码错误”，而是内联展开 `ServerPicker` 引导选服务器，并在保存后自动重试登录。登录成功后写入 `last_email`。
- 服务器选择（`ServerPicker`）：显示当前登录目标与预设类别；展开后可选 US 云、EU 云或自建地址，输入合法形态的 URL 后防抖调用 `vault_probe_server` 显示延迟或失败类别；保存调用 `vault_set_server`，`VAULT_SERVER_CHANGE_NEEDS_LOGOUT` 映射为需先登出的提示。
- 解锁表单（`UnlockForm`）提交主密码调用 `vault_unlock`；可登出回到未登录。
- 设置页（`SettingsPage`）：账户区显示邮箱并提供同步/锁定/登出；偏好区含热键（失焦提交）、默认填充动作、自动锁定；底部按钮打开关于、诊断面板（`EnvironmentPanel` 紧凑模式）与手动检查更新。
- 环境检查：登录视图右下角 `EnvironmentBar` 在诊断异常或用户点开时显示；点击打开 `EnvironmentPanel` 模态框，展示 CLI 路径/版本/安装渠道、搜索路径、安装工具与 `CliInstallGuide`（按本机可用工具排序的安装命令）、服务器地址/延迟/证书/时钟偏移，可重测、编辑服务器（必要时先登出）并重跑状态探测。
- 更新与关于：`UpdateDialog` 在主窗口挂载时检查一次（`staleTime: Infinity`、`refetchOnMount/WindowFocus/Reconnect: false`），有更新时显示版本、说明与稍后/安装按钮，安装期间保持可见，成功后调用 `updater_relaunch`；`ManualUpdateDialog` 由设置页触发手动检查并展示无更新/有更新状态；`AboutDialog` 显示 `app_version`、技术栈与手动检查更新。

## Overlay（`OverlayApp`）

- 列表：查询 `['vault-items']` 调用 `vault_list_items`；`filterItems(items, query)` 对 `name`、`username`、`uris` 做大小写不敏感包含过滤；ArrowUp/ArrowDown 与 Enter 作用于过滤后的顺序；查询变化时 `clampSelection` 把选区夹回有效范围。
- 挂载时读取 store 的 `language` 并应用，overlay 与主窗口语言一致。
- 事件：监听 `overlay:opened` 时清空查询、选区归零、递增 `focusSignal` 让搜索框重新聚焦、`invalidateQueries(['vault-items'])`，并向状态机派发 `SUMMON` 与 `SHOWN`。
- 快捷键（`actionFor`）：`Enter` 或点击 → `password`；`Ctrl+Enter` 或 `Cmd+Enter` → 有用户名时 `username_then_password`，否则 `password`；`Alt+Enter` → 有用户名时 `username`，否则 `password`。空列表时忽略键盘事件；`Escape` 调用 `overlayHide`，但注入进行中时忽略关闭与重复触发。IME 组合输入期间的按键不触发填充或关闭。
- 选择流程：`handleSelect` 用 `injectionInFlight` ref 做同步单飞闩锁（双击、点击加 Enter、按键重复不会注入两次），派发 `SELECT` 与 `INJECT_START`，调用 `autofillInject(item.id, action)`。成功后在 `finally` 中 `overlayHide` 并回到隐藏状态；失败（如 UIPI 阻止）则保持 overlay 可见、派发 `INJECT_FAILED`，让带修复建议的错误 toast 可读，用户可重试或按 Esc。注入期间显示 `FillingProgress`（5 秒缓动到 95%）；overlay 在后端解析完成、注入前才被隐藏。
- 状态机：`useOverlayMachine` 为纯 reducer，状态 `hidden`、`summoning`、`visible`、`searching`、`selecting`、`injecting`；查询变化在 `visible`/`searching` 时触发 `SEARCH`。
- 底部状态条（`OverlayStatus`）：左侧显示总条目数或过滤后的 `shown/total` 计数，右侧显示 `↑↓`、`↵`、`Ctrl+↵`、`Esc` 提示；overlay 不监听 `vault:state-changed`，因为未解锁时 summon 不会显示 overlay。

## 样式与组件

- Tailwind CSS 4：`src/styles/theme.css` 用 `@theme` 定义亮色 token 与 `.dark` 下的暗色值；`ThemeProvider` 负责切换 `.dark`，支持亮色、暗色与跟随系统。
- 字体 Inter；基础组件在 `src/components/ui/`（button、input、password-input、dialog、tooltip、switch、select、progress、alert、field、kbd、skeleton），基于 `@base-ui/react`；动画用 `motion`，图标用 `lucide-react`，toast 用 `sonner`。
- `src/styles/index.css` 把 overlay 根背景设为透明并定义 overlay 专用布局；搜索框在隐藏后重新获得焦点依赖 `focusSignal`。
