# Changelog

## 1.0.4

- 修复 Windows 宿主后台拉起插件 MCP 桥接（`ses-plugin-mcp.cjs`）时委托启动本地 `ses-mcp.cjs` 缺少 `windowsHide: true` 导致反复弹出终端黑窗的问题（覆盖直接委托与延迟升级委托两条路径）。

## 1.0.3

- Antigravity 从 `rules/AGENTS.md` 加载专家规则，其他宿主发行包保留根级入口。
- 将标准审查的 DOCX 和 PDF 预处理说明拆为按需读取的参考文件，避免 Antigravity 截断报告和写入授权流程。
- 补充 GitHub、解压目录和手动安装方法。

## 1.0.2

- macOS 与 Windows 启动器统一登记最近一次成功启动的安装位置。插件可从旧版 SES.app 或 SES.lnk 恢复路径。
- 自动定位跳过宿主市场缓存和未经安装的源码副本，保留手动路径优先级。
- 两个平台的发布检查从独立插件 ZIP 调用 `list_documents`，分别验证启动登记和快捷方式。

## 1.0.1

- Codex 市场使用独立目录，保留通用包的 Open Agent Plugins 1.1.0 清单。新增 Codex `plugin/read` 回归测试。
- WorkBuddy 增加根级 `.mcp.json`，与 CodeBuddy 使用相同的 `ses` 桥接配置。
- Windows 可读取新版 SES 启动器记录的安装位置。旧版启动器用户可用 `ses-locate.cjs --set-home` 指定安装目录。

## 1.0.0 (2026-12-28)

- 首次以 SEP 仓库内独立维护、独立发版的一体化插件形式发布（Issue #179）。
- 基于 Codex 已安装的 `standard-expert@standard-expert-marketplace`（`0.1.0`）完成迁移，严格剔除受限 `wiki/raw/` 原文与本机路径；支持通过外部本地知识目录接入原文、用户可写经验库隔离保存。
- 新增 `ses-editor` 专用技能及由 `docs/wp9-authoring-reference.md` 单源同步的 17 个按需写作参考分片。
- 整合 `standard-review` → 授权筛选 → 身份版本核对 → SES 写入 → 校验 → 回读复核 → 对账报告闭环。
- 提供 `ses-locate.cjs`、`ses-plugin-mcp.cjs`（离线发现 + 按需委托本地 SES）、`ses-knowledge.cjs`、`ses-migrate-check.cjs` 与 `ses-batch.cjs` CLI 批处理工具。
- 支持 **Codex**、**Claude Code**、**Antigravity**、**WorkBuddy（CodeBuddy）** 与 **Open Agent Plugins v1.1.0** 五套清单与独立打包校验脚本。
- 声明兼容 SES 本体版本：`>= 0.4.2` 且 `< 0.6.0`。
