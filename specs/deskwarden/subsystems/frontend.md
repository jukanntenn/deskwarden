# 前端

React 19、Vite 8、Tailwind CSS 4、`@base-ui/react`。两个窗口共用同一构建产物：`src/main.tsx` 读取 `location.hash`，`#overlay` 挂载 `OverlayApp` 并给根元素加 `overlay-root` 类（透明背景），其余挂载 `App`；`initI18n()` 完成后才渲染。

## 状态层

- `@tanstack/react-query`：`queryClient` 默认 `staleTime` 5 分钟、`refetchOnWindowFocus: false`、`retry: 1`；overlay 列表查询键为 `['vault-items']`，更新检查为 `['updater-check']`。
- `jotai`：`src/lib/state.ts` 定义 `themeAtom`、`languageAtom`、`vaultStateAtom`、`overlayVisibleAtom`，当前没有组件消费；实际状态由组件本地 state 与 react-query 承担。
- 表单：`react-hook-form` 配合 `zod`（登录、解锁）；设置页用受控组件直接 patch。
- 所有 Tauri 调用经 `src/lib/settings.ts` 的类型化封装；事件监听用 `@tauri-apps/api/event`；错误经 `useErrorHandler` 转为 toast。

## 主窗口（`App`）

- 初始调用 `vaultStatus()` 选择视图：`unauthenticated` → 登录，`locked` → 解锁，`unlocked` → 设置；监听 `vault:state-changed`（载荷为小写 `VaultState`）实时切换。
- `Header` 提供语言切换，调用 `setLanguage`。
- `UpdateDialog` 在挂载时检查一次更新（`staleTime: Infinity`、`refetchOnMount/WindowFocus/Reconnect: false`）；有更新时显示版本、更新说明与稍后/安装按钮，安装成功后调用 `updater_relaunch`；安装期间弹窗保持可见。
- 登录表单（`LoginForm`）：首次提交不传 `method` 与 `code`；收到 `VAULT_TWO_FACTOR_REQUIRED` 后展示 provider 选择器（0–3 的本地化标签）与验证码输入框；`VAULT_TWO_FACTOR_INVALID` 与 `VAULT_TWO_FACTOR_METHOD_UNAVAILABLE` 清空验证码；返回 `{status: "twoFactorCodeSent"}` 时提示已发码并聚焦验证码输入；选择 Email 时可点“发送验证码”（`method=1`、无 `code`）。
- 解锁表单（`UnlockForm`）提交主密码调用 `vault_unlock`。
- 设置页（`SettingsPage`）用 `settings_get` 读取并渲染主题、语言、快捷键、默认填充动作、自动锁定五项；修改即 patch，成功 toast，失败由错误处理展示；快捷键在失焦时提交。

## Overlay（`OverlayApp`）

- 列表：查询 `['vault-items']` 调用 `vault_list_items`；`filterItems(items, query)` 对 `name`、`username`、`uris` 做大小写不敏感包含过滤；ArrowUp/ArrowDown 与 Enter 作用于过滤后的顺序；查询变化时 `clampSelection` 把选区夹回有效范围。
- 事件：监听 `overlay:opened` 时清空查询、选区归零、递增 `focusSignal` 让搜索框重新聚焦、`invalidateQueries(['vault-items'])`，并向状态机派发 `SUMMON` 与 `SHOWN`。
- 快捷键（`actionFor`）：`Enter` 或点击 → `password`；`Ctrl+Enter` 或 `Cmd+Enter` → 有用户名时 `username_then_password`，否则 `password`；`Alt+Enter` → 有用户名时 `username`，否则 `password`。空列表时忽略键盘事件；`Escape` 由 `SearchBox` 调用 `overlayHide`。
- 选择流程：`handleSelect` 派发 `SELECT` 与 `INJECT_START`，调用 `autofillInject(item.id, action)`，无论成功失败都在 `finally` 中 `overlayHide` 并回到隐藏状态；错误由 toast 展示。注入期间显示 `FillingProgress`（5 秒动画）；overlay 在后端解析完成、注入前才被隐藏。
- 状态机：`useOverlayMachine` 为纯 reducer，状态 `hidden`、`summoning`、`visible`、`searching`、`selecting`、`injecting`；查询变化在 `visible`/`searching` 时触发 `SEARCH`。
- 底部状态条固定显示 `unlocked` 与快捷键提示；overlay 不监听 `vault:state-changed`，因为未解锁时 summon 不会显示 overlay。

## 样式与组件

- Tailwind CSS 4：`src/styles/theme.css` 用 `@theme` 定义 teal 系亮色 token（`--color-*`），`.dark` 选择器覆盖暗色值；当前没有切换 `.dark` 类的运行时逻辑，界面固定为亮色。
- 字体 Inter；基础组件在 `src/components/ui/`（button、input、dialog、tooltip、switch、select、progress、alert），基于 `@base-ui/react`；动画用 `motion`，图标用 `lucide-react`，toast 用 `sonner`。
- `src/styles/index.css` 把 overlay 根背景设为透明；搜索框在隐藏后重新获得焦点依赖 `focusSignal`。
