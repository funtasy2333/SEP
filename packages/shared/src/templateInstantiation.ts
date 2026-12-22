import { buildCoverDesignation, getCoverDesignationName, getCoverDesignationParts } from './coverDesignation';
import { cloneCoverLayout, downgradeCoverLayoutForStandardType } from './coverLayoutValidation';
import { metadataLines } from './ir/meta';
import type { PMJsonNode } from './ir/pmToIr';
import { unsupportedFootnoteContent, unsupportedSharedFootnoteContent } from './ir/footnotePayload';
import { DocumentStage, StandardType, type CreateDocumentDto, type DocumentMeta } from './types/document';
import { ApplyTemplateMetaMode, type CoverLayoutConfig, type StandardTemplate } from './types/template';

export interface NewDocForm {
  type: StandardType;
  stage: DocumentStage;
  stdPrefix: string;
  stdNo: string;
  titleCn: string;
  titleEn: string;
  icsCode: string;
  ccsCode: string;
  issuer: string;
  applicant: string;
  proposer: string;
  technicalCommittee: string;
  replaces: string;
  consistency: string;
  filingNo?: string;
  industryName?: string;
  regionName?: string;
  coverDesignation?: string;
}

export const STANDARD_NO_PLACEHOLDER = 'XXXXX—XXXX';

export const STANDARD_TYPE_PREFIXES: Readonly<Record<StandardType, string>> = {
  national: 'GB/T',
  industry: 'XX/T',
  local: 'DBXX/T',
  group: 'T/XXX',
  enterprise: 'Q/XXX',
  guidance: 'GB/Z',
};

const COVER_ATTR_KEYS = [
  'standardType',
  'standardNo',
  'titleCn',
  'titleEn',
  'icsCode',
  'ccsCode',
  'issuer',
  'applicant',
  'proposer',
  'technicalCommittee',
  'publishDate',
  'implementDate',
  'replaces',
  'consistency',
  'filingNo',
  'industryName',
  'regionName',
  'coverDesignation',
] as const;

export const TEMPLATE_PLACEHOLDER_KEYS = [
  'titleCn',
  'titleEn',
  'standardNo',
  'proposer',
  'technicalCommittee',
  'applicant',
  'issuer',
  'icsCode',
  'ccsCode',
  'filingNo',
  'replaces',
  'consistency',
  'publishDate',
  'implementDate',
  'coverDesignation',
  'industryName',
  'regionName',
] as const;

export type TemplatePlaceholderKey = (typeof TEMPLATE_PLACEHOLDER_KEYS)[number];

const PLACEHOLDER_KEY_SET = new Set<string>(TEMPLATE_PLACEHOLDER_KEYS);
const PLACEHOLDER_REGEX = /\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g;

/** 预览和创建共用，空编号也保存可见占位符；不推定未分配的年份。 */
export function newDocumentStandardNo(form: Pick<NewDocForm, 'type' | 'stdPrefix' | 'stdNo'>): string {
  const prefix = form.stdPrefix.trim() || STANDARD_TYPE_PREFIXES[form.type];
  return `${prefix} ${form.stdNo.trim() || STANDARD_NO_PLACEHOLDER}`;
}

const textParagraph = (text: string): PMJsonNode => ({
  type: 'paragraph',
  content: [{ type: 'text', text }],
});

/** 新建文档和手动添加前言使用同一默认文本。 */
export function createDefaultForeword(meta?: DocumentMeta): PMJsonNode {
  const foreword = [
    textParagraph('本文件按照GB/T 1.1-2020《标准化工作导则 第1部分：标准化文件的结构和起草规则》的规定起草。'),
    textParagraph('请注意本文件的某些内容可能涉及专利。本文件的发布机构不承担识别这些专利的责任。'),
  ];
  const proposer = meta?.proposer?.trim();
  const committee = meta?.technicalCommittee?.trim();
  const drafters = meta?.applicant?.trim();
  if (proposer) foreword.push(textParagraph(`本文件由${proposer}提出。`));
  if (committee) foreword.push(textParagraph(`本文件由${committee}归口。`));
  if (drafters) foreword.push(textParagraph(`本文件起草单位：${drafters}。`));

  foreword.push(textParagraph('本文件主要起草人：'));
  return { type: 'foreword', content: foreword };
}

/**
 * 规范性引用文件章的引导语（GB/T 1.1—2020 8.6.2），用于有规范性引用文件清单的情形。
 * 没有规范性引用文件时，应改为“本文件没有规范性引用文件。”。
 */
