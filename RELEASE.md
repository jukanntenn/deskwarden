# Deskwarden 发版规范（RELEASE.md）

> 版本: 1.0.0 · 最后更新: 2026-12-27 · 状态: 已批准
> 设计文档: [docs/packaging.md](docs/packaging.md)（打包/分发/更新）、[docs/development.md](docs/development.md)（质量/CI）
> 配套: `skills/releasing/SKILL.md`（Agent 发版操作手册）、`scripts/local-ci.ps1`（本地验证）

## 1. 机制底座：社区广泛采纳的发版机制

本项目发版机制以开源社区广泛采纳的实践为底座，再适配本项目（Windows-only Tauri 桌面应用）：

| 底座机制                                  | 社区来源                    | 本项目适配                                                              |
| ----------------------------------------- | --------------------------- | ----------------------------------------------------------------------- |
| **Semantic Versioning 2.0.0**             | semver.org                  | 标签 `vX.Y.Z`（stable）与 `vX.Y.Z-rc.N`（prerelease），严格 semver      |
| **Conventional Commits**                  | conventionalcommits.org     | commitlint 强制（prek commit-msg hook）；commit 信息只是 changelog 素材 |
| **Keep a Changelog（手写条目）**          | keepachangelog.com          | CHANGELOG.md 手写面向用户的条目；CI 发版时提取为 release notes          |
| **Tag 触发 CI/CD + GitHub Releases 分发** | GitHub 官方推荐             | `release.yml` 在 `v*` tag 上构建 NSIS 安装包并生成 DRAFT Release        |
| **Tauri 官方 updater**                    | v2.tauri.app/plugin/updater | Ed25519 签名 + `latest.json` 静态端点 + 应用内自动更新                  |

**适配要点**：第一版仅 Windows（NSIS currentUser，无需管理员）；版本真源是 `package.json`，`Cargo.toml` 与 `tauri.conf.json` 由 `scripts/sync_version.py` 三处同步；发布产物必须经 DRAFT Release 人工确认后发布。

## 2. 版本与真源

- **唯一真源**：`package.json` 的 `version`。`src-tauri/Cargo.toml` 与 `src-tauri/tauri.conf.json` 必须与之一致（`sync_version.py --check` 在 prek 中强制）。
- **标签格式**：`v` + 严格 semver。
  - `v0.2.0` → stable release（GitHub Release 非 prerelease）
  - `v0.2.0-rc.1` → prerelease（GitHub Release 标记 prerelease；更新检查端点的 `latest` 指向最新 stable，rc 用户不会被强制升级）
- **禁止**：无 `v` 前缀标签、非 semver 标签（如 `v1.2`）、`.local` 之外的第二份版本定义。

## 3. 发版流程（人工可执行）

```powershell
# Step 0 — 本地验证（推送前强制，见 §8）
./scripts/local-ci.ps1

# Step 1 — 全量质量 gate（与 CI 完全一致）
prek run --all-files
prek run --all-files --stage pre-push

# Step 1.5 — 手写 changelog 条目 + review（强制，见 §3.1）
# 在 CHANGELOG.md 的 [Unreleased] 下写本版本面向用户的条目 → 提交 → review 通过

# Step 2 — 版本 bump + 三处同步 + 提交 + 打 tag
# （release.py 校验 changelog 条目存在，并把 [Unreleased] 归档为版本段落）
python scripts/release.py patch            # 或 minor | major
python scripts/release.py minor --pre rc.1  # prerelease

# Step 3 — 推送（触发 Release workflow）
git push origin main --follow-tags
```

`release.py` 内部依次：校验干净工作树 → 跑完整 prek gate（与 CI 同款，绝不 `--no-verify`）→ 计算并校验新版本（必须大于当前版本、tag 不得重复）→ bump package.json + 同步 Cargo.toml/tauri.conf.json → 提交 `chore(release): vX.Y.Z`（过 commitlint）→ 创建 annotated tag。

**禁止**：`pnpm version`（默认提交信息过不了 commitlint）、手工改版本号绕过 sync、`-c core.hooksPath=/dev/null` 类绕过。

### 3.1 Changelog：手写 + review 门禁 + CI 提取

