# @ses/server

SES 后端，基于 NestJS、TypeORM 和 SQLite，提供文档与版本管理、模板中心、多格式导出、SSE 变更推送及本地 MCP（含 MCP Apps 视图与按需启动支撑）等服务。

在仓库根目录运行：

```bash
pnpm dev:server
pnpm build:server
pnpm --filter @ses/server test
```

项目介绍和启动方法见[根目录 README](../../README.md)，环境要求见[环境配置指南](../../ENVIRONMENT.md)，MCP 接入见[本地接入 MCP](../../docs/wp9-mcp-local-setup.md)。