export const NORMATIVE_REFERENCES_LEAD =
  '下列文件中的内容通过文中的规范性引用而构成本文件必不可少的条款。' +
  '其中，注日期的引用文件，仅该日期对应的版本适用于本文件；不注日期的引用文件，其最新版本（包括所有的修改单）适用于本文件。';

/**
 * 术语和定义章的引导语（GB/T 1.1—2020 8.7.2），用于仅本文件界定的术语和定义适用的情形。其他情形应改为：
 * 没有需要界定的术语——“本文件没有需要界定的术语和定义。”；仅引用其他文件的术语——“……界定的术语和定义适用于本文件。”；
 * 同时采用其他文件和本文件界定的术语——“……界定的以及下列术语和定义适用于本文件。”。
 */
export const TERMS_AND_DEFINITIONS_LEAD = '下列术语和定义适用于本文件。';

const DEFAULT_CHAPTERS: ReadonlyArray<{ title: string; lead?: string }> = [
  { title: '范围' },
  { title: '规范性引用文件', lead: NORMATIVE_REFERENCES_LEAD },
  { title: '术语和定义', lead: TERMS_AND_DEFINITIONS_LEAD },
];

function buildCoverAttrsFromMeta(meta: DocumentMeta): Record<string, unknown> {
  const attrs: Record<string, unknown> = {};
  for (const key of COVER_ATTR_KEYS) {
    if (meta[key] !== undefined) attrs[key] = meta[key];
  }
  return attrs;
}

/** 仅用于新建/空内容初始化；正文已有内容时不重新套用模板（不覆盖、不重复插入用户已写的引导语）。 */
export function createDefaultDocumentContent(meta?: DocumentMeta): PMJsonNode & Record<string, unknown> {
  const content: PMJsonNode[] = [];
  if (meta) {
    // 保存到生产schema支持的封面属性，让XML/JSON和DOCX都能使用创建时的值。
    content.push({ type: 'coverPage', attrs: buildCoverAttrsFromMeta(meta), content: [{ type: 'paragraph' }] });
  }
  content.push(createDefaultForeword(meta));
  for (const [index, { title, lead }] of DEFAULT_CHAPTERS.entries()) {
    content.push({
      type: 'chapter',
      attrs: { number: String(index + 1) },
      content: [
        { type: 'chapterTitle', content: [{ type: 'text', text: title }] },
        // 引导语是无编号的普通正文段，可编辑；后续清单、术语条目由用户在其后添加。
        lead ? { type: 'stdParagraph', content: [{ type: 'text', text: lead }] } : { type: 'stdParagraph' },
      ],
    });
  }
  return { type: 'doc', content };
}

/** 一次创建即保存元数据和初始化正文，避免重新打开前文档只有空content。 */
export function createNewDocument(form: NewDocForm): CreateDocumentDto & { content: PMJsonNode & Record<string, unknown> } {
  const optional = (value: string) => value.trim() || undefined;
  const designationName = getCoverDesignationName({
    standardType: form.type,
    coverDesignation: form.coverDesignation,
    industryName: form.industryName,
    regionName: form.regionName,
  });
  const hasCustomParts = getCoverDesignationParts(form.type) !== undefined;
  const coverDesignation = hasCustomParts
    ? optional(designationName ? buildCoverDesignation(form.type, designationName) : '')
    : optional(form.coverDesignation ?? '');
  const meta: DocumentMeta = {
    titleCn: form.titleCn.trim(),
    titleEn: optional(form.titleEn),
    standardNo: newDocumentStandardNo(form),
    standardType: form.type,
    icsCode: optional(form.icsCode),
    ccsCode: optional(form.ccsCode),
    issuer: metadataLines(form.issuer).join('\n') || undefined,
    applicant: optional(form.applicant),
    proposer: optional(form.proposer),
    technicalCommittee: optional(form.technicalCommittee),
    replaces: optional(form.replaces),
    consistency: optional(form.consistency),
    ...(form.filingNo !== undefined ? { filingNo: optional(form.filingNo) } : {}),
    industryName: form.type === 'industry' ? optional(designationName) : optional(form.industryName ?? ''),
    regionName: form.type === 'local' ? optional(designationName) : optional(form.regionName ?? ''),
    coverDesignation,
  };
  return { title: meta.titleCn, stage: form.stage, meta, content: createDefaultDocumentContent(meta) };
}

