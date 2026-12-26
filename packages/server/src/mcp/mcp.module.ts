import { ViewInstanceService } from './view-instance.service';
import { Module } from '@nestjs/common';
import { DocumentOpsModule } from '../document-ops/document-ops.module';
import { DocumentModule } from '../document/document.module';
import { ExportModule } from '../export/export.module';
import { TemplateModule } from '../template/template.module';
import {
  DEFAULT_MCP_SESSION_OPTIONS,
  MCP_APPS_ENABLED,
  MCP_SESSION_OPTIONS,
  McpSessionService,
  type McpSessionOptions,
} from './mcp-sessions.service';
import { McpToolsService } from './mcp-tools.service';
import { McpController } from './mcp.controller';
import { ViewResourcesService } from './view-resources';
import { ViewTicketController } from './view-ticket.controller';
import { ViewTicketsService } from './view-tickets.service';

/** MCP 服务（WP9.3）：`/mcp` 端点、会话管理与工具。写入全部经 DocumentOpsService / DocumentService，导出与校验经 ExportService。 */
@Module({
  imports: [DocumentModule, DocumentOpsModule, ExportModule, TemplateModule],
  controllers: [McpController, ViewTicketController],
  providers: [
    McpSessionService,
    ViewInstanceService,
    McpToolsService,
    ViewResourcesService,
    { provide: MCP_SESSION_OPTIONS, useValue: DEFAULT_MCP_SESSION_OPTIONS },
    {
      provide: ViewTicketsService,
      useFactory: (options: McpSessionOptions) =>
        new ViewTicketsService(options.now),
      inject: [MCP_SESSION_OPTIONS],
    },
    {
      provide: MCP_APPS_ENABLED,
      useFactory: (instance: ViewInstanceService) => instance.info.appsEnabled,
      inject: [ViewInstanceService],
    },
  ],
})
export class McpModule {}
