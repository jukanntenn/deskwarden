---
name: releasing
description: 发版与发布（release）操作手册。当用户要求发版、打 tag、发布新版本、验证 GitHub Actions workflow、调试 release.yml / quality.yml、或处理 updater / latest.json / GitHub Release 时使用。基于 RELEASE.md 的发版规范执行完整发版流程。
---

# Releasing Skill（发版操作手册）

> 依据：`RELEASE.md`（发版规范）、specs/12（打包/更新）、specs/13（CI）。
> 铁律：**任何推送前本地必须全绿**（`./scripts/local-ci.ps1` + `prek run --all-files`）；**绝不绕过 hooks**（不 `--no-verify`、不 `--no-hooks`）；**绝不把签名私钥写进仓库或日志**。

## 何时使用

- 发新版本（stable / prerelease）
- 验证或调试 `.github/workflows/` 下任何 workflow（本地 act + actionlint）
- 处理 GitHub Release 产物（NSIS / `.sig` / `latest.json`）、updater 端点、签名密钥轮换

## 前置检查

1. 确认当前在正确的分支/worktree；`git status --porcelain` 干净。
2. 确认三处版本一致：`python scripts/sync_version.py --check`（应无输出）。
3. 确认工具链：Docker Desktop 运行中（`docker version`）、act 与 actionlint 可用（`.local/tools/` 下有二进制）。

## 发版流程（stable 或 prerelease）

按顺序执行，每步失败即停并报告，**不要跳步**：

1. **本地验证**（强制）：`./scripts/local-ci.ps1`
   - actionlint 静态检查 `.github/workflows/`（零告警）
   - `act -n` dry-run 全部 workflow
   - `act -j metadata -W .github/workflows/release.yml` 实跑（tag 事件）
2. **全量质量 gate**（与 CI 完全一致）：
   - `prek run --all-files`
   - `prek run --all-files --stage pre-push`
3. **版本 bump + 提交 + tag**：
   - stable：`python scripts/release.py patch | minor | major`
   - prerelease：`python scripts/release.py minor --pre rc.1` 或 `python scripts/release.py --version X.Y.Z-rc.N`
   - `release.py` 内部会再跑一次完整 gate；tag 已存在时它直接报错退出。
4. **推送**：`git push origin main --follow-tags`
5. **盯 Release workflow**：确认 `metadata` 与 `build` 两个 job 都成功；DRAFT Release 出现且含 `Deskwarden_<ver>_x64-setup.exe` + `.sig` + `latest.json`。
6. **人工确认后 Publish**（用户要求发布时）：在 GitHub Release 页面确认产物与更新说明，点 Publish。发布后 updater 端点才会指向新版本。

## 版本号决策

- 通道（RELEASE.md §4）：alpha → beta → rc → stable；通道晋升 N 重置为 1，同通道修复 N+1。
- `feat:` → minor；`fix:/perf:/refactor:/docs:/style:/test:/chore:` → patch；破坏性变更 → major。
- **当前阶段强制预发布**：首个正式版 `v1.0.0` 之前每次发版必须带 prerelease 后缀，禁止直接打正式 tag；当前定位为 alpha 通道；本次首个 tag 必须是 `v0.2.0-alpha.1`（`python scripts/release.py minor --pre alpha.1`——`release.py` 强制新版本 > 当前版本，`0.1.0-alpha.1 < 0.1.0` 会被拒，0.1.0 是未发布的开发版本直接跳过）。
- rc → stable 需用户明确批准（安装冒烟 + updater 往返验证通过后）。

## workflow 本地验证（act）

- 平台映射必须给 `-P`：`ubuntu-latest=ghcr.io/catthehacker/ubuntu:full-latest`（act 官方推荐镜像；注意 tag 带 `-latest` 后缀）。
- release.yml 用 tag 事件：`.github/workflows/test-events/release-tag-push.json`（`-e` 注入；文件里的 `ref` 必须与仓库当前版本一致，否则 gate 会正确地拒绝——这正是 gate 的用途）。
- quality.yml 用 push 事件（act 默认）。
- Windows job（`build`、quality 的 `rust`）**只能 dry-run**（`-n`）：Linux Docker 模拟不了 Windows runner（`#[cfg(windows)]` 依赖编不过），这是 act 的已知边界；不要试图用 Linux 镜像实跑它们并据此判断 workflow 有错。
- 单独验证某 job：`act -j <job-id> -W <workflow> -P ... -e ...`；只看执行图：`-g`。

## 常见故障处理

| 症状                                        | 处置                                                                                                                         |
| ------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `act` 拉镜像超时                            | Docker 未运行或网络受限；先 `docker version`；`-P` 换成可访问的镜像                                                          |
| actionlint 报 `runner label ... is unknown` | 检查 `runs-on` 拼写（合法标签见 actionlint 输出）                                                                            |
| metadata job 报版本不一致                   | tag ≠ 仓库版本：不要 force tag；修复合并后发更高版本                                                                         |
| tauri-action 签名失败                       | secrets `TAURI_SIGNING_PRIVATE_KEY` / `_PASSWORD` 缺失或私钥与 `tauri.conf.json` pubkey 不匹配；轮换密钥流程见 RELEASE.md §6 |
| `release.py` 报 "tag already exists"        | 换更高版本重发；已 Publish 的 release 不可变，靠下个版本修正                                                                 |
| updater 拉到旧版本                          | 检查 release 是否 Publish（draft 的 `latest.json` 不发布）；确认 `latest.json` 里的 version                                  |

## 安全红线

- 私钥（`.local/tauri-signer.key`）永不入 git、永不入 CI 日志；轮换时同步更新 `tauri.conf.json` 的 `pubkey`。
- workflow 中 `${{ github.event.* }}` 不可直接拼进 `run:` 脚本（脚本注入）；用 env 传递（actionlint 会检查）。
- 不为"验证"去改 workflow 的触发条件或 job 逻辑；本地验证只跑不改。

## 交付物核对（发版收尾）

- [ ] `git describe --tags --abbrev=0` 指向本次 tag
- [ ] GitHub Release 为 published，产物含 setup.exe / `.sig` / `latest.json`
- [ ] 三处版本（package.json / Cargo.toml / tauri.conf.json）== tag 版本
- [ ] CHANGELOG 已含本次条目（`pnpm changelog`）
