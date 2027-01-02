# 开发与验证

## 工具链

Node ≥22、pnpm 11（`packageManager` 固定 `pnpm@11.0.0`）、Cargo（Rust edition 2021）、prek ≥0.4（`pipx install prek`）。前端依赖用 pnpm 安装，Rust 依赖在 `src-tauri/`。真实端到端栈另需 Docker（compose）。

## 常用命令

```bash
pnpm tauri dev          # 运行完整应用（前端 + Rust）
pnpm dev                # 仅 Vite 开发服务器（5173）
pnpm tauri build        # 构建 NSIS 安装包
pnpm test               # vitest run
pnpm test:coverage      # vitest run --coverage
pnpm test:rust          # cargo test（src-tauri crate）
pnpm test:e2e           # Playwright 浏览器端到端（tests/e2e）
prek install            # 安装 pre-commit / pre-push / commit-msg 钩子
prek run --all-files    # fmt + lint + check（与 CI 相同）
prek run --all-files --stage pre-push   # 追加 vitest / cargo test / site build
python scripts/check_doc_budget.py      # 文档词数预算检查（也被 prek 调用）
./scripts/e2e.ps1 up    # 起真实端到端栈（Vaultwarden/Caddy + Mailpit + seeder + chrony）
./scripts/e2e.ps1 test  # 对真实栈跑 cargo e2e_*（--ignored）测试
```

## 质量门

`prek.toml`、`src-tauri/prek.toml`、`site/prek.toml` 是质量门唯一来源，CI 与钩子只调用 prek，分三组：

- fmt：内置空白/EOF/换行修复、prettier、`oxlint --fix`、rustfmt。生成文件（`pnpm-lock.yaml`、`Cargo.lock`、`tauri.conf.json`、`src-tauri/gen/`）豁免。
- lint：oxlint、`tsc --noEmit`、`cargo clippy --all-targets -- -D warnings`、site 类型检查。
- check：内置只读检查、actionlint、冻结锁文件、版本三方同步、AGENTS/CLAUDE 同步、文档预算；pre-push 阶段追加 `vitest run --coverage`、`cargo test`、site build。
- `frontend-dist-placeholder` 钩子运行 `scripts/ensure_frontend_dist.py`，为 `tauri::generate_context!()` 创建占位 `dist/`（Rust CI job 不构建前端）。

AI 工具钩子（`.claude/`、`.zcode/`、`.codex/`、`.opencode/`）只是 prek 适配器：编辑后跑 `prek run --group fmt --files <file>`，停止时跑 `prek run --group lint --all-files`。

## 测试布局

- 前端单测：Vitest + Testing Library + jsdom（`vitest.config.ts`），对 `src/` 强制 statements/branches/functions/lines 100% 覆盖率；`tests/setup.ts` mock `@tauri-apps/api` 的 `invoke` 与 `listen`，并补 `matchMedia` 等浏览器 API。测试与源码共置（`*.test.ts(x)`），覆盖错误 schema 与映射、overlay 过滤与状态机、设置/诊断/主题流程等。
- 浏览器端到端：Playwright（`playwright.config.ts`，`tests/e2e/`）在 Vite 开发服务器上用 `tauri-mock.ts` 模拟 Tauri IPC，按真实窗口尺寸跑 `main.spec.ts`（700×520）、`overlay.spec.ts`（420×400）与 `visual.spec.ts`；不启动真实应用。
- Rust 单测：与模块共置的 `#[cfg(test)]`，覆盖错误码表完整性、`cli.rs` 信封解析与失败分类、诊断与传输分类、缓存语义、弹窗几何用例、秘密加解密、键序列（`InputOps` mock）、脱敏与日志管道、配置默认值与迁移。
- Rust 集成测试：`src-tauri/tests/` 含 `logging_pipeline.rs`、`bw_command_logging.rs`（日志/脱敏管道）与需要真实栈的 `e2e_vault.rs`、`e2e_two_factor.rs`、`e2e_email_two_factor.rs`；后者默认 `#[ignore]`，由 `./scripts/e2e.ps1 test` 设置 `DESKWARDEN_E2E=1`、服务器/CA 环境变量与种子凭据后运行。
- 真实端到端栈：`e2e/` 是 docker compose 项目（Caddy HTTPS 私有 CA 后的 Vaultwarden、Mailpit、API seeder、chrony），`scripts/e2e.ps1` 负责 `up`/`trust-ca`/`test`/`build`/`install`/`launch`/`doctor`/`hyperv`，细节见 `e2e/README.md`。绝不指向真实 vault。

## CI

- `.github/workflows/quality.yml`：PR 与 push 到 main 触发（忽略仅文档改动）；`frontend` job 在 ubuntu 跑 `prek run --all-files --skip src-tauri/`，`rust` job 在 windows-latest 跑 `prek run --all-files src-tauri/`，两者都补跑 pre-push 阶段。
- `.github/workflows/release.yml`：标签触发的发布流水线，见 [packaging.md](packaging.md)。
- 发布前本地验证：`scripts/local-ci.ps1`（actionlint + act 对 workflow 的 dry-run 与 metadata job 实跑），步骤见 `RELEASE.md`。

## 脚本

`scripts/` 下除 `local-ci.ps1`、`e2e.ps1`（PowerShell 编排）外均为 Python：`sync-agents.py`（保持 `CLAUDE.md` 与 `AGENTS.md` 字节一致）、`sync_version.py`（三方版本同步与 `--check`）、`ensure_frontend_dist.py`（占位 `dist/`）、`release.py`（发版）、`check_doc_budget.py`（文档预算）、`log_summary.py`（把每日 JSON 日志汇总为可读时间线，支持 `--level`/`--grep`/`--last`）。
