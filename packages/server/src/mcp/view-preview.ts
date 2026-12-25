import { BadRequestException } from '@nestjs/common';
import {
  pmToIr,
  resolve,
  type DocRef,
  type PMJsonNode,
  type Preview,
  type PreviewBlock,
} from '@ses/shared';
import { z } from 'zod';
import type { DocumentEntity } from '../document/document.entity';
import { viewRefSchema } from './view-identity';

const PAGE_BYTES = 64 * 1024;
export const previewCursorSchema = z.string().regex(/^[A-Za-z0-9_-]{1,512}$/);
const cursorSchema = viewRefSchema.extend({
  revision: z.int().nonnegative(),
  block: z.int().nonnegative(),
  offset: z.int().nonnegative(),
});
type Cursor = z.infer<typeof cursorSchema>;

const containerLabels = new Map([
  ['foreword', '前言'],
  ['introduction', '引言'],
  ['bibliography', '参考文献'],
]);
const numberedScopes = new Set(['chapter', 'clause', 'appendix', 'termDef']);

function storedId(node: PMJsonNode): string | undefined {
  const id = node.attrs?.nodeId;
  return typeof id === 'string' &&
    id.trim() &&
    id.length <= 256 &&
    !id.startsWith('__missing-')
    ? id
    : undefined;
}

function inlineText(value: unknown): string | undefined {
  if (!value || typeof value !== 'object' || !('type' in value)) return;
  switch (value.type) {
    case 'text':
      return 'text' in value && typeof value.text === 'string'
        ? value.text
        : undefined;
    case 'hardBreak':
      return '\n';
    case 'image':
    case 'inlineImage':
    case 'figureImage':
      return '[图片]';
    case 'formulaInline':
      return '[公式]';
  }
}

function footnoteBody(content: unknown): string {
  const runs: readonly unknown[] = Array.isArray(content) ? content : [];
  const text = runs.map((run) => inlineText(run) ?? '[片段未显示]').join('');
  return text.trim() ? text : '正文未显示';
}

function previewBlocks(content: DocumentEntity['content']): PreviewBlock[] {
  if (
    !content ||
    typeof content.type !== 'string' ||
    !Array.isArray(content.content)
  )
    return [];
  const root = content as unknown as PMJsonNode;
  const counts = new Map<string, number>();
  const sharedFootnotes = new Set<string>();
  const pending = [root];
  while (pending.length) {
    const node = pending.pop()!;
    const id = storedId(node);
    if (id) {
      counts.set(id, (counts.get(id) ?? 0) + 1);
      if (node.type === 'sharedFootnoteDefinition') sharedFootnotes.add(id);
    }
    for (const child of node.content ?? []) pending.push(child);
  }
  const { labels } = resolve(pmToIr(root).doc);
  const blocks: PreviewBlock[] = [];

  function footnoteNumber(id: unknown): string | undefined {
    if (
      typeof id === 'string' &&
      counts.get(id) === 1 &&
      Object.hasOwn(labels, id)
    ) {
      return labels[id].label.replace(/\)$/, '');
    }
  }

  function previewInline(node: PMJsonNode): string | undefined {
    switch (node.type) {
      case 'footnoteRef':
      case 'sharedFootnoteDefinition': {
        const kind = node.type === 'footnoteRef' ? '脚注' : '共享脚注';
        const number = footnoteNumber(storedId(node));
        return `[${kind}${number ? ` ${number}` : ''}：${footnoteBody(node.attrs?.content)}]`;
      }
      case 'sharedFootnoteRef': {
        const target = node.attrs?.targetId;
        const number =
          typeof target === 'string' && sharedFootnotes.has(target)
            ? footnoteNumber(target)
            : undefined;
        return number ? `[共享脚注 ${number}]` : '[共享脚注未显示]';
      }
      case 'tableFootnoteRef':
        return '[表脚注]';
      default:
        return inlineText(node);
    }
  }

  function collect(node: PMJsonNode, parent: Omit<PreviewBlock, 'text'>) {
    if (['metadataBlock', 'formulaContent'].includes(node.type)) return;
    const ownId = storedId(node);
    const uniqueId = ownId && counts.get(ownId) === 1 ? ownId : undefined;
    const clauseLabel =
      containerLabels.get(node.type) ??
      (numberedScopes.has(node.type)
        ? uniqueId && Object.hasOwn(labels, uniqueId)
          ? labels[uniqueId].label
          : undefined
        : parent.clauseLabel);
    const nodeId = ownId ? uniqueId : parent.nodeId;
    const location = {
      ...(nodeId && { nodeId }),
      ...(clauseLabel && { clauseLabel }),
    };

    const append = (text: string) => {
      if (text) blocks.push({ ...location, text });
    };
    if (node.type === 'formula') append('[公式]');
    if (node.type === 'foreword' || node.type === 'introduction')
      append(clauseLabel ?? '');

    const textRuns: string[] = [];
    for (const child of node.content ?? []) {
      const inline = previewInline(child);
      if (inline !== undefined) textRuns.push(inline);
      else {
        append(textRuns.join(''));
        textRuns.length = 0;
        collect(child, location);
      }
    }
    append(textRuns.join(''));
  }

  collect(root, {});
  return blocks;
}

