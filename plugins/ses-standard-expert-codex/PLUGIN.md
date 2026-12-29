# SES 标准化专家插件运行约定

本文件适用于通过 **Codex**、**Claude Code**、**Antigravity**、**WorkBuddy（CodeBuddy）** 或 **Open Agent Plugins v1.1.0** 加载本插件的所有宿主。

## 1. 路径解析

1. 从实际加载的 `skills/<技能名>/SKILL.md` 所在目录向上两级确定插件根目录；不要用当前工作目录代替，不硬编码本机路径。
2. 插件安装缓存**严格只读**，不得修改缓存中的 `skills/`、`wiki/`、`scripts/` 或清单文件。

## 2. 三类知识与数据目录隔离

| 类别 | 位置 | 权限 | 说明 |
|---|---|---|---|
| 随包公开知识 | `<PLUGIN_ROOT>/wiki/concepts/`、`wiki/INDEX.md` | 只读 | 随插件分发，离线可用 |
| 外部受限原文 | `SES_KNOWLEDGE_DIR` → `~/.ses/plugin-config.json` (`knowledgeDir`) | 只读 | 用户自有标准原文/书籍 OCR/指南，**不随包分发** |
| 用户可写经验库 | `SES_USER_KNOWLEDGE_DIR` → `~/.ses/plugin-config.json` (`userKnowledgeDir`) → `~/.ses/standard-expert/` | 可写 | 专家纪要、经验积累、待合并规则，升级/卸载均保留 |

可用 `node <PLUGIN_ROOT>/scripts/ses-knowledge.cjs status` 检查当前解析结果。

## 3. 本地 SES 连接与按需启动

- 本插件通过单一 MCP 服务名 `ses` 桥接本地 SES 安装目录（`scripts/ses-plugin-mcp.cjs`）。
- 定位顺序：`SES_HOME` → `~/.ses/plugin-config.json` (`sesHome`) → macOS / Windows 最近一次成功启动的目录 → SES 快捷方式 → 本地安装过依赖或运行过的 SEP 源码仓 → 平台默认安装目录。
- **工具发现与卡片预取不启动 SES**；仅在首次业务调用时按需启动。
- 纯标准化知识问答不启动、不调用 SES；涉及 SES 文档操作时再按需调用 `ses-editor` 技能。
- 本体缺失或版本不匹配时仍保留离线发现，业务调用返回结构化 503（`ses-not-found` / `ses-version-mismatch`）。

## 4. 证据不足护栏

- 缺失外部本地 `raw/` 原文时，必须明确标注“依据不足 / 未核对原文”，不得将未核实内容当作审查依据，不得虚构标准编号或条款号。
- 涉及库外标准状态核实时，遵循 [AGENTS.md](rules/AGENTS.md) 中的国家数字标准馆核实规则。

## 5. 文档安全与升级保留

- 用户源稿保持不变；SES 写入一律经 MCP 或 `bin/ses-batch` 走服务层，禁止直写数据库。
- 停用或卸载本插件不会删除用户的 SES 文档、数据库、`~/.ses/plugin-config.json`、外部知识目录及用户经验库。