function makeBuiltinTemplate(
  idSuffix: StandardType,
  uid: string,
  name: string,
  description: string,
): StandardTemplate {
  const stdPrefix = STANDARD_TYPE_PREFIXES[idSuffix];
  const defaultMeta: DocumentMeta = {
    titleCn: '',
    standardType: idSuffix,
    standardNo: `${stdPrefix} ${STANDARD_NO_PLACEHOLDER}`,
  };
  return {
    id: `builtin:${idSuffix}`,
    uid,
    name,
    description,
    baseType: idSuffix,
    defaultStage: DocumentStage.WORKING_DRAFT,
    defaultMeta: {
      standardType: idSuffix,
      stdPrefix,
    },
    content: createDefaultDocumentContent(defaultMeta),
    source: 'builtin',
    readonly: true,
    revision: 0,
  };
}

/** 6 类只读内置标准模板（单一权威来源） */
export const BUILTIN_TEMPLATES: readonly StandardTemplate[] = [
  makeBuiltinTemplate(
    StandardType.NATIONAL,
    '00000000-0000-4000-8000-000000000001',
    '国家标准模板',
    'GB / GB/T 国家标准通用起草模板，内置 GB/T 1.1—2020 标准结构与封面格式。',
  ),
  makeBuiltinTemplate(
    StandardType.INDUSTRY,
    '00000000-0000-4000-8000-000000000002',
    '行业标准模板',
    '行业标准通用起草模板，支持行业代号、备案号及行业标准封面称谓配置。',
  ),
  makeBuiltinTemplate(
    StandardType.LOCAL,
    '00000000-0000-4000-8000-000000000003',
    '地方标准模板',
    'DB 地方标准通用起草模板，支持行政区划代号与地方标准封面称谓配置。',
  ),
  makeBuiltinTemplate(
    StandardType.GROUP,
    '00000000-0000-4000-8000-000000000004',
    '团体标准模板',
    'T/ 团体标准通用起草模板，支持学会/协会编号前缀与组织封面徽标定制。',
  ),
  makeBuiltinTemplate(
    StandardType.ENTERPRISE,
    '00000000-0000-4000-8000-000000000005',
    '企业标准模板',
    'Q/ 企业标准通用起草模板，支持企业代号、内控声明与版权封底配置。',
  ),
  makeBuiltinTemplate(
    StandardType.GUIDANCE,
    '00000000-0000-4000-8000-000000000006',
    '标准化指导性技术文件模板',
    'GB/Z 国家标准化指导性技术文件通用起草模板。',
  ),
];

export function getBuiltinTemplate(idOrUidOrType: string): StandardTemplate | undefined {
  const key = idOrUidOrType.trim();
  if (!key) return undefined;
  return BUILTIN_TEMPLATES.find(
    (tpl) => tpl.id === key || tpl.uid.toLowerCase() === key.toLowerCase() || tpl.baseType === key,
  );
}

/** 替换模板正文中的轻量占位变量 {{var}}；未填写/空白字段保留字面量原文 */
export function replaceTemplatePlaceholders(content: PMJsonNode, meta: DocumentMeta): PMJsonNode {
  const cloned = JSON.parse(JSON.stringify(content)) as PMJsonNode;

  const replaceRun = (nodes: PMJsonNode[]): void => {
    const text = nodes.map((node) => node.text!).join('');
    if (!text.includes('{{')) return;

    // Read original offsets in order and rebuild each node's text only once.
    let index = 0;
    let nodeStart = 0;
    let cursor = 0;
    let fragments: string[] = [];
    const advanceTo = (end: number, keep: boolean): void => {
      while (index < nodes.length) {
        const node = nodes[index]!;
        const nodeEnd = nodeStart + node.text!.length;
        const next = Math.min(end, nodeEnd);
        if (keep && cursor < next) {
          fragments.push(node.text!.slice(cursor - nodeStart, next - nodeStart));
        }
        cursor = next;
        if (next < nodeEnd) return;
        node.text = fragments.join('');
        fragments = [];
        index++;
        nodeStart = nodeEnd;
      }
    };

    for (const match of text.matchAll(PLACEHOLDER_REGEX)) {
      const key = match[1]!;
      const value = PLACEHOLDER_KEY_SET.has(key) ? meta[key as TemplatePlaceholderKey] : undefined;
      const replacement = typeof value === 'string' ? value.trim() : '';
      if (!replacement) continue;
      const start = match.index!;
      advanceTo(start, true);
      // The replacement inherits the marks on the opening braces.
      fragments.push(replacement);
      advanceTo(start + match[0].length, false);
    }
    advanceTo(text.length, true);
  };

  const replaceChildren = (children: PMJsonNode[], preserveEmpty = false): PMJsonNode[] => {
    const result: PMJsonNode[] = [];
    for (let i = 0; i < children.length;) {
      const child = children[i]!;
      if (child.type !== 'text' || typeof child.text !== 'string') {
        visit(child);
        result.push(child);
        i++;
        continue;
      }
      const run: PMJsonNode[] = [];
      while (i < children.length && children[i]!.type === 'text' && typeof children[i]!.text === 'string') {
        run.push(children[i++]!);
      }
      const existingEmpty = preserveEmpty ? new Set(run.filter((part) => part.text === '')) : undefined;
      replaceRun(run);
      for (const part of run) {
        if (part.text || existingEmpty?.has(part)) result.push(part);
      }
    }
    return result;
  };

  function visit(node: PMJsonNode): void {
    if (node.type === 'coverPage') return;
    if (node.type === 'footnoteRef' || node.type === 'sharedFootnoteDefinition') {
      // Footnotes store ProseMirror inline nodes in an attribute rather than node.content.
      if (Array.isArray(node.attrs?.content)) {
        const payload = node.attrs.content;
        const unsupported = node.type === 'footnoteRef'
          ? unsupportedFootnoteContent(payload)
          : unsupportedSharedFootnoteContent(payload);
        if (!unsupported) node.attrs.content = replaceChildren(payload as PMJsonNode[], true);
      }
      return;
    }
    if (node.type === 'text' && typeof node.text === 'string') {
      replaceRun([node]);
      return;
    }
    if (Array.isArray(node.content)) {
      node.content = replaceChildren(node.content);
    }
  }

  visit(cloned);
  return cloned;
}