- **手写**：CHANGELOG.md 按 [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) 格式维护，只写面向用户的变化。conventional commits（`feat:`/`fix:`…）只是素材：从中挑选用户可感知的变化，用用户视角重写；CI 不再从 commit 自动生成 release notes。
- **review 门禁**：条目必须先写好、提交、并通过 review（用户或指定 reviewer 确认措辞准确），才能继续发版。`release.py` 在打 tag 前强制检查 CHANGELOG.md 中存在本版本条目（`[Unreleased]` 下有内容，或已存在 `## [X.Y.Z]` 段落），缺失即拒绝发版。
- **发版归档**：`release.py` 打 tag 前把 `[Unreleased]` 重命名为 `## [X.Y.Z] - YYYY-MM-DD` 并单独提交（Keep a Changelog 的惯例：发版日只是改名，不是考古）。
- **CI 提取**：`release.yml` 的 metadata job 从 CHANGELOG.md 提取对应版本段落，作为 DRAFT GitHub Release 的 body；段落缺失则 workflow 失败，绝不退回 commit 列表。段落提取逻辑与 `release.py` 的门禁必须保持一致。
- 写作规范与好坏对照见 `skills/releasing/SKILL.md` 的 changelog 写作指南。

## 4. Prerelease 策略（预发布演进规则）

**通道与命名**（严格 semver prerelease 后缀）：

| 通道   | 何时用                           | 版本号             |
| ------ | -------------------------------- | ------------------ |
| alpha  | 早期不稳定：每合并一个 feat 即发 | `vX.Y.Z-alpha.N`   |
| beta   | 功能冻结、只剩 bug 修复          | `vX.Y.Z-beta.N`    |
| rc     | 代码冻结、只修 bug、待验收       | `vX.Y.Z-rc.N`      |
| stable | rc 验收通过、正式发布            | `vX.Y.Z`（无后缀） |

**bump 类型映射**：`feat:` → minor；`fix:/perf:/refactor:/docs:/style:/test:/chore:` → patch；破坏性变更 → major（0.x 阶段 major=1 表示首个正式版）。

**演进规则**：

1. 通道只能前进：alpha → beta → rc → stable，不得回退；发现严重问题就发同通道更高 N（`rc.1` → `rc.2`），或重开新 minor 的 `alpha.1`。
2. 通道晋升时 N 重置为 1（`0.3.0-alpha.5` → `0.3.0-beta.1`）；同通道内修复则 N+1。
3. 同一 minor 发布 stable 后，该 minor 不再发 prerelease；后续走 patch bump 或新 minor 的 `alpha.1`。
4. **当前阶段强制预发布**：在首个正式版 `v1.0.0` 之前，每次发版都必须带 prerelease 后缀，**禁止直接打正式 tag**。当前定位为 **alpha 通道**（早期不稳定期，每合一个 feat 即发 alpha）。本次（首个 tag，仓库当前 0.1.0 且从未发版）必须是 `v0.2.0-alpha.1`：`python scripts/release.py minor --pre alpha.1`（bump minor 到 0.2.0 再带 alpha 后缀；`release.py` 强制新版本 > 当前版本，而 semver 上 `0.1.0-alpha.1 < 0.1.0`，故首个 alpha 不能是 0.1.0 的 alpha，0.1.0 作为未发布的开发版本直接跳过）。
5. rc → stable 晋升条件：rc.N 通过安装冒烟 + updater 往返验证（下载 → Ed25519 验签 → 安装 → 重启），且无 critical bug；经用户明确批准后才打 stable tag（无后缀）。

**updater 与 prerelease**：端点 `/releases/latest/download/` 解析到最新 non-prerelease——stable 发布后，rc 用户不会被自动升级到不稳定版本、stable 用户也看不到 rc（rc 分发靠 Release 页面手动下载）；首个 stable 发布前的验证期，端点解析到最新的 prerelease，rc 即经 updater 送达的版本，正好用来验收更新机制。

## 5. CI/CD（.github/workflows/release.yml）

tag `v*` 触发，两个 job：

