# 打包与更新

构建产物是 Windows NSIS 安装包，更新走 Tauri 官方 updater 与 GitHub Releases。完整发版流程、预发布规则与本地验证见仓库根目录的 `RELEASE.md`；本页记录与实现直接相关的事实，取舍见 [decision-current-user-nsis.md](decision-current-user-nsis.md)。

## 构建与配置

- `src-tauri/tauri.conf.json`：主窗口 700×520 初始隐藏、有边框、居中；overlay 窗口 420×400、透明、置顶、无阴影、不占任务栏，URL 为 `index.html#overlay`；CSP 见 [security.md](security.md)。
- bundle：`nsis.installMode = currentUser`（安装到 `%LOCALAPPDATA%\Programs\`，无需管理员），`createUpdaterArtifacts = true`。
- 前端由 `pnpm build`（`tsc && vite build`）输出到 `dist/`；Rust release profile 开启 `lto = true`、`opt-level = "s"`、`strip = "symbols"`、`codegen-units = 1`、`panic = "abort"`。
- 未启用 Windows 代码签名；`RELEASE.md` 预留 `WINDOWS_CERTIFICATE` 与 `WINDOWS_CERTIFICATE_PASSWORD` secrets。

## 版本真源与同步

唯一版本源是 `package.json` 的 `version`。`scripts/sync_version.py` 把 `src-tauri/Cargo.toml` 与 `src-tauri/tauri.conf.json` 同步到同一版本；`--check` 作为 `version-sync` prek 钩子强制三处一致。标签为 `v` 加严格 semver，预发布带连字符后缀（如 `v0.2.0-alpha.3`）。

## 发布流水线

`.github/workflows/release.yml` 由推送 `v*` 标签触发，含两个 job：

- `metadata`（ubuntu）：校验标签为严格 semver 且与仓库三处版本一致；从 `CHANGELOG.md` 提取匹配版本的 `## [X.Y.Z]` 段落作为发布说明，缺失则失败；输出 `version`、`prerelease`（无后缀为 false）与 `changelog`。
- `build`（windows）：安装 pnpm、Node 22、Rust 与缓存，`pnpm install --frozen-lockfile`，用 `tauri-apps/tauri-action@v0` 构建 NSIS、生成 Ed25519 签名与 `latest.json`，并创建 **draft** GitHub Release：`releaseName` 为 `Deskwarden <version>`，`prerelease` 与 body 取自 metadata，`args: --bundles nsis`。

`CHANGELOG.md` 为手写面向用户的条目，发版前必须写好。`scripts/release.py` 在打标签前强制检查对应版本段落存在（或 `[Unreleased]` 下有内容），跑完整 prek 质量门，bump 版本并同步三处文件，归档 `[Unreleased]` 为版本段落，提交 `chore(release): vX.Y.Z`，创建附注标签。发布保持 draft，人工确认产物与说明后才 Publish。

## 应用内更新

- 插件 `tauri-plugin-updater`，配置在 `tauri.conf.json` 的 `plugins.updater`：`pubkey` 为 Ed25519 公钥，默认端点为 `https://github.com/jukanntenn/deskwarden/releases/latest/download/latest.json`。签名私钥只存在 GitHub Secrets（`TAURI_SIGNING_PRIVATE_KEY`、`TAURI_SIGNING_PRIVATE_KEY_PASSWORD`），校验不可关闭。
- 命令（`src-tauri/src/commands/updater.rs`）：`updater_check` 返回 `UpdateInfo { version, current_version, body, date }` 或 `null`；`updater_install(version, on_progress)` 重新检查并要求版本与传入一致，经 `Channel<Option<u32>>` 回报下载百分比（总长度未知时为 `None`），随后下载安装；`updater_relaunch` 调用 `app.restart()`；`app_version` 返回 `package_info().version`。
- `updater_check` 把"feed 没有适合本构建的版本"视为无更新：`ReleaseNotFound`、`Serialization`、`Semver`、`TargetNotFound` 与 reqwest 解码错误都记 info 并返回 `Ok(None)`；网络错误与签名校验失败记 warn 并返回 `Internal`。所有安装失败映射为 `Internal`。
- 前端：`UpdateDialog` 在主窗口挂载时自动检查一次（见 [frontend.md](frontend.md)），`ManualUpdateDialog` 由设置页触发手动检查，`AboutDialog` 展示版本并可检查更新；overlay 不检查。
- 端点 `/releases/latest/download/` 指向最新非预发布版本，稳定版用户不会自动拿到预发布版；预发布版由 Release 页面手动下载。
- 旧版本用户必须能验证新版本签名；轮换 `pubkey` 后旧版本用户需重装一次。
