/**
 * 写作参考分层索引与按主题切分（纯函数，无 Node API 依赖）。
 *
 * 唯一内容来源为 `docs/wp9-authoring-reference.md`。MCP `get_authoring_reference`
 * 与 Skill 同步脚本（`scripts/plugin/sync-authoring-refs.mjs`）共用本模块，避免两套规则漂移。
 */

export const AUTHORING_REFERENCE_TOPICS = [
  'index',
  'overview',
  'context',
  'paragraph',
  'list',
  'table',
  'figure',
  'formula',
  'note',
  'clause',
  'term',
  'bibliography',
  'issues',
  'conventions',
  'replace',
  'template',
  'patch_table',
  'full',
] as const;

export type AuthoringReferenceTopic = (typeof AUTHORING_REFERENCE_TOPICS)[number];

export interface AuthoringReferenceTopicMeta {
  topic: AuthoringReferenceTopic;
  label: string;
  summary: string;
}

export const AUTHORING_REFERENCE_TOPIC_META: readonly AuthoringReferenceTopicMeta[] = [
  { topic: 'overview', label: '1~2 总则与通用规则', summary: '片段形态、id、行内标记/公式、块与字符串、严格字段检查' },
  { topic: 'context', label: '3 上下文', summary: '各父节点/层级允许的 kind 与子条层级规则' },
  { topic: 'paragraph', label: '4.1 段落', summary: 'paragraph 写法与字符串简写（行内标记见 overview）' },
  { topic: 'list', label: '4.2 列项', summary: 'dash/alpha/number/dot、continueNumbering 与引语标点' },
  { topic: 'table', label: '4.3 表 + 9 patch_table', summary: 'table、表注、表脚注及局部表格补丁 patch_table' },
  { topic: 'figure', label: '4.4 图', summary: 'figure data URL、图题与导出限制' },
  { topic: 'formula', label: '4.5 公式', summary: 'formula LaTeX、whereList 与斜体变量符号' },
  { topic: 'note', label: '4.6 注与示例', summary: 'note / example 单段限制与附加信息规则' },
  { topic: 'clause', label: '4.7/4.9/4.10 章条附录', summary: 'clause、chapter、appendix 结构与横排附录' },
  { topic: 'term', label: '4.8 术语条目', summary: 'termEntry、英文对应词、定义、来源/注/示例' },
  { topic: 'bibliography', label: '4.11 参考文献', summary: 'bibEntry 格式与全角空格约定' },
  { topic: 'issues', label: '5 问题代码', summary: '归一化错误代码表及典型错误示例' },
  { topic: 'conventions', label: '6 GB/T 1.1 写作约定', summary: '必备章、标点自管清单、条款边界、交叉引用' },
  { topic: 'replace', label: '7 替换与丢失内容', summary: 'replaceable、acceptLoss 与保留样式策略' },
  { topic: 'template', label: '8 模板创作', summary: '占位变量、模板骨架编排与按模板建稿' },
  { topic: 'patch_table', label: '9 局部表格补丁', summary: 'tableLayout 坐标、set_cell/insert_row/表注/脚注补丁' },
  { topic: 'full', label: '全文', summary: '完整写作参考原文（低频，需全量核对时使用）' },
];

export const MAX_AUTHORING_TOPICS_PER_CALL = 6;

interface ParsedSections {
  h2: Map<string, string>;
  h3: Map<string, string>;
}

/** 按 `## N.` 与 `### 4.N` 标题边界切分 Markdown（忽略代码块内的 `#`）。 */
function parseSections(markdown: string): ParsedSections {
  const lines = markdown.split(/\r?\n/);
  const h2 = new Map<string, string>();
  const h3 = new Map<string, string>();

  const h2Ranges: Array<{ key: string; start: number; end: number }> = [];
  const h3Ranges: Array<{ key: string; start: number; end: number }> = [];
  let inFence = false;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    if (/^```/.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;

    const m2 = /^##\s+(\d+)\./.exec(line);
    if (m2) {
      if (h2Ranges.length > 0) h2Ranges[h2Ranges.length - 1]!.end = i;
      h2Ranges.push({ key: m2[1]!, start: i, end: lines.length });
      continue;
    }

    const m3 = /^###\s+(\d+\.\d+)\b/.exec(line);
    if (m3) {
      if (h3Ranges.length > 0) h3Ranges[h3Ranges.length - 1]!.end = i;
      h3Ranges.push({ key: m3[1]!, start: i, end: lines.length });
    }
  }

  for (const range of h2Ranges) {
    h2.set(range.key, lines.slice(range.start, range.end).join('\n').trim());
  }
  for (const range of h3Ranges) {
    // 截断在下一个同级或更高级标题（## ）之前
    let end = range.end;
    let fence = false;
    for (let i = range.start + 1; i < range.end; i++) {
      const line = lines[i]!;
      if (/^```/.test(line)) {
        fence = !fence;
        continue;
      }
      if (!fence && /^##\s+/.test(line)) {
        end = i;
        break;
      }
    }
    h3.set(range.key, lines.slice(range.start, end).join('\n').trim());
  }

  return { h2, h3 };
}