export interface TemplateInstantiationOverrides {
  titleCn: string;
  titleEn?: string;
  type?: StandardType;
  stage?: DocumentStage;
  stdPrefix?: string;
  stdNo?: string;
  icsCode?: string;
  ccsCode?: string;
  issuer?: string;
  applicant?: string;
  proposer?: string;
  technicalCommittee?: string;
  replaces?: string;
  consistency?: string;
  filingNo?: string;
  industryName?: string;
  regionName?: string;
  coverDesignation?: string;
  coverLayout?: CoverLayoutConfig;
}

function mergeOptionalText(overrideValue: string | undefined, defaultValue: string | undefined): string | undefined {
  if (overrideValue !== undefined) {
    const trimmed = overrideValue.trim();
    return trimmed || undefined;
  }
  if (defaultValue !== undefined) {
    const trimmed = defaultValue.trim();
    return trimmed || undefined;
  }
  return undefined;
}

// Structured metadata and the cover fields describe the same document. Keep rich
// values only when they still describe the new document; leave other categories intact.
function reconcileTemplateMetadata(doc: PMJsonNode, meta: DocumentMeta, sourceNo: string | undefined): void {
  type Row = Record<string, unknown>;
  const record = (value: unknown): Row | undefined => value && typeof value === 'object' && !Array.isArray(value) ? value as Row : undefined;
  const inlineText = (value: unknown): string => {
    if (!Array.isArray(value)) return '';
    return value.map((item) => {
      const text = record(item)?.text;
      return typeof text === 'string' ? text : '';
    }).join('').trim();
  };
  const primaryLanguage = (value: unknown): string => typeof value === 'string' ? value.trim().toLowerCase().split(/[-_]/)[0]! : '';
  const sameLines = (a: string[], b: string[]) => a.length === b.length && a.every((value, index) => value === b[index]);
  const wantedCodes = metadataLines(meta.standardNo);
  const wantedPublishers = metadataLines(meta.issuer);

  const reconcile = (rows: Row[], nodeForm: boolean, category?: string): Row[] => {
    const remainingPublishers = [...wantedPublishers];
    const attrs = (row: Row): Row => nodeForm ? record(row.attrs) ?? {} : row;
    const is = (row: Row, type: string) => !!record(row) && (nodeForm ? row.type === type : category === type);
    const titles = rows.filter(row => is(row, 'titlePart'));
    const titleMatches = (language: 'zh' | 'en', target: string | undefined) => {
      const parts = titles.filter(row => primaryLanguage(attrs(row).lang) === language);
      if (!parts.length || !target) return false;
      const full = parts.find(row => !attrs(row).role || attrs(row).role === 'full');
      const source = full ? inlineText(full.content) : parts.map(row => inlineText(row.content)).filter(Boolean).join(' ');
      return source === target.trim();
    };
    const keepZh = titleMatches('zh', meta.titleCn);
    const keepEn = titleMatches('en', meta.titleEn);
    const dated = rows.filter(row => is(row, 'standardIdentifier')).flatMap(row => {
      const { scheme, value } = attrs(row);
      return scheme === 'dated' && typeof value === 'string' && value.trim() ? [value.trim()] : [];
    });
    const knownCodes = dated.length ? dated : metadataLines(sourceNo);
    const keepIdentifiers = knownCodes.length > 0 && sameLines(knownCodes, wantedCodes);
    return rows.filter(row => {
      if (is(row, 'titlePart')) {
        const language = primaryLanguage(attrs(row).lang);
        return language === 'zh' ? keepZh : language === 'en' ? keepEn : true;
      }
      if (is(row, 'standardIdentifier')) {
        if (keepIdentifiers) return true;
        const { scheme, value } = attrs(row);
        // Both dated and undated references, as well as std-ident parts, identify
        // the source standard. An unrelated scheme/value can still be retained.
        if (scheme === 'dated' || scheme === 'undated') return false;
        if (nodeForm) row.content = [];
        else row.parts = [];
        return typeof value === 'string' && !!value.trim();
      }
      if (is(row, 'publisher')) {
        const index = remainingPublishers.indexOf(inlineText(nodeForm ? row.content : row.name));
        if (index < 0) return false;
        remainingPublishers.splice(index, 1);
        return true;
      }
      return true;
    });
  };
  const reconcileAttrs = (attrs: Row | undefined) => {
    if (!attrs) return;
    for (const [key, category] of [['titleParts', 'titlePart'], ['identifiers', 'standardIdentifier'], ['publishers', 'publisher']] as const) {
      if (Array.isArray(attrs[key])) attrs[key] = reconcile(attrs[key] as Row[], false, category);
    }
  };
  reconcileAttrs(doc.attrs);
  for (const child of doc.content ?? []) {
    if (child.type === 'coverPage') reconcileAttrs(child.attrs);
    if (child.type === 'metadataBlock' && Array.isArray(child.content)) child.content = reconcile(child.content as unknown as Row[], true) as unknown as PMJsonNode[];
  }
}

