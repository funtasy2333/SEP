import { BadRequestException, Injectable } from '@nestjs/common';
import { ErrorCode, McpError } from '@modelcontextprotocol/sdk/types.js';
import type {
  CallToolResult,
  ClientCapabilities,
  ReadResourceResult,
  Resource,
  Tool,
} from '@modelcontextprotocol/sdk/types.js';
import { VIEW_PREVIEW_TOOL, VIEW_SESSION_TOOL, type DocRef } from '@ses/shared';
import { DocumentService } from '../document/document.service';
import { VIEW_SHELL_HTML } from './generated/view-shell';
import { errorResult, toErrorBody } from './mcp-errors';
import { MCP_EDITOR_ORIGINS } from './mcp.constants';
import { TOOL_DEFINITIONS } from './mcp-tool-definitions';
import {
  findViewDocument,
  viewNonceSchema,
  viewRefSchema,
} from './view-identity';
import { buildViewPreview, previewCursorSchema } from './view-preview';
import { ViewTicketsService } from './view-tickets.service';

export const UI_EXTENSION = 'io.modelcontextprotocol/ui';
export const VIEW_MIME_TYPE = 'text/html;profile=mcp-app';
export const VIEW_RESOURCE_URI = 'ui://ses/document-view';
export { VIEW_PREVIEW_TOOL, VIEW_SESSION_TOOL };
const RESOURCE_NOT_FOUND = -32002;
const viewKinds = ['status', 'view-session', 'document-preview'] as const;

const sessionArgs = viewRefSchema.extend({ nonce: viewNonceSchema.optional() });
const sessionDefinition: Tool = {
  name: VIEW_SESSION_TOOL,
  description: '仅供 SES 卡片核对文档状态或为当前窗口握手申请一次性票据。',
  inputSchema: {
    type: 'object',
    properties: {
      documentId: { type: 'integer', minimum: 1 },
      uid: { type: 'string' },
      nonce: { type: 'string', pattern: '^[A-Za-z0-9_-]{16,128}$' },
    },
    required: ['documentId', 'uid'],
    additionalProperties: false,
  },
  annotations: { readOnlyHint: true, openWorldHint: false },
  _meta: { ui: { visibility: ['app'] } },
};

const previewArgs = viewRefSchema.extend({
  cursor: previewCursorSchema.optional(),
});
const previewDefinition: Tool = {
  name: VIEW_PREVIEW_TOOL,
  description:
    '读取当前 SES 卡片的受限只读预览。返回按条款定位的纯文本和下一页游标。',
  inputSchema: {
    type: 'object',
    properties: {
      documentId: { type: 'integer', minimum: 1 },
      uid: { type: 'string' },
      cursor: { type: 'string' },
    },
    required: ['documentId', 'uid'],
    additionalProperties: false,
  },
  annotations: { readOnlyHint: true, openWorldHint: false },
  _meta: { ui: { visibility: ['app'] } },
};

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
  const tools: Tool[] = structuredClone([...TOOL_DEFINITIONS]);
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
  tools.push(
    structuredClone(previewDefinition),
    structuredClone(sessionDefinition),
  );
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