function requireSection(map: Map<string, string>, key: string, kind: string): string {
  const value = map.get(key);
  if (!value) {
    throw new Error(`写作参考缺少必需章节：${kind} ${key}`);
  }
  return value;
}

export function buildAuthoringReferenceIndex(_markdown?: string): string {
  const rows = AUTHORING_REFERENCE_TOPIC_META.map(
    (item) => `| \`${item.topic}\` | ${item.label} | ${item.summary} |`,
  ).join('\n');

  return [
    '# 写作参考索引（按需读取）',
    '',
    '三条总则：',
    '1. 片段永远是**数组**（单个节点也放在数组里）。',
    '2. **不要手写编号**（章/条/图表/公式/注/附录/参考文献序号均由系统生成）。',
    '3. 插入或替换前先确认目标上下文（`context`），并注意 GB/T 1.1 标点自管清单（`conventions`）。',
    '',
    '调用方式：`get_authoring_reference({ topic: "<topic>" })` 或 `{ topics: ["context", "paragraph"] }`（最多 6 项）。仅打开、列文档或只读查询时无需调用。需要完整原文时传 `{ topic: "full" }`。',
    '',
    '| topic | 章节 | 何时读取 |',
    '| --- | --- | --- |',
    rows,
  ].join('\n');
}

export function sliceAuthoringReference(
  markdown: string,
  topic: AuthoringReferenceTopic,
): string {
  if (topic === 'full') return markdown;
  if (topic === 'index') return buildAuthoringReferenceIndex(markdown);

  const { h2, h3 } = parseSections(markdown);

  switch (topic) {
    case 'overview':
      return [requireSection(h2, '1', '##'), requireSection(h2, '2', '##')].join('\n\n');
    case 'context':
      return requireSection(h2, '3', '##');
    case 'paragraph':
      return [
        requireSection(h3, '4.1', '###'),
        '> 提示：加粗、上/下标、交叉引用、行内公式等标记写法见 `topic: "overview"`（第 2.2 节）。',
      ].join('\n\n');
    case 'list':
      return requireSection(h3, '4.2', '###');
    case 'table':
      return [requireSection(h3, '4.3', '###'), requireSection(h2, '9', '##')].join('\n\n');
    case 'figure':
      return requireSection(h3, '4.4', '###');
    case 'formula':
      return requireSection(h3, '4.5', '###');
    case 'note':
      return requireSection(h3, '4.6', '###');
    case 'clause':
      return [
        requireSection(h3, '4.7', '###'),
        requireSection(h3, '4.9', '###'),
        requireSection(h3, '4.10', '###'),
      ].join('\n\n');
    case 'term':
      return requireSection(h3, '4.8', '###');
    case 'bibliography':
      return requireSection(h3, '4.11', '###');
    case 'issues':
      return requireSection(h2, '5', '##');
    case 'conventions':
      return requireSection(h2, '6', '##');
    case 'replace':
      return requireSection(h2, '7', '##');
    case 'template':
      return requireSection(h2, '8', '##');
    case 'patch_table':
      return requireSection(h2, '9', '##');
    default: {
      const _exhaustive: never = topic;
      throw new Error(`未知写作参考主题：${String(_exhaustive)}`);
    }
  }
}

export function getAuthoringReferenceContent(
  markdown: string,
  options?: { topic?: AuthoringReferenceTopic; topics?: readonly AuthoringReferenceTopic[] },
): string {
  const topic = options?.topic;
  const topics = options?.topics;
  if (topic !== undefined && topics !== undefined) {
    throw new Error('topic 与 topics 不能同时指定');
  }
  if (topics !== undefined) {
    const unique = [...new Set(topics)];
    if (unique.length === 0) return buildAuthoringReferenceIndex(markdown);
    if (unique.length > MAX_AUTHORING_TOPICS_PER_CALL) {
      throw new Error(`topics 最多包含 ${MAX_AUTHORING_TOPICS_PER_CALL} 个去重主题`);
    }
    if (unique.includes('full')) return markdown;
    return unique.map((item) => sliceAuthoringReference(markdown, item)).join('\n\n---\n\n');
  }
  return sliceAuthoringReference(markdown, topic ?? 'index');
}