/** 根据模板与表单覆盖参数实例化新建文档，深拷贝正文和元数据。 */
export function instantiateTemplateDocument(
  template: StandardTemplate,
  overrides: TemplateInstantiationOverrides,
): CreateDocumentDto {
  const type = overrides.type ?? template.baseType;
  const stage = overrides.stage ?? template.defaultStage ?? DocumentStage.WORKING_DRAFT;
  const defaults = template.defaultMeta ?? {};

  const stdPrefix =
    overrides.stdPrefix !== undefined
      ? overrides.stdPrefix.trim() || STANDARD_TYPE_PREFIXES[type]
      : defaults.stdPrefix?.trim() || STANDARD_TYPE_PREFIXES[type];
  const stdNoInput = overrides.stdNo?.trim() ?? '';
  const standardNo = stdNoInput
    ? `${stdPrefix} ${stdNoInput}`
    : metadataLines(defaults.standardNo).join('\n') || `${stdPrefix} ${STANDARD_NO_PLACEHOLDER}`;

  const rawIndustryName = mergeOptionalText(overrides.industryName, defaults.industryName);
  const rawRegionName = mergeOptionalText(overrides.regionName, defaults.regionName);
  const rawCoverDesignation = mergeOptionalText(overrides.coverDesignation, defaults.coverDesignation);

  const designationName = getCoverDesignationName({
    standardType: type,
    coverDesignation: rawCoverDesignation,
    industryName: rawIndustryName,
    regionName: rawRegionName,
  });
  const hasCustomParts = getCoverDesignationParts(type) !== undefined;
  const coverDesignation = hasCustomParts
    ? (designationName ? buildCoverDesignation(type, designationName) : undefined)
    : rawCoverDesignation;

  const rawCoverLayout = cloneCoverLayout(overrides.coverLayout ?? template.coverLayout);
  const { coverLayout } = downgradeCoverLayoutForStandardType(rawCoverLayout, type);

  const meta: DocumentMeta = {
    titleCn: overrides.titleCn.trim(),
    titleEn: mergeOptionalText(overrides.titleEn, defaults.titleEn),
    standardNo,
    standardType: type,
    icsCode: mergeOptionalText(overrides.icsCode, defaults.icsCode),
    ccsCode: mergeOptionalText(overrides.ccsCode, defaults.ccsCode),
    issuer: metadataLines(mergeOptionalText(overrides.issuer, defaults.issuer)).join('\n') || undefined,
    applicant: mergeOptionalText(overrides.applicant, defaults.applicant),
    proposer: mergeOptionalText(overrides.proposer, defaults.proposer),
    technicalCommittee: mergeOptionalText(overrides.technicalCommittee, defaults.technicalCommittee),
    publishDate: mergeOptionalText(undefined, defaults.publishDate),
    implementDate: mergeOptionalText(undefined, defaults.implementDate),
    replaces: mergeOptionalText(overrides.replaces, defaults.replaces),
    consistency: mergeOptionalText(overrides.consistency, defaults.consistency),
    ...(mergeOptionalText(overrides.filingNo, defaults.filingNo) !== undefined
      ? { filingNo: mergeOptionalText(overrides.filingNo, defaults.filingNo) }
      : {}),
    industryName: type === 'industry' ? designationName || undefined : rawIndustryName,
    regionName: type === 'local' ? designationName || undefined : rawRegionName,
    coverDesignation,
    ...(coverLayout ? { coverLayout } : {}),
    sourceTemplateUid: template.uid,
    sourceTemplateName: template.name,
  };

  let content: PMJsonNode & Record<string, unknown>;
  if (template.readonly || !template.content || !Array.isArray((template.content as { content?: unknown }).content)) {
    content = createDefaultDocumentContent(meta);
  } else {
    const replaced = replaceTemplatePlaceholders(template.content as unknown as PMJsonNode, meta);
    const sourceCover = replaced.content?.find((child) => child.type === 'coverPage');
    const rootNo = replaced.attrs?.standardNo;
    const coverNo = sourceCover?.attrs?.standardNo;
    const sourceNo = typeof rootNo === 'string' && rootNo.trim() ? rootNo : typeof coverNo === 'string' ? coverNo : undefined;
    reconcileTemplateMetadata(replaced, meta, sourceNo);
    // Root attributes in older documents can take precedence over the new cover.
    if (replaced.attrs) {
      for (const key of COVER_ATTR_KEYS) {
        if (!(key in replaced.attrs)) continue;
        if (meta[key] === undefined) delete replaced.attrs[key];
        else replaced.attrs[key] = meta[key];
      }
    }
    const children = Array.isArray(replaced.content) ? [...replaced.content] : [];
    const coverAttrs = buildCoverAttrsFromMeta(meta);
    if (children[0]?.type === 'coverPage') {
      const preservedAttrs: Record<string, unknown> = { ...(children[0].attrs ?? {}) };
      for (const key of COVER_ATTR_KEYS) {
        delete preservedAttrs[key];
      }
      children[0] = {
        ...children[0],
        attrs: { ...preservedAttrs, ...coverAttrs },
      };
    } else {
      children.unshift({ type: 'coverPage', attrs: coverAttrs, content: [{ type: 'paragraph' }] });
    }
    content = {
      ...replaced,
      type: 'doc',
      content: children,
    };
  }

  return {
    title: meta.titleCn,
    stage,
    meta,
    content,
  };
}