function invalidCursor(): never {
  throw new BadRequestException({
    code: 'invalid-preview-cursor',
    message: '预览游标无效，请从首页重新读取。',
  });
}

function decodeCursor(value: string): Cursor {
  if (!previewCursorSchema.safeParse(value).success) invalidCursor();
  const bytes = Buffer.from(value, 'base64url');
  if (bytes.toString('base64url') !== value) invalidCursor();
  let raw: unknown;
  try {
    raw = JSON.parse(bytes.toString('utf8'));
  } catch {
    invalidCursor();
  }
  const parsed = cursorSchema.safeParse(raw);
  if (!parsed.success) invalidCursor();
  return parsed.data;
}

function encodeCursor(cursor: Cursor): string {
  return Buffer.from(JSON.stringify(cursor)).toString('base64url');
}

function textEnd(text: string, offset: number, budget: number): number {
  let end = offset;
  for (const char of text.slice(offset)) {
    budget -= Buffer.byteLength(JSON.stringify(char)) - 2;
    if (budget < 0) break;
    end += char.length;
  }
  return end;
}

/** 从持久化正文生成只读文本，不保存修复结果。页大小按实际 JSON 字节数计算。 */
export function buildViewPreview(
  doc: DocumentEntity,
  ref: DocRef,
  cursor?: string,
): Preview {
  const identity = {
    documentId: ref.documentId,
    uid: ref.uid,
    revision: doc.revision,
  };
  const preview: Preview = { ...identity, blocks: [] };
  const blocks = previewBlocks(doc.content);
  let block = 0;
  let offset = 0;
  if (cursor !== undefined) {
    const position = decodeCursor(cursor);
    if (position.documentId !== ref.documentId || position.uid !== ref.uid)
      invalidCursor();
    if (position.revision === doc.revision) {
      ({ block, offset } = position);
      const text = blocks[block]?.text;
      if (
        !text ||
        offset >= text.length ||
        (offset > 0 &&
          /[\uD800-\uDBFF][\uDC00-\uDFFF]/.test(
            text.slice(offset - 1, offset + 1),
          ))
      )
        invalidCursor();
    }
  }

  // 预留最大位置游标的序列化开销，确保标记和转义过的正文一起不超限。
  const max = Number.MAX_SAFE_INTEGER;
  const maxNext = encodeCursor({ ...identity, block: max, offset: max });
  let budget =
    PAGE_BYTES -
    Buffer.byteLength(JSON.stringify({ ...preview, next: maxNext }));
  while (block < blocks.length) {
    const { text, ...location } = blocks[block];
    const overhead =
      Buffer.byteLength(JSON.stringify({ ...location, text: '' })) +
      (preview.blocks.length ? 1 : 0);
    const end = textEnd(text, offset, budget - overhead);
    if (end === offset) break;
    const part = text.slice(offset, end);
    preview.blocks.push({ ...location, text: part });
    if (end < text.length) {
      offset = end;
      break;
    }
    budget -= overhead + Buffer.byteLength(JSON.stringify(part)) - 2;
    block++;
    offset = 0;
  }
  if (block < blocks.length)
    preview.next = encodeCursor({ ...identity, block, offset });
  return preview;
}
