---
name: standard-expert
description: SES 标准化专家总入口。用于标准化知识问答、标准起草、标准体系构建、技术审查、文档格式检查、专家经验沉淀，以及 SES 文档的打开、导入外部稿件、编辑、校验、导出与批处理。普通非标准化任务不触发。
---

# SES 标准化专家

按任务**最小按需路由**，不要一次性加载全部专业资料或启动无关服务。

| 任务类型 | 路由入口 | 是否需要 SES |
|---|---|---|
| 纯标准化知识问答 | 先读 [PLUGIN.md](../../PLUGIN.md)、[wiki/INDEX.md](../../wiki/INDEX.md)，再查 `wiki/concepts/` 与外部本地 `raw/` | **否**（不启动 SES） |
| 打开 / 浏览 / 导入外部稿件 / 编辑 / 导出 / 批处理 SES 文档 | [ses-editor](../ses-editor/SKILL.md) | **是**（按需启动，不加载整套专业资料） |
| 起草、完善标准草案 | [standard-editor](../standard-editor/SKILL.md)（写入 SES 时协同 [ses-editor](../ses-editor/SKILL.md)） | 按需 |
| 构建、调整标准体系 | [standard-system-construct](../standard-system-construct/SKILL.md) | 否 |
| 技术审查、编制说明审查（含“仅改起草问题保留技术指标”） | [standard-review](../standard-review/SKILL.md)（需改稿时协同 [ses-editor](../ses-editor/SKILL.md)） | 仅涉及 SES 稿件时 |
| 录入专家评审纪要、沉淀经验 | [standard-review-trainer](../standard-review-trainer/SKILL.md)（写入用户可写目录，不改插件缓存） | 否 |
| `.docx` 文档格式规范性审查 | [doc-format-review](../doc-format-review/SKILL.md) | 否 |

## 证据边界

- 外部标准原文与书籍 OCR（`raw/`）不随公开插件分发；未配置外部本地知识目录或缺失目标原文时，必须明确提示“依据不足 / 未核对原文”，不得将未核实内容作为审查依据。
- 涉及库外标准状态与基本信息时，按 [AGENTS.md](../../rules/AGENTS.md) 核实规则处理。