/** 静态外壳可预取。动态资源由 ViewResourcesService 按活动会话读取。 */
export async function readViewResource(
  uri: string,
  _sessionId: string,
): Promise<ReadResourceResult> {
  if (uri !== VIEW_RESOURCE_URI)
    throw new McpError(RESOURCE_NOT_FOUND, 'Resource not found');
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

function parseViewUri(uri: string) {
  const match =
    /^ses:\/\/(status|view-session|document-preview)\/([1-9][0-9]{0,15})\/([A-Za-z0-9_-]{1,128})(?:\?(.*))?$/.exec(
      uri,
    );
  if (!match || match[0] !== uri)
    throw new McpError(ErrorCode.InvalidParams, '无效的视图资源地址');
  const [, kind, id, uid, query] = match;
  const parsed = viewRefSchema.safeParse({ documentId: Number(id), uid });
  if (!parsed.success)
    throw new McpError(ErrorCode.InvalidParams, '无效的文档定位');
  const ref = parsed.data;

  if (kind === 'status' && query === undefined) return { kind, ref } as const;
  if (kind === 'view-session') {
    const nonce = viewNonceSchema.safeParse(
      query?.startsWith('nonce=') ? query.slice(6) : undefined,
    );
    if (nonce.success) return { kind, ref, nonce: nonce.data } as const;
  }
  if (kind === 'document-preview') {
    if (query === undefined) return { kind, ref, cursor: undefined } as const;
    const cursor = previewCursorSchema.safeParse(
      query.startsWith('cursor=') ? query.slice(7) : undefined,
    );
    if (cursor.success) return { kind, ref, cursor: cursor.data } as const;
  }
  throw new McpError(ErrorCode.InvalidParams, '无效的视图资源参数');
}

function viewStatus(
  ref: DocRef,
  doc: { revision: number; archivedAt?: Date | null },
) {
  return {
    ...ref,
    revision: doc.revision,
    archivedAt: doc.archivedAt?.toISOString() ?? null,
  };
}

@Injectable()
export class ViewResourcesService {
  constructor(
    private readonly documents: DocumentService,
    private readonly tickets: ViewTicketsService,
  ) {}

  async preview(ref: DocRef, cursor?: string) {
    return buildViewPreview(
      await findViewDocument(this.documents, ref),
      ref,
      cursor,
    );
  }

  async callPreview(args: unknown): Promise<CallToolResult> {
    try {
      const parsed = previewArgs.safeParse(args);
      if (!parsed.success) throw new BadRequestException('无效的预览参数');
      const { cursor, ...ref } = parsed.data;
      const preview = await this.preview(ref, cursor);
      return {
        content: [{ type: 'text', text: '已读取只读预览。' }],
        structuredContent: preview,
      };
    } catch (error) {
      return errorResult(toErrorBody(error));
    }
  }

  /** 不代理资源的宿主仅通过 App 专用工具取票。票据只在返回给视图的 _meta 中。 */
  async callSession(
    args: unknown,
    sessionId: string,
    active: () => boolean,
  ): Promise<CallToolResult> {
    try {
      const parsed = sessionArgs.safeParse(args);
      if (!parsed.success) throw new BadRequestException('无效的视图会话参数');
      const { nonce, ...ref } = parsed.data;
      const doc = await findViewDocument(this.documents, ref);
      if (!active())
        return errorResult({ status: 403, message: 'MCP 会话已结束' });
      if (nonce) {
        return {
          content: [{ type: 'text', text: '已为当前视图签发一次性票据。' }],
          _meta: { viewTicket: this.tickets.issue(ref, sessionId, nonce) },
        };
      }
      return {
        content: [{ type: 'text', text: '已核对文档状态。' }],
        structuredContent: viewStatus(ref, doc),
      };
    } catch (error) {
      return errorResult(toErrorBody(error));
    }
  }

  async read(
    uri: string,
    sessionId: string,
    active: () => boolean,
  ): Promise<ReadResourceResult> {
    if (!viewKinds.some((kind) => uri.startsWith(`ses://${kind}/`)))
      return readViewResource(uri, sessionId);
    if (!active())
      throw new McpError(ErrorCode.InvalidRequest, 'MCP 会话尚未就绪');
    const request = parseViewUri(uri);
    const { ref } = request;
    try {
      const doc = await findViewDocument(this.documents, ref);
      // 查库期间会话可能已被淘汰或关闭，不能为该会话留下新票据。
      if (!active())
        throw new McpError(ErrorCode.InvalidRequest, 'MCP 会话已结束');
      const result =
        request.kind === 'status'
          ? viewStatus(ref, doc)
          : request.kind === 'view-session'
            ? this.tickets.issue(ref, sessionId, request.nonce)
            : buildViewPreview(doc, ref, request.cursor);
      return {
        contents: [
          { uri, mimeType: 'application/json', text: JSON.stringify(result) },
        ],
      };
    } catch (error) {
      if (error instanceof McpError) throw error;
      const body = toErrorBody(error);
      const code =
        body.status === 404
          ? RESOURCE_NOT_FOUND
          : body.status === 400
            ? ErrorCode.InvalidParams
            : body.status === 409
              ? -32000
              : ErrorCode.InternalError;
      throw new McpError(code, body.message, { code: body.code });
    }
  }
}