| Job        | Runner         | 职责                                                                                                                                             | 可被 act 验证                                            |
| ---------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------- |
| `metadata` | ubuntu-latest  | 解析 tag semver、三处版本一致性 gate（tag == package.json == Cargo.toml == tauri.conf.json）、从 CHANGELOG.md 提取本版本段落作为 release notes   | ✅ 完整实跑                                              |
| `build`    | windows-latest | `tauri-apps/tauri-action@v0`：构建 NSIS + Ed25519 签名 + 生成 `latest.json` + 上传 DRAFT GitHub Release（body = metadata 提取的 changelog 段落） | ⚠️ 仅 dry-run（Windows runner 无法被 Linux Docker 模拟） |

- 版本一致性 gate 防止同步脚本漏掉 `tauri.conf.json` 一类的事故：tag 与仓库版本不一致时 workflow 直接失败，绝不产出"版本对不上"的 release。
- **release notes 来自 CHANGELOG.md**：metadata job 以与 tag 版本匹配的 `## [X.Y.Z]` 段落作为 release body；CHANGELOG.md 缺失或该版本段落为空时 workflow 失败。不再从 commit 列表自动拼装 notes——那会把内部实现细节暴露给用户。
- `build` job 产出：`Deskwarden_0.2.0_x64-setup.exe`、`.sig`、`latest.json`（tauri-action 自动生成并上传）。
- Release 保持 **DRAFT**（`releaseDraft: true`），人工确认产物与更新说明后手动 Publish；Publish 前 updater 端点拿不到新 `latest.json`，对用户零影响。

## 6. 自动更新机制（Tauri 官方推荐）

用户安装一次后持续获得更新，无需反复手动下载：

- **签名**：Ed25519（`tauri signer generate` 生成；公钥在 `tauri.conf.json` 的 `plugins.updater.pubkey`，提交仓库；私钥在 GitHub Secrets `TAURI_SIGNING_PRIVATE_KEY` + `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`，绝不进仓库）。签名校验在 updater 中**不可关闭**。
- **端点**：`https://github.com/<owner>/deskwarden/releases/latest/download/latest.json`（静态 JSON，tauri-action 自动生成：version / notes / pub_date / 平台产物 URL + 签名）。
- **应用侧**：`updater_check` / `updater_install` / `updater_relaunch`（`src-tauri/src/commands/updater.rs`）；前端 UpdateDialog 提示更新。
- **密钥轮换**：生成新密钥对 → 更新 `tauri.conf.json` pubkey → 旧版本用户需重装一次（updater 拒绝验签失败的更新）→ 之后全部走新密钥。轮换窗口内的新 release 必须用与当前 pubkey 匹配的私钥签名。
- **约束**：`bundle.createUpdaterArtifacts: true` 必须保持开启；签名私钥丢失 = 无法再发更新（立即轮换，不要拖）。

## 7. Windows 构建与分发

- 产物：NSIS（`installMode: currentUser`，装到 `%LOCALAPPDATA%\\Programs\\`，无需管理员权限）。
- SmartScreen：第一版不做代码签名，secrets `WINDOWS_CERTIFICATE` / `WINDOWS_CERTIFICATE_PASSWORD` 预留接口，未来有证书即启用。
- 分发渠道：仅 GitHub Releases。

## 8. 本地验证（推送前强制）

GitHub Actions 的 workflow 改动必须先在本地验证，避免"推送 → CI 红 → 反复调试"：

```powershell
# 一键：actionlint 静态检查 + act dry-run（全部 workflow）+ act 实跑 metadata job
./scripts/local-ci.ps1

# 单独跑：
# actionlint（静态：语法/表达式类型/action 输入/shellcheck/脚本注入）
.local/tools/actionlint/actionlint.exe -color

# act dry-run（校验 workflow 正确性，不起容器）
.local/tools/act/act.exe -n -W .github/workflows/release.yml

# act 实跑 release.yml 的 metadata job（ubuntu 镜像，tag 事件）
.local/tools/act/act.exe -j metadata -W .github/workflows/release.yml `
  -P ubuntu-latest=ghcr.io/catthehacker/ubuntu:full-latest `
  -e .github/workflows/test-events/release-tag-push.json
```

