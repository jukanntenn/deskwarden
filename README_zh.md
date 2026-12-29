# Deskwarden

**[English](./README.md)** | **[简体中文](./README_zh.md)**

一款 Windows 上贴近光标出现的 Bitwarden 快速填充菜单。Deskwarden 是**对 Bitwarden CLI（`bw`）的图形化封装**——每次读取保险库都启动系统已安装的 `bw.exe`（无状态、短生命周期进程），并提供一个快速、锚定在光标处的浮层，用于搜索和注入凭据。

> 首个版本仅支持 **Windows**。跨平台（macOS/Linux）可能后续支持；移动端不在范围内。

## 功能特性

- **光标锚定浮层**：按下全局热键，在光标旁弹出紧凑的搜索菜单。
- **Bitwarden CLI 后端**：每次保险库读取都通过 `bw.exe` 进行（无状态、短生命周期进程）。解密后的保险库数据从不跨 localhost socket 传输。
- **Win32 `SendInput` 注入**：UTF-16、批量、`Tab` 序列实现 `用户名 ⭾ 密码`，与官方 Bitwarden 桌面端 autotype 引擎一致。
- **安全模型对齐官方客户端**：DPAPI `CryptProtectMemory` 包裹内存中的会话密钥，主密码使用后 `zeroize`，密钥绝不进入 WebView。
- **可配置热键、主题、语言**（en + zh）、自动填充动作。

## 前置条件

- Windows 10/11
- **已安装 Bitwarden CLI**（`bw --version` 可用）。任选一种方式，均无需管理员权限：
  - `npm install -g @bitwarden/cli`（需要 Node.js）——最可靠，任何终端都能装。
  - `winget install Bitwarden.CLI`——请在**非管理员**终端运行：该包是用户级安装，管理员终端里的 winget 会拒绝（"The requested operation is not permitted from an administrator context"）。winget 一直失败就直接用 npm。
  - `choco install bitwarden-cli`、`scoop install bitwarden-cli`，或从 [Bitwarden clients 发布页](https://github.com/bitwarden/clients/releases) 下载官方 `bw-windows-*.zip`。
  - 装在了非常规位置？在 `%APPDATA%\deskwarden\deskwarden.toml` 设置 `[vault] bw_path`，或设置环境变量 `DESKWARDEN_BW_PATH`。登录页的**环境检查**会显示找到了哪个 `bw`、它指向哪台服务器、服务器是否可达、证书是否受信任、时钟是否同步，并按本机已有工具给出可用的安装命令。
- **自建服务器（Vaultwarden）使用私有 CA？** 把 CA 的 PEM 路径写入 `[vault] ca_cert_path`（或设置 `DESKWARDEN_CA_CERT`）：它会注入到每次 `bw` 调用和诊断探测里，无需关闭 TLS 校验。
- Node.js 22+、pnpm 11+
- Rust 工具链（用于 Tauri）

## 快速开始

```bash
pnpm install          # 安装前端依赖
pnpm tauri dev        # 运行完整应用（前端 + Rust 后端）
```

首次运行：主窗口打开后是**登录**视图。完成 `bw login` 并解锁后，浮层可通过配置的热键（默认 `Ctrl+Alt+\`）唤起。

## 命令

所有命令在仓库根目录运行。

```bash
pnpm dev               # 仅 Vite 开发服务器（前端，端口 5173）
pnpm tauri dev         # 完整 Tauri 应用（前端 + Rust 后端）

pnpm quality           # typecheck + lint + format:check + test（前端 + Rust）
pnpm test              # vitest（前端）
pnpm test:rust         # cargo test（src-tauri crate）
pnpm test:all          # pnpm test && pnpm test:rust

pnpm tauri build       # 生产桌面安装包（NSIS）

./scripts/e2e.ps1 up     # 本地端到端编排栈：Vaultwarden（HTTPS、私有 CA）+ Mailpit + 自动造数
./scripts/e2e.ps1 test   # 真实 cargo e2e：密码库往返、验证器 + 邮件二段验证（经 Mailpit）
./scripts/e2e.ps1 launch # 启动已安装的 Deskwarden 并指向编排栈（见 e2e/README.md）

pnpm lint              # oxlint（前端）
pnpm format            # prettier --write
cargo fmt --manifest-path src-tauri/Cargo.toml
cargo clippy --manifest-path src-tauri/Cargo.toml -- -D warnings

pnpm version:patch     # 提升 patch 号 + 同步版本到 Cargo.toml + tauri.conf.json
```

### Pre-commit 钩子（每个克隆执行一次）

```bash
prek install            # 安装 git 钩子（pre-commit + commit-msg）
prek run --all-files    # 手动运行所有钩子
```

## 项目结构

```
src-tauri/src/          Rust 后端（Tauri 2），按领域组织
  vault/                bw.exe 封装、cipher 模型、摘要缓存
  secrets/              DPAPI 包裹的 SecretString / SecretBytes，zeroize
  autofill/             Win32 SendInput 注入，AutofillAction
  overlay/              浮层窗口唤起/隐藏/定位
  hotkey/               全局快捷键注册
  tray/                 系统托盘
  config/               TOML + store 分层设置
  telemetry/            tracing 双层日志、脱敏、计数
  commands/             Tauri 命令层（vault/overlay/autofill/settings/updater）
src/                    React 19 前端（Vite、Tailwind v4、base-ui）
  app/                  主窗口（登录 / 解锁 / 设置）
  overlay/              浮层窗口（搜索、列表、填充进度）
  components/ui/        base-ui 基础组件
  lib/                  state、i18n、errors、utils
  locales/              en / zh 翻译命名空间
specs/deskwarden/       权威设计规格（请先读这里）
docs/archive/           归档的 DropVoice 时期文档（仅供参考）
```

## 工作原理

1. 按下全局热键。Rust 读取光标位置、定位目标显示器、计算浮层几何并显示紧凑浮层窗口。
2. 搜索保险库摘要列表（仅解密后的名称/用户名——WebView 中无密码）。列表在解锁后预热，毫秒级出现。
3. 选中条目。Rust 启动 `bw get password`（短生命周期进程），将结果 UTF-16 编码，恢复焦点到前一个窗口，并注入 `SendInput` 按键。明文密码随后立即 `zeroize`。

每次 `bw` 启动约 4 秒的开销是 CLI 封装架构的代价；浮层在该期间显示"填充中…"进度。

## 安全说明

- Bitwarden **会话密钥**仅存在于 Deskwarden 的进程内存中，由 DPAPI `CryptProtectMemory`（`SAME_PROCESS`）包裹，绝不写入磁盘或 Windows 凭据管理器。重启应用需重新输入主密码。
- **主密码**仅一次性用于启动 `bw unlock`，随后 `zeroize`。
- `bw` 通过环境变量传入 `BW_SESSION`（绝不在命令行使用 `--session`），并使用 `CREATE_NO_WINDOW` 抑制控制台弹窗。
- WebView 绝不接收密码、TOTP、会话密钥或主密码。

## 规格文档

完整的设计依据、证据和被否决的替代方案见 [`specs/deskwarden/`](./specs/deskwarden/)。建议从 [00-introduction.md](./specs/deskwarden/00-introduction.md) 和 [16-decision-log.md](./specs/deskwarden/16-decision-log.md) 开始。

## 许可证

MIT License——详见 LICENSE 文件。
