import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { ServiceUnavailableException } from '@nestjs/common';
import type { ViewResult } from '@ses/shared';
import type { DocumentEntity } from '../document/document.entity';
import { DEFAULT_EDITOR_BASE_URL, MCP_EDITOR_ORIGINS } from './mcp.constants';
import { jsonResult } from './mcp-errors';

const EMBED_ORIGINS = new Set<string>(MCP_EDITOR_ORIGINS);

/** 创建工具也使用此前缀，必须在落库前校验，错误中不回显配置。 */
export function editorBaseUrl(): string {
  const base =
    process.env.SES_EDITOR_BASE_URL?.trim() || DEFAULT_EDITOR_BASE_URL;
  const url = URL.canParse(base) ? new URL(base) : undefined;
  if (
    !url ||
    !/^https?:\/\/[^/]/i.test(base) ||
    /[\\?#\r\n\t]/.test(base) ||
    url.username ||
    url.password
  ) {
    throw new ServiceUnavailableException({
      code: 'invalid-editor-base-url',
      message:
        'SES_EDITOR_BASE_URL 应为不含凭据、查询参数和片段的 HTTP(S) 地址',
    });
  }
  return url.href.replace(/\/+$/, '');
}

/** 只查已持久化的编辑器节点，不规范化正文，也不在重复 ID 中猜测目标。 */
function hasUniqueNode(content: unknown, nodeId: string): boolean {
  const pending = [content];
  let found = false;
  while (pending.length) {
    const node = pending.pop();
    if (!node || typeof node !== 'object') continue;
    const attrs = 'attrs' in node && node.attrs;
    if (
      attrs &&
      typeof attrs === 'object' &&
      'nodeId' in attrs &&
      attrs.nodeId === nodeId
    ) {
      if (found) return false;
      found = true;
    }
    if ('content' in node && Array.isArray(node.content)) {
      for (const child of node.content) pending.push(child);
    }
  }
  return found;
}

export function documentViewResult(
  doc: DocumentEntity,
  nodeId?: string,
): CallToolResult {
  if (!doc.uid?.trim()) {
    throw new ServiceUnavailableException({
      code: 'missing-document-uid',
      message: '文档缺少稳定标识，无法打开。请检查文档库并重启 SES。',
    });
  }

  const editor = new URL(`${editorBaseUrl()}/editor/${doc.id}`);
  const view: ViewResult = {
    documentId: doc.id,
    uid: doc.uid,
    title: doc.title,
    revision: doc.revision,
    editorUrl: editor.href,
  };
  if (nodeId && hasUniqueNode(doc.content, nodeId)) view.nodeId = nodeId;
  if (EMBED_ORIGINS.has(editor.origin)) {
    editor.searchParams.set('embed', 'mcp-app');
    if (view.nodeId) editor.searchParams.set('node', view.nodeId);
    view.embedUrl = editor.href;
  }

  const result = jsonResult(view);
  if (nodeId && !view.nodeId) {
    result.content.push({
      type: 'text',
      text: '目标节点不存在或 ID 重复，将从文档顶部打开。',
    });
  }
  result.content.push({
    type: 'text',
    text: `[在 SES 工作台打开](<${view.editorUrl}>)`,
  });
  return result;
}