- **前置**：Docker Desktop（`winget install Docker.DockerDesktop`）+ act（`winget install nektos.act` 或 `.local/tools/act/act.exe`）。
- **拉镜像慢/超时**：给 Docker 配置 registry 镜像源（`C:\ProgramData\Docker\config\daemon.json` 的 `registry-mirrors`，如 `docker.1ms.run` / `docker.1panel.live` 等国内可用源），改完重启 Docker Desktop；act 首跑会拉 `catthehacker/ubuntu:full-latest`（数 GB），配好镜像源后明显加速。
- **act 覆盖范围**：Linux job（metadata、quality frontend）完整实跑；Windows build job 仅 dry-run 校验（Linux Docker 无法模拟 Windows runner，cargo 的 `#[cfg(windows)]` 依赖在 Linux 容器编不过——这是 act 的已知边界，不是 workflow 问题）。build job 的正确性由 actionlint + metadata 实跑 + 首次真实 tag 冒烟共同保证。
- **事件文件**：`release-tag-push.json` 提供 `refs/tags/v0.2.0` 事件（act 用 `-e` 注入）。

## 9. Secrets 清单

| Secret                                                 | 用途                           | 状态        |
| ------------------------------------------------------ | ------------------------------ | ----------- |
| `GITHUB_TOKEN`                                         | tauri-action 上传 release 资产 | ✅ 自动提供 |
| `TAURI_SIGNING_PRIVATE_KEY`                            | updater 产物 Ed25519 签名      | ✅ 已配置   |
| `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`                   | 私钥口令                       | ✅ 已配置   |
| `WINDOWS_CERTIFICATE` / `WINDOWS_CERTIFICATE_PASSWORD` | Windows 代码签名               | ⏸ 预留空    |

> **配置方式坑**：PowerShell 管道（`Get-Content key.txt | gh secret set NAME`）会给 secret 注入编码脏字节，CI 里 tauri 报 `failed to decode base64 secret key: Invalid symbol`。用字节精确方式：`cmd /c "gh secret set NAME --repo <owner>/<repo> < key.txt"`；私钥文件本身不能有 BOM。

禁止把私钥写进仓库、CI 日志或 `.env`（Tauri 文档明确：updater 私钥不能放 .env，必须走 CI secret）。

## 10. 失败与回滚

- **构建失败**：不要删 tag。修复 → 合并 → 用更高 patch 版本重发（`release.py` 拒绝已存在的 tag，天然防重复）。
- **发错版本/内容**：DRAFT 未 Publish 时对用户无影响；已 Publish 的 release 不可变（GitHub 限制），只能靠下一个版本修正，并在 CHANGELOG 说明。
- **updater 推送的版本有严重 bug**：立即发修复版（updater 会继续按 latest.json 升级）；无法热修时回滚到 pubkey 轮换前的最后一个可用签名私钥重新签名发布。
- **本地 gate 失败**：修到 `local-ci.ps1` 与 `prek run --all-files` 全绿再推送。

## 11. 验收标准

- [ ] `RELEASE.md`、`skills/releasing/SKILL.md`、`scripts/local-ci.ps1` 存在且与 workflow 一致
- [ ] `actionlint` 对 `.github/workflows/` 零告警
- [ ] `act -n` 对全部 workflow 通过；`act -j metadata` 实跑通过
- [ ] `release.yml` 的 metadata job 能拦住"tag 版本 ≠ 仓库版本"的错误发版（act 实跑验证）
- [ ] `release.py` 全流程通过（bump → 同步 → 提交 → tag），且 prek gate 与 CI 同款通过
- [ ] CHANGELOG.md 为手写条目；`release.py` 在无条目时拒绝发版（本地验证）
- [ ] metadata job 能从 CHANGELOG.md 提取 tag 版本段落作为 release body（act 实跑验证）；段落缺失时 workflow 失败
- [ ] 真实 tag 触发后：DRAFT Release 含 NSIS + `.sig` + `latest.json`，notes 为 changelog 段落而非 commit 列表，三处版本一致
- [ ] 应用内 updater_check 能发现新版本并完成下载 → 验签 → 安装 → 重启
- [ ] 私钥不在仓库（`git grep -l "TAURI_SIGNING" -- . ':!*.md'` 仅文档命中）
