---
name: releasing
description: 发版与发布（release）操作手册。当用户要求发版、打 tag、发布新版本、写或 review CHANGELOG、验证 GitHub Actions workflow、调试 release.yml / quality.yml、或处理 updater / latest.json / GitHub Release 时使用。基于 RELEASE.md 的发版规范执行完整发版流程。
---

# Releasing Skill（发版操作手册）

> 依据：`RELEASE.md`（发版规范）、`docs/packaging.md`（打包/更新）、`docs/development.md`（CI）。
> 铁律：**任何推送前本地必须全绿**（`./scripts/local-ci.ps1` + `prek run --all-files`）；**绝不绕过 hooks**（不 `--no-verify`、不 `--no-hooks`）；**绝不把签名私钥写进仓库或日志**；**release notes 只来自手写 CHANGELOG.md，绝不自动提取 commit 信息**。

## 何时使用

- 发新版本（stable / prerelease）
- 写或 review CHANGELOG.md 条目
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
3. **手写 changelog 条目 + review**（强制门禁，见「Changelog 写作规范」）：
   - 从 `git log v<prev>..HEAD`、本版本改动与 PR 中挑选**用户可感知**的变化
   - 按规范写到 `CHANGELOG.md` 的 `[Unreleased]` 下（Keep a Changelog 六分类，一行一条）
   - 提交（普通 conventional commit，如 `docs(changelog): ...`）
   - **停下来等 review 通过**：用户或指定 reviewer 确认措辞准确后，才进入第 4 步；未通过不得继续
4. **版本 bump + 提交 + tag**：
   - stable：`python scripts/release.py patch | minor | major`
   - prerelease：`python scripts/release.py minor --pre rc.1` 或 `python scripts/release.py --version X.Y.Z-rc.N`
   - `release.py` 校验 changelog 条目存在（缺失即拒绝），把 `[Unreleased]` 归档为 `## [X.Y.Z] - YYYY-MM-DD` 并提交，然后打 tag；tag 已存在时直接报错退出
5. **推送**：`git push origin main --follow-tags`
6. **盯 Release workflow**：确认 `metadata` 与 `build` 两个 job 都成功；DRAFT Release 出现，notes 是 changelog 段落（不是 commit 列表），产物含 `Deskwarden_<ver>_x64-setup.exe` + `.sig` + `latest.json`
7. **人工确认后 Publish**（用户要求发布时）：在 GitHub Release 页面确认产物与更新说明，点 Publish。发布后 updater 端点才会指向新版本

## Changelog 写作规范（GitHub 优秀项目 patterns 沉淀）

### 为什么手写

- Keep a Changelog 的第一原则：changelog 是给**人**看的，不是给机器看的——"别把 git log 倒进 changelog"（keepachangelog.com）。
- GitHub 官方 release notes 只是 PR 列表，发布前仍要人工改成用户语言；且 GitHub Release 不落仓库，仓库内必须保留 CHANGELOG.md（tauri / vite / electron 均如此）。
- 社区共识（tauri、vite、electron、VS Code 等优秀项目的 CHANGELOG）：changelog 记录**对用户发生了什么**，commit log 记录代码如何变化；同一批 commit，编辑掉 refactor / chore / typo，只留用户可感知的变化。
- 本项目曾用 conventional-changelog + commit 列表自动生成 notes，产出的是提交摘要而非用户说明；发布流水线自身的修复（`fix(release): ...`）也混进了用户可见的 notes。现改为手写，CI 只负责提取。

### 格式（Keep a Changelog 1.1.0）

- 根目录 `CHANGELOG.md`，**最新版本在最上**；`## [Unreleased]` 收集未发布条目，发版日由 `release.py` 重命名为 `## [X.Y.Z] - YYYY-MM-DD`（发版日只是改名，不是考古）。
- 六类固定分类，按需省略空类，顺序固定：

  | 分类       | 用于                                   |
  | ---------- | -------------------------------------- |
  | Added      | 新增功能 / 能力                        |
  | Changed    | 现有功能的行为变化（含性能与 UX 改进） |
  | Deprecated | 即将移除的功能                         |
  | Removed    | 已移除的功能                           |
  | Fixed      | 修复的用户可见问题                     |
  | Security   | 安全修复                               |

