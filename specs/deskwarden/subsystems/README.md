# 子系统参考

每个领域一页，描述当前接口、数据形状、默认值与失败模式。建议从 [vault.md](vault.md) 开始。

| 文档 | 范围 |
| --- | --- |
| [vault.md](vault.md) | `bw.exe` 调用、登录与两步验证、会话、缓存、vault 命令、数据模型 |
| [security.md](security.md) | 秘密类型、进程加固、WebView 边界与残余风险 |
| [overlay.md](overlay.md) | overlay 窗口、召唤、锚点级联、定位算法、失焦与宽限期 |
| [autofill.md](autofill.md) | 焦点恢复、填充序列、SendInput 注入与错误 |
| [config.md](config.md) | TOML 与 store 双层、字段、默认值、迁移、运行时消费情况 |
| [errors.md](errors.md) | `AppError`、错误码表、序列化、前端映射 |
| [i18n.md](i18n.md) | 前端 i18next 与后端文案表 |
| [telemetry.md](telemetry.md) | 日志、脱敏、指标、清理 |
| [frontend.md](frontend.md) | 路由、状态层、主窗口与 overlay 交互、快捷键 |
| [packaging.md](packaging.md) | 构建配置、版本真源、发布流水线与 updater |

决策与取舍见 [decisions/](../decisions/README.md)。