const PLACEHOLDER_STD_NO_LINE_RE = /^(?:.+\s+)?X{3,}[—\-–]X{2,}$/i;

const CONFIGURABLE_DEFAULT_META_KEYS = [
  'stdPrefix',
  'standardNo',
  'titleEn',
  'icsCode',
  'ccsCode',
  'issuer',
  'applicant',
  'proposer',
  'technicalCommittee',
  'publishDate',
  'implementDate',
  'replaces',
  'consistency',
  'filingNo',
  'industryName',
  'regionName',
  'coverDesignation',
] as const;

const APPLY_SCALAR_META_KEYS = [
  'titleEn',
  'icsCode',
  'ccsCode',
  'applicant',
  'proposer',
  'technicalCommittee',
  'publishDate',
  'implementDate',
  'replaces',
  'consistency',
  'filingNo',
] as const;

const TRACKED_APPLIED_META_KEYS = [
  'standardType',
  'standardNo',
  'titleEn',
  'icsCode',
  'ccsCode',
  'issuer',
  'applicant',
  'proposer',
  'technicalCommittee',
  'publishDate',
  'implementDate',
  'replaces',
  'consistency',
  'filingNo',
  'industryName',
  'regionName',
  'coverDesignation',
  'sourceTemplateUid',
  'sourceTemplateName',
] as const;

/** 判断标准编号是否为空或仍为占位编号（每行均为 X 占位形式）。 */
export function isPlaceholderStandardNo(standardNo?: string | null): boolean {
  const lines = metadataLines(standardNo ?? undefined);
  if (lines.length === 0) return true;
  return lines.every((line) => PLACEHOLDER_STD_NO_LINE_RE.test(line));
}

