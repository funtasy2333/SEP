import { McpError } from '@modelcontextprotocol/sdk/types.js';
import type {
  ClientCapabilities,
  ReadResourceResult,
  Resource,
  Tool,
} from '@modelcontextprotocol/sdk/types.js';
import { VIEW_SHELL_HTML } from './generated/view-shell';
import { MCP_EDITOR_ORIGINS } from './mcp.constants';
import { TOOL_DEFINITIONS } from './mcp-tool-definitions';

export const UI_EXTENSION = 'io.modelcontextprotocol/ui';
export const VIEW_MIME_TYPE = 'text/html;profile=mcp-app';
export const VIEW_RESOURCE_URI = 'ui://ses/document-view';

export function supportsView(caps: ClientCapabilities): boolean {
  const ui = caps.extensions?.[UI_EXTENSION];
  return (
    !!ui &&
    'mimeTypes' in ui &&
    Array.isArray(ui.mimeTypes) &&
    ui.mimeTypes.includes(VIEW_MIME_TYPE)
  );
}

export function toolsForClient(
  caps: ClientCapabilities,
  enabled: boolean,
): Tool[] {
  // 不修改原有定义，也不把 UI 会话的元数据留给之后的请求。
  const tools = structuredClone([...TOOL_DEFINITIONS]);
  if (!enabled || !supportsView(caps)) return tools;

  for (const tool of tools) {
    tool._meta = {
      ...tool._meta,
      ui: {
        visibility: ['model'],
        ...(tool.name === 'open_document_view' && {
          resourceUri: VIEW_RESOURCE_URI,
        }),
      },
    };
  }
  return tools;
}

export function listViewResources(): Resource[] {
  return [
    {
      uri: VIEW_RESOURCE_URI,
      name: 'SES 文档视图',
      mimeType: VIEW_MIME_TYPE,
    },
  ];
}

/** 静态外壳可预取。会话 ID 留给后续需要核对身份的动态资源。 */
export async function readViewResource(
  uri: string,
  _sessionId: string,
): Promise<ReadResourceResult> {
  if (uri !== VIEW_RESOURCE_URI)
    throw new McpError(-32002, 'Resource not found');
  return {
    contents: [
      {
        uri,
        mimeType: VIEW_MIME_TYPE,
        text: VIEW_SHELL_HTML,
        _meta: {
          ui: {
            csp: {
              frameDomains: [...MCP_EDITOR_ORIGINS],
              connectDomains: [...MCP_EDITOR_ORIGINS],
            },
          permissions: { clipboardWrite: {} },
          },
        },
      },
    ],
  };
}
