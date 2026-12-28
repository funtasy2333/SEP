# CLAUDE.md

请遵循本插件根目录的 [AGENTS.md](AGENTS.md) 与 [PLUGIN.md](PLUGIN.md)。

- 统一入口技能：`skills/standard-expert/SKILL.md`
- SES 文档编辑技能：`skills/ses-editor/SKILL.md`
- MCP 服务名：`ses`（由 `.claude-plugin/mcp.json` 单一注册，工具发现不启动 SES）
- 专家经验与纪要写入用户可写目录（`SES_USER_KNOWLEDGE_DIR` / `~/.ses/standard-expert/`），禁止修改插件缓存。