/** 判断模板是否配置了可合并到已有文档的非空预设元信息。 */
export function hasConfigurableTemplateDefaultMeta(
  template: Pick<StandardTemplate, 'defaultMeta' | 'readonly'>,
): boolean {
  if (template.readonly) return false;
  const dm = template.defaultMeta ?? {};
  return CONFIGURABLE_DEFAULT_META_KEYS.some((key) => {
    const val = dm[key];
    return typeof val === 'string' && val.trim().length > 0;
  });
}

export interface ApplyTemplateMetaOptions {
  metaMode?: ApplyTemplateMetaMode;
}

export interface ApplyTemplateMetaResult {
  meta: DocumentMeta;
  /** True when currentMeta had a coverLayout and the target template removes it (e.g. builtin default or custom template without coverLayout). */
  clearCoverLayout: boolean;
  /** True when national/guidance guard downgraded logo.position replace_mark -> top_left or stripped custom topRightMark. */
  coverLayoutDowngraded: boolean;
  /** Stable-ordered list of DocumentMeta field names whose effective value changed. */
  updatedFields: string[];
  standardNoChanged: boolean;
  issuerChanged: boolean;
}

/** 将模板应用到已有文档的元数据（不修改 titleCn，不改动文档正文）。 */
export function applyTemplateToDocumentMeta(
  currentMeta: DocumentMeta,
  template: StandardTemplate,
  options: ApplyTemplateMetaOptions = {},
): ApplyTemplateMetaResult {
  const mode = options.metaMode ?? ApplyTemplateMetaMode.FILL_EMPTY;
  const defaults = template.defaultMeta ?? {};
  const targetType = template.baseType;
  const prevType = currentMeta.standardType;
  const typeChanged = targetType !== prevType;

  const nextMeta: DocumentMeta = { ...currentMeta };
  delete nextMeta.coverLayout;

  nextMeta.standardType = targetType;
  nextMeta.sourceTemplateUid = template.uid;
  nextMeta.sourceTemplateName = template.name;

  let clearCoverLayout = false;
  let coverLayoutDowngraded = false;
  if (template.readonly) {
    clearCoverLayout = currentMeta.coverLayout !== undefined;
  } else {
    const { coverLayout, downgraded } = downgradeCoverLayoutForStandardType(
      cloneCoverLayout(template.coverLayout),
      targetType,
    );
    if (coverLayout) {
      nextMeta.coverLayout = coverLayout;
      clearCoverLayout = false;
    } else {
      clearCoverLayout = currentMeta.coverLayout !== undefined;
    }
    coverLayoutDowngraded = downgraded;
  }

  if (mode !== ApplyTemplateMetaMode.LAYOUT_ONLY) {
    for (const key of APPLY_SCALAR_META_KEYS) {
      const tplVal = typeof defaults[key] === 'string' ? defaults[key]!.trim() : '';
      if (!tplVal) continue;
      const curVal = typeof currentMeta[key] === 'string' ? currentMeta[key]!.trim() : '';
      if (mode === ApplyTemplateMetaMode.OVERWRITE || curVal === '') {
        nextMeta[key] = tplVal;
      }
    }

    const tplIssuer = metadataLines(defaults.issuer).join('\n');
    if (tplIssuer) {
      const curIssuer = metadataLines(currentMeta.issuer).join('\n');
      if (mode === ApplyTemplateMetaMode.OVERWRITE || curIssuer === '') {
        nextMeta.issuer = tplIssuer;
      }
    }

    const tplStandardNo = metadataLines(defaults.standardNo).join('\n');
    const tplPrefix = defaults.stdPrefix?.trim() || '';
    const curStandardNo = metadataLines(currentMeta.standardNo).join('\n');
    const curIsPlaceholder = isPlaceholderStandardNo(curStandardNo);

    const resolvePlaceholderStandardNo = (): string | undefined => {
      if (tplStandardNo) return tplStandardNo;
      if (curStandardNo !== '') {
        if (tplPrefix) return `${tplPrefix} ${STANDARD_NO_PLACEHOLDER}`;
        if (typeChanged) return `${STANDARD_TYPE_PREFIXES[targetType]} ${STANDARD_NO_PLACEHOLDER}`;
        return undefined;
      }
      if (!template.readonly && tplPrefix) {
        return `${tplPrefix} ${STANDARD_NO_PLACEHOLDER}`;
      }
      return undefined;
    };

    if (mode === ApplyTemplateMetaMode.FILL_EMPTY) {
      if (curIsPlaceholder) {
        const nextStdNo = resolvePlaceholderStandardNo();
        if (nextStdNo !== undefined) nextMeta.standardNo = nextStdNo;
      }
    } else {
      if (tplStandardNo) {
        nextMeta.standardNo = tplStandardNo;
      } else if (curIsPlaceholder) {
        const nextStdNo = resolvePlaceholderStandardNo();
        if (nextStdNo !== undefined) nextMeta.standardNo = nextStdNo;
      }
    }
  }

  const targetHasCustomParts = getCoverDesignationParts(targetType) !== undefined;
  const tplIndustry = defaults.industryName?.trim() ?? '';
  const tplRegion = defaults.regionName?.trim() ?? '';
  const tplDesignationRaw = defaults.coverDesignation?.trim() ?? '';
  const tplDesignationName = targetHasCustomParts
    ? getCoverDesignationName({
        standardType: targetType,
        coverDesignation: tplDesignationRaw,
        industryName: tplIndustry,
        regionName: tplRegion,
      })
    : '';
  const tplDesignation = targetHasCustomParts && tplDesignationName
    ? buildCoverDesignation(targetType, tplDesignationName)
    : '';

  if (mode === ApplyTemplateMetaMode.LAYOUT_ONLY) {
    if (typeChanged && (currentMeta.coverDesignation?.trim() ?? '') !== '') {
      nextMeta.coverDesignation = '';
    }
  } else if (mode === ApplyTemplateMetaMode.FILL_EMPTY) {
    const hasCurrentEffectiveDesignation = !typeChanged && targetHasCustomParts && (
      Boolean(currentMeta.coverDesignation?.trim())
      || Boolean(getCoverDesignationName({
        standardType: targetType,
        coverDesignation: currentMeta.coverDesignation,
        industryName: currentMeta.industryName,
        regionName: currentMeta.regionName,
      }))
    );
    const hasTargetFallbackName =
      (targetType === 'industry' && Boolean(currentMeta.industryName?.trim()))
      || (targetType === 'local' && Boolean(currentMeta.regionName?.trim()));

    const nextIndustry = tplIndustry || (targetType === 'industry' ? tplDesignationName : '');
    if (!(currentMeta.industryName?.trim()) && nextIndustry && !(targetType === 'industry' && hasCurrentEffectiveDesignation)) {
      nextMeta.industryName = nextIndustry;
    }
    const nextRegion = tplRegion || (targetType === 'local' ? tplDesignationName : '');
    if (!(currentMeta.regionName?.trim()) && nextRegion && !(targetType === 'local' && hasCurrentEffectiveDesignation)) {
      nextMeta.regionName = nextRegion;
    }
    if (!targetHasCustomParts) {
      if (currentMeta.coverDesignation?.trim()) {
        nextMeta.coverDesignation = '';
      }
    } else if (typeChanged) {
      if (tplDesignation && !hasTargetFallbackName) nextMeta.coverDesignation = tplDesignation;
      else if (currentMeta.coverDesignation?.trim()) nextMeta.coverDesignation = '';
    } else if (!hasCurrentEffectiveDesignation && tplDesignation) {
      nextMeta.coverDesignation = tplDesignation;
    }
  } else {
    if (tplIndustry) nextMeta.industryName = tplIndustry;
    else if (targetType === 'industry' && tplDesignationName) nextMeta.industryName = tplDesignationName;

    if (tplRegion) nextMeta.regionName = tplRegion;
    else if (targetType === 'local' && tplDesignationName) nextMeta.regionName = tplDesignationName;

    if (!targetHasCustomParts) {
      if (currentMeta.coverDesignation?.trim()) {
        nextMeta.coverDesignation = '';
      }
    } else if (tplDesignation) {
      nextMeta.coverDesignation = tplDesignation;
    } else if (typeChanged && currentMeta.coverDesignation?.trim()) {
      nextMeta.coverDesignation = '';
    }
  }

  const updatedFields: string[] = [];
  for (const key of TRACKED_APPLIED_META_KEYS) {
    if ((currentMeta[key] ?? '') !== (nextMeta[key] ?? '')) {
      updatedFields.push(key);
    }
  }
  if (
    JSON.stringify(cloneCoverLayout(currentMeta.coverLayout) ?? null)
    !== JSON.stringify(cloneCoverLayout(nextMeta.coverLayout) ?? null)
  ) {
    updatedFields.push('coverLayout');
  }

  const standardNoChanged =
    metadataLines(currentMeta.standardNo).join('\n') !== metadataLines(nextMeta.standardNo).join('\n');
  const issuerChanged =
    metadataLines(currentMeta.issuer).join('\n') !== metadataLines(nextMeta.issuer).join('\n');

  return {
    meta: nextMeta,
    clearCoverLayout,
    coverLayoutDowngraded,
    updatedFields,
    standardNoChanged,
    issuerChanged,
  };
}