- 每条一行；句末可带引用（#issue / PR 链接），但句子本身必须独立成立，删掉引用也读得通。
- 每个版本标题在文末放 compare 链接：`[0.2.0]: https://github.com/<owner>/deskwarden/compare/v0.1.0...v0.2.0`；首个版本链到 commits 页。
- **发布历史不可改写**：纠错写进下一个版本的条目，不回改已发布段落。

### 十条写法规则

1. **读者测试**：每条默读 "You can now…"（"你现在可以……"）；追问 "So what?"（那又怎样）——读不通就重写。
2. **写结果，不写过程**：用户能看到什么变化，而不是改了哪个文件 / 函数 / 分支。
3. **修复按症状写**：用户遇到的问题 → 现在的行为；不写内部根因。
4. **一条 = 一个用户可见变化**：同一修复跨多文件时合并成一条最终效果，不按文件拆条。
5. **跳过**：内部 refactor、CI / lint / test 改动、无安全影响的依赖升级、文档错字、发布流水线自身修复（`chore(release)` / `fix(release)` 永不入条目）。
6. **行为变化写清"以前 → 现在"和"用户要做什么"**：设置项、配置路径、快捷键、数据格式变化必须给出操作指引。
7. **只声称已验证的范围**：限定平台 / 场景，不用"全面解决"；区分"改善错误提示"与"根因修复"。
8. **祈使句、现在时**；不以"本版本包含…"开头（标题已说明版本）。
9. **prerelease 如实标注不稳定**；已知问题可写 Known issues，帮助用户区分新 bug 与已知问题。
10. **语言与仓库沟通一致**（本项目 zh 为主，专有名词保留英文）。

### 好 / 坏对照（Deskwarden 语境）

| ✗ commit 视角                                                         | ✓ 用户视角                                         |
| --------------------------------------------------------------------- | -------------------------------------------------- |
| `fix(vault): keep node on the child PATH so the npm bw.cmd shim runs` | 修复：bw CLI 经 npm 全局安装时，填充功能偶发失效。 |
| `feat: add vault cache warmup`                                        | 解锁后首次打开菜单不再等待 vault 同步完成。        |
| `chore(release): v0.2.0-alpha.3`                                      | （跳过——发布流水线自身不入条目）                   |
| `refactor(overlay): extract position helper`                          | （跳过——内部重构，用户无感知）                     |
| `fix(overlay): menu opens off-screen on 125% DPI`                     | 125% 缩放下菜单不再超出屏幕边缘。                  |

### review 检查单（发版前逐项过）

- [ ] 每条回答"用户会看到什么变化"
- [ ] 无实现细节、内部路径、未验证结论、未交付功能
- [ ] 无重复条目（相近措辞已合并）
- [ ] 行为变化写明用户操作与迁移方式
- [ ] 范围与限制如实（只写已验证的平台 / 场景）
- [ ] 版本号、日期正确；已发布历史未被改写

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
| `release.py` 报 "CHANGELOG.md has no entry" | 条目未写或未提交：在 `[Unreleased]` 下写好、提交、**review 通过**后重跑                                                      |
| DRAFT Release notes 是 commit 列表          | tag 指向的提交不含新 workflow：确认 tag 之前已合并含 metadata 提取逻辑的 release.yml（`git merge origin/main` 后再发版）     |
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
- [ ] CHANGELOG.md 含本次条目（**手写**，非生成）；`[Unreleased]` 已归档为版本段落
- [ ] DRAFT / published Release 的 notes 与 CHANGELOG.md 段落一致（CI 提取，非 commit 列表）
