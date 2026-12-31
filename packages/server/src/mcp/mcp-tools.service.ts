import { extname } from 'node:path';
import {
  BadRequestException,
  ForbiddenException,
  HttpException,
  Injectable,
  Logger,
} from '@nestjs/common';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import {
  COVER_SETTINGS_KEYS,
  buildOutline,
  readContainer,
  readNode,
  synchronizeCoverMetadata,
  type ExportGuardFailure,
} from '@ses/io';
import {
  APPLY_TEMPLATE_META_MODES,
  AUTHORING_REFERENCE_TOPICS,
  DocumentStage,
  MAX_AUTHORING_TOPICS_PER_CALL,
  createNewDocument,
  getAuthoringReferenceContent,
  instantiateTemplateDocument,
  type CreateDocumentDto,
  type DocumentMeta,
  type NewDocForm,
} from '@ses/shared';
import authoringReference from '@docs/authoring-reference';
import {
  DocumentOpsService,
  READABLE_CONTAINERS,
} from '../document-ops/document-ops.service';
import { parseDocumentOperationsRequest } from '../document-ops/operations-request';
import { DocumentService } from '../document/document.service';
import {
  parseBaseRevision,
  parseDocumentMeta,
  type DocumentUpdateFields,
} from '../document/document-update';
import { normalizeContent } from '../editor-schema/editor-schema';
import type { ExportWarning } from '../export/export-http';
import { ExportService } from '../export/export.service';
import {
  TemplateService,
  parseTemplateIdentifier,
} from '../template/template.service';
import { isAllowedHost } from './mcp-access';
import { normalizeClientName } from './mcp-client-name';
import { documentViewResult, editorBaseUrl } from './view-result';
import { errorResult, jsonResult, toErrorBody } from './mcp-errors';
import {
  OutputFileException,
  prepareOutputTarget,
  writeOutputFile,
} from './mcp-file-output';
import {
  DOCUMENT_STAGES,
  EXPORT_FORMATS,
  NODE_VIEWS,
  OUTLINE_SECTIONS,
  STANDARD_TYPES,
  TOOL_NAMES,
  type ExportFormat,
  type McpToolName,
  type OutlineSection,
} from './mcp-tool-definitions';
import {
  assertOnlyKeys,
  optionalBoolean,
  optionalEnum,
  optionalEnumArray,
  optionalIntegerInRange,
  optionalNonEmptyString,
  optionalString,
  parseDocumentId,
  requiredEnum,
  requiredNonEmptyString,
  type ToolArgs,
} from './mcp-tool-args';

/** 一次工具调用的会话上下文。 */
export interface McpToolContext {
  /** 本会话 `initialize` 时客户端自报的 `clientInfo.name`（尚未初始化时为 undefined）。 */
  clientName: string | undefined;
  /** Set by the server from its process configuration, never by the MCP client. */
  allowMetadataWrite: boolean;
  /**
   * 本次调用所在 HTTP 请求的 Host 头（含端口）。请求已经过访问守卫，正常只可能是
   * localhost / 127.0.0.1 / [::1] 加端口；取不到时为 undefined。工具服务只拿到这个字符串，不接触 express 请求。
   */
  host: string | undefined;
}

type ToolHandler = (
  args: ToolArgs,
  context: McpToolContext,
) => Promise<CallToolResult>;

/** `create_document` 中可选的文本参数，与编辑器「新建文档」表单的同名字段一一对应；缺省为空串（与表单初始值一致）。 */
const CREATE_OPTIONAL_TEXT_FIELDS = [
  'titleEn',
  'stdPrefix',
  'stdNo',
  'icsCode',
  'ccsCode',
  'issuer',
  'applicant',
  'proposer',
  'technicalCommittee',
  'replaces',
  'consistency',
  'industryName',
  'regionName',
  'coverDesignation',
] as const;

/**
 * 导出文件的下载地址的前缀：`http://<本次请求的 Host>`，这样 AI 给用户的链接和 AI 自己连上来用的地址一致
 * （localhost、127.0.0.1、[::1] 三种写法，用户机器上都能打开）。Host 取不到、或不是访问守卫允许的值
 * （直接调用工具服务而没经过守卫时）则退回 `http://localhost:${PORT ?? 3000}`，与 main.ts 的监听端口一致。
 */
export function downloadBaseUrl(host: string | undefined): string {
  if (host !== undefined && isAllowedHost(host)) return `http://${host}`;
  return `http://localhost:${process.env.PORT?.trim() || 3000}`;
}

/** 导出前检查的结论 → validate_document 返回的形状。 */
function exportCheckResult(
  failure: ExportGuardFailure | null,
  options?: { summaryOnly?: boolean; maxIssues?: number },
):
  | { ok: true }
  | {
      ok: false;
      source: string;
      message: string;
      problems?: unknown[];
      problemCount?: number;
      truncated?: boolean;
    } {
  if (failure === null) return { ok: true };
  if (options?.summaryOnly) {
    return {
      ok: false,
      source: failure.source,
      message: failure.message,
      problemCount: failure.problems.length,
    };
  }
  const maxIssues = options?.maxIssues;
  if (maxIssues !== undefined && failure.problems.length > maxIssues) {
    return {
      ok: false,
      source: failure.source,
      message: failure.message,
      problems: failure.problems.slice(0, maxIssues),
      problemCount: failure.problems.length,
      truncated: true,
    };
  }
  return {
    ok: false,
    source: failure.source,
    message: failure.message,
    problems: failure.problems,
  };
}

/**
 * MCP 工具的实现。每个工具只做三件事：校验参数、调用现有服务（与 REST 接口同一条路径，
 * 校验、乐观锁、事务、版本记录、变更事件都不绕开）、把结果包装成 MCP 工具结果。
 */
@Injectable()
export class McpToolsService {
  private readonly logger = new Logger(McpToolsService.name);

  private readonly handlers: Record<McpToolName, ToolHandler> = {
    list_documents: (args) => this.listDocuments(args),
    create_document: (args) => this.createDocument(args),
    open_document_view: (args) => this.openDocumentView(args),
    get_document_metadata: (args) => this.getDocumentMetadata(args),
    update_document_metadata: (args, context) =>
      this.updateDocumentMetadata(args, context),
    get_outline: (args) => this.getOutline(args),
    get_node: (args) => this.getNode(args),
    apply_operations: (args, context) => this.applyOperations(args, context),
    validate_document: (args) => this.validateDocument(args),
    export_document: (args, context) => this.exportDocument(args, context),
    get_authoring_reference: (args) => this.getAuthoringReference(args),
    list_templates: (args) => this.listTemplates(args),
    get_template: (args) => this.getTemplate(args),
    create_template: (args, context) => this.createTemplate(args, context),
    update_template: (args) => this.updateTemplate(args),
    apply_template_operations: (args, context) =>
      this.applyTemplateOperations(args, context),
    apply_template: (args, context) => this.applyTemplate(args, context),
  };

  constructor(
    private readonly documents: DocumentService,
    private readonly ops: DocumentOpsService,
    private readonly exportService: ExportService,
    private readonly templates: TemplateService,
  ) {}

  /**
   * 执行一次 tools/call。所有失败（未知工具、参数错误、业务错误、意外异常）都以 `isError: true` 的
   * 结果返回，不抛协议级错误，模型据正文即可自行改正。未知工具与 SDK 的 McpServer 一致，也是 `isError` 结果。
   *
   * 日志只记录工具名与错误类型：参数、文档内容、操作内容都不进日志。
   */
  async call(
    name: string,
    rawArgs: unknown,
    context: McpToolContext,
  ): Promise<CallToolResult> {
    if (!(TOOL_NAMES as readonly string[]).includes(name)) {
      return errorResult({
        status: 404,
        code: 'tool-not-found',
        message: `未知工具「${name.slice(0, 40)}」（可用：${TOOL_NAMES.join('、')}）`,
      });
    }
    try {
      const args =
        typeof rawArgs === 'object' && rawArgs !== null
          ? (rawArgs as ToolArgs)
          : {};
      return await this.handlers[name as McpToolName](args, context);
    } catch (error) {
      const body = toErrorBody(error);
      // toErrorBody 保留可向客户端说明的 503，仅将归为 500 的异常记作内部错误。
      if (body.status === 500) {
        const type =
          error instanceof Error ? error.constructor.name : typeof error;
        this.logger.error(`工具 ${name} 执行失败（${type}）`);
      }
      return errorResult(body);
    }
  }

  private async listDocuments(args: ToolArgs): Promise<CallToolResult> {
    assertOnlyKeys(args, ['query', 'includeArchived', 'limit']);
    const query = optionalString(args, 'query')?.trim().toLowerCase();
    const includeArchived = optionalBoolean(args, 'includeArchived') ?? true;
    const limit = optionalIntegerInRange(args, 'limit', 1);
    let summaries = await this.documents.findSummaries();
    if (!includeArchived) {
      summaries = summaries.filter((doc) => doc.archivedAt === null);
    }
    if (query) {
      summaries = summaries.filter((doc) =>
        doc.title.toLowerCase().includes(query),
      );
    }
    const total = summaries.length;
    if (limit !== undefined && summaries.length > limit) {
      summaries = summaries.slice(0, limit);
    }
    return jsonResult({
      documents: summaries.map((doc) => ({
        id: doc.id,
        title: doc.title,
        stage: doc.stage,
        revision: doc.revision,
        updatedAt: doc.updatedAt.toISOString(),
        archivedAt: doc.archivedAt?.toISOString() ?? null,
      })),
      ...(limit !== undefined && total > summaries.length
        ? { total, truncated: true }
        : {}),
    });
  }

  /**
   * 新建文档：参数填入编辑器「新建文档」表单的同一个数据结构，交给 client 的 `createNewDocument`
   * （别名 `@client/new-document`）生成标题、元数据和初始正文，所以标题、阶段、元数据与编辑器首页新建的文档完全一致。
   *
   * 正文要先经 `normalizeContent`（与读写前补齐 nodeId 是同一套规范化）再保存：`createNewDocument`
   * 产出的节点没有 nodeId（编辑器打开文档时才补并保存）。如果原样保存，第一次 get_outline / apply_operations
   * 会先补齐 nodeId 并把 revision 从 0 改成 1，AI 按 create_document 返回的 revision 0 写入就必然 409。
   * 规范化之后，新文档在 revision 0 就已经规范，后续读取不再写库。
   */
  private async createDocument(args: ToolArgs): Promise<CallToolResult> {
    assertOnlyKeys(args, [
      'templateId',
      'titleCn',
      'standardType',
      'stage',
      ...CREATE_OPTIONAL_TEXT_FIELDS,
    ]);
    const titleCn = requiredNonEmptyString(args, 'titleCn', '标准的中文名称');
    const rawTemplateId = args.templateId;

    let draft: CreateDocumentDto;

    if (rawTemplateId !== undefined) {
      if (
        (typeof rawTemplateId !== 'string' ||
          rawTemplateId.trim().length === 0) &&
        (typeof rawTemplateId !== 'number' ||
          !Number.isSafeInteger(rawTemplateId) ||
          rawTemplateId < 1)
      ) {
        throw new BadRequestException('templateId 必须是正整数或非空字符串');
      }
      const tpl = await this.templates.resolveByIdentifier(rawTemplateId);
      const overrideType = optionalEnum(args, 'standardType', STANDARD_TYPES);
      const overrideStage = optionalEnum(args, 'stage', DOCUMENT_STAGES);
      const overrides: Record<string, string | undefined> = {};
      for (const key of CREATE_OPTIONAL_TEXT_FIELDS) {
        const val = optionalString(args, key);
        if (val !== undefined) overrides[key] = val;
      }
      draft = instantiateTemplateDocument(tpl, {
        titleCn,
        ...(overrideType !== undefined ? { type: overrideType } : {}),
        ...(overrideStage !== undefined ? { stage: overrideStage } : {}),
        ...overrides,
      });
    } else {
      const type = requiredEnum(args, 'standardType', STANDARD_TYPES);
      const stage =
        optionalEnum(args, 'stage', DOCUMENT_STAGES) ??
        DocumentStage.WORKING_DRAFT;
      const text = Object.fromEntries(
        CREATE_OPTIONAL_TEXT_FIELDS.map((key) => [
          key,
          optionalString(args, key) ?? '',
        ]),
      ) as Record<(typeof CREATE_OPTIONAL_TEXT_FIELDS)[number], string>;
      const form: NewDocForm = { type, stage, titleCn, ...text };
      draft = createNewDocument(form);
    }

    const baseUrl = editorBaseUrl();
    const created = await this.documents.create({
      title: draft.title,
      stage: draft.stage,
      meta: draft.meta as never,
      content: normalizeContent(draft.content) as unknown as Record<
        string,
        unknown
      >,
    });
    return jsonResult({
      documentId: created.id,
      revision: created.revision,
      title: created.title,
      editorUrl: `${baseUrl}/editor/${created.id}`,
    });
  }

  private async openDocumentView(args: ToolArgs): Promise<CallToolResult> {
    assertOnlyKeys(args, ['documentId', 'nodeId']);
    const id = parseDocumentId(args.documentId);
    const nodeId = optionalNonEmptyString(args, 'nodeId', '节点 id');
    // DocumentOpsService.prepare 可能补写节点 ID，打开视图只读取当前实体。
    return documentViewResult(await this.documents.findOne(id), nodeId);
  }

  private metadataResult(
    doc: Awaited<ReturnType<DocumentService['findOne']>>,
  ): CallToolResult {
    return jsonResult({
      documentId: doc.id,
      revision: doc.revision,
      archivedAt: doc.archivedAt?.toISOString() ?? null,
      title: doc.title,
      stage: doc.stage,
      meta: doc.meta,
    });
  }

  private async getDocumentMetadata(args: ToolArgs): Promise<CallToolResult> {
    assertOnlyKeys(args, ['documentId']);
    return this.metadataResult(
      await this.documents.findOne(parseDocumentId(args.documentId)),
    );
  }

  private async updateDocumentMetadata(
    args: ToolArgs,
    context: McpToolContext,
  ): Promise<CallToolResult> {
    if (context.allowMetadataWrite !== true) {
      throw new ForbiddenException({
        code: 'metadata-write-disabled',
        message:
          '元数据写入已关闭。部署者可在服务端将 SES_MCP_ALLOW_METADATA_WRITE 设为 1 或 true。',
      });
    }
    assertOnlyKeys(args, [
      'documentId',
      'baseRevision',
      'title',
      'stage',
      'meta',
    ]);
    const id = parseDocumentId(args.documentId);
    const baseRevision = parseBaseRevision(args.baseRevision);
    const title = optionalNonEmptyString(args, 'title', '文档标题');
    const stage = optionalEnum(args, 'stage', DOCUMENT_STAGES);
    let patch: Record<string, unknown> | undefined;
    if (args.meta !== undefined) {
      parseDocumentMeta(args.meta);
      patch = args.meta as Record<string, unknown>;
      assertOnlyKeys(patch, COVER_SETTINGS_KEYS);
      optionalNonEmptyString(patch, 'titleCn', '中文名称');
      optionalEnum(patch, 'standardType', STANDARD_TYPES);
    }
    if (
      title === undefined &&
      stage === undefined &&
      (!patch || Object.keys(patch).length === 0)
    ) {
      throw new BadRequestException('请至少提供一个要更新的字段');
    }
    const doc = await this.documents.findOne(id);
    const currentMeta = doc.meta as DocumentMeta | null;
    const merged =
      patch && Object.keys(patch).length
        ? { ...doc.meta, ...patch }
        : undefined;
    const fields: DocumentUpdateFields = {
      ...(title !== undefined
        ? { title }
        : typeof patch?.titleCn === 'string'
          ? { title: patch.titleCn }
          : {}),
      ...(stage === undefined ? {} : { stage }),
      ...(merged ? { meta: merged } : {}),
    };
    const content = doc.content;
    if (
      merged &&
      content &&
      (content.type === 'doc' || content.type === 'standardDoc') &&
      Array.isArray(content.content) &&
      content.content.every(
        (node: unknown) =>
          node !== null && typeof node === 'object' && !Array.isArray(node),
      )
    ) {
      fields.content = synchronizeCoverMetadata(
        content,
        merged as DocumentMeta,
        {
          createCover: false,
          standardNo:
            patch?.standardNo !== undefined &&
            patch.standardNo !== currentMeta?.standardNo,
          issuer:
            patch?.issuer !== undefined && patch.issuer !== currentMeta?.issuer,
        },
      );
    }
    const updated = await this.documents.update(id, baseRevision, fields, {
      source: 'ai',
      client: normalizeClientName(context.clientName),
    });
    return this.metadataResult(updated);
  }

  private async getOutline(args: ToolArgs): Promise<CallToolResult> {
    assertOnlyKeys(args, ['documentId', 'maxDepth', 'include', 'readOnly']);
    const id = parseDocumentId(args.documentId);
    const maxDepth = optionalIntegerInRange(args, 'maxDepth', 1, 6);
    const include = optionalEnumArray(args, 'include', OUTLINE_SECTIONS);
    const readOnly = optionalBoolean(args, 'readOnly') ?? false;
    const raw = await this.ops.outline(id, { persistRepairs: !readOnly });

    const pruneItems = (items: unknown[], depth: number): unknown[] =>
      items.map((item) => {
        if (!item || typeof item !== 'object') return item;
        const record = item as Record<string, unknown>;
        if (!Array.isArray(record.children)) return record;
        if (maxDepth !== undefined && depth >= maxDepth) {
          const { children, ...rest } = record;
          return { ...rest, childCount: children.length };
        }
        return { ...record, children: pruneItems(record.children, depth + 1) };
      });

    const selected = include ? new Set<OutlineSection>(include) : undefined;
    const outline: Record<string, unknown> = {};
    for (const section of OUTLINE_SECTIONS) {
      if (selected && !selected.has(section)) continue;
      const value = raw.outline[section];
      if (section === 'body' || section === 'appendices') {
        outline[section] = pruneItems(value as unknown[], 1);
      } else if (
        (section === 'foreword' || section === 'introduction') &&
        value &&
        typeof value === 'object' &&
        Array.isArray((value as Record<string, unknown>).items)
      ) {
        const rec = value as Record<string, unknown>;
        outline[section] = {
          ...rec,
          items: pruneItems(rec.items as unknown[], 1),
        };
      } else {
        outline[section] = value;
      }
    }

    return jsonResult({
      revision: raw.revision,
      outline,
      ...(raw.nodeIdsRepaired ? { nodeIdsRepaired: true } : {}),
    });
  }

  private extractExcerpt(value: unknown, maxLen = 140): string {
    const parts: string[] = [];
    let length = 0;
    const append = (text: string) => {
      const part = text.slice(0, maxLen + 1 - length);
      parts.push(part);
      length += part.length;
    };
    const walk = (node: unknown): void => {
      if (length > maxLen) return;
      if (typeof node === 'string') return append(node);
      if (Array.isArray(node)) {
        for (const item of node) {
          if (length > maxLen) break;
          walk(item);
        }
        return;
      }
      if (!node || typeof node !== 'object') return;
      const rec = node as Record<string, unknown>;
      if (typeof rec.text === 'string') return append(rec.text);
      if (typeof rec.latex === 'string') return append(rec.latex);
      for (const key of [
        'ref',
        'title',
        'caption',
        'term',
        'content',
        'definition',
        'items',
        'children',
      ]) {
        if (key in rec) walk(rec[key]);
      }
    };
    walk(value);
    const flat = parts.join(' ').replace(/\s+/g, ' ').trim();
    return flat.length > maxLen ? `${flat.slice(0, maxLen - 1)}…` : flat;
  }

  private async getNode(args: ToolArgs): Promise<CallToolResult> {
    assertOnlyKeys(args, [
      'documentId',
      'nodeId',
      'container',
      'view',
      'includeTableLayout',
      'readOnly',
    ]);
    const documentId = parseDocumentId(args.documentId);
    const nodeId = optionalNonEmptyString(args, 'nodeId', '节点 id');
    const container = optionalNonEmptyString(args, 'container', '容器名');
    const view = optionalEnum(args, 'view', NODE_VIEWS) ?? 'full';
    const options = { persistRepairs: !optionalBoolean(args, 'readOnly') };
    const includeTableLayout =
      optionalBoolean(args, 'includeTableLayout') ?? true;
    if ((nodeId === undefined) === (container === undefined)) {
      throw new BadRequestException(
        'nodeId 与 container 必须恰好给出一个：读取节点用 nodeId，读取前言、引言或参考文献用 container',
      );
    }

    if (nodeId !== undefined) {
      const { node, ...meta } = await this.ops.node(
        documentId,
        nodeId,
        options,
      );
      if (view === 'summary') {
        const { ir, tableLayout, ...rest } = node;
        const irRec = ir as unknown as Record<string, unknown>;
        const rawChildren = Array.isArray(irRec.children)
          ? (irRec.children as Array<Record<string, unknown>>)
          : undefined;
        const title =
          'title' in irRec
            ? this.extractExcerpt(irRec.title, 80)
            : 'caption' in irRec
              ? this.extractExcerpt(irRec.caption, 80)
              : 'term' in irRec
                ? this.extractExcerpt(irRec.term, 80)
                : undefined;
        return jsonResult({
          ...meta,
          node: {
            ...rest,
            ...(title ? { title } : {}),
            textExcerpt: this.extractExcerpt(irRec, 200),
            ...(rawChildren
              ? {
                  childCount: rawChildren.length,
                  childrenSummary: rawChildren.slice(0, 20).map((child) => ({
                    ...(typeof child.id === 'string'
                      ? { nodeId: child.id }
                      : {}),
                    kind: child.kind,
                    excerpt: this.extractExcerpt(child, 80),
                  })),
                }
              : {}),
            ...(tableLayout
              ? {
                  tableLayoutSummary: {
                    rowCount: tableLayout.rowCount,
                    colCount: tableLayout.colCount,
                    headerRowCount: tableLayout.headerRowCount,
                    noteCount: tableLayout.notes.length,
                    footnoteCount: tableLayout.footnotes.length,
                  },
                }
              : {}),
          },
        });
      }
      if (!includeTableLayout && node.tableLayout) {
        const nodeWithoutLayout = { ...node };
        delete nodeWithoutLayout.tableLayout;
        return jsonResult({ ...meta, node: nodeWithoutLayout });
      }
      return jsonResult({ ...meta, node });
    }

    const { container: body, ...meta } = await this.ops.container(
      documentId,
      container!,
      options,
    );
    if (view === 'summary') {
      const { nodes, ...rest } = body;
      return jsonResult({
        ...meta,
        container: {
          ...rest,
          nodeCount: nodes.length,
          items: nodes.slice(0, 50).map((item) => {
            const rec = item as unknown as Record<string, unknown>;
            return {
              ...(typeof rec.id === 'string' ? { nodeId: rec.id } : {}),
              kind: rec.kind,
              excerpt: this.extractExcerpt(rec, 120),
            };
          }),
          ...(nodes.length > 50 ? { truncated: true } : {}),
        },
      });
    }
    return jsonResult({ ...meta, container: body });
  }

  /**
   * 批量写入。把参数组装成与 `POST /api/documents/:id/operations` 相同的请求体（来源固定为 ai，
   * client 取本会话的 clientInfo.name），走同一个解析函数与 `DocumentOpsService.apply`。
   */
  private async applyOperations(
    args: ToolArgs,
    context: McpToolContext,
  ): Promise<CallToolResult> {
    assertOnlyKeys(args, ['documentId', 'baseRevision', 'operations', 'note']);
    const documentId = parseDocumentId(args.documentId);
    const request = parseDocumentOperationsRequest({
      baseRevision: args.baseRevision,
      operations: args.operations,
      source: 'ai',
      client: normalizeClientName(context.clientName),
      ...(args.note === undefined ? {} : { note: args.note }),
    });
    return jsonResult(await this.ops.apply(documentId, request));
  }

  /**
   * 校验文档（只读）。检查逻辑全部在 `ExportService.validateForExport`：它与各导出接口共用同一个读取与检查方法，
   * 所以这里的 exports 与真正导出时的导出前检查不会分叉。本工具不经过 `DocumentOpsService`（那条路径会补 nodeId 并写库）。
   */
  private async validateDocument(args: ToolArgs): Promise<CallToolResult> {
    assertOnlyKeys(args, ['documentId', 'summaryOnly', 'maxIssues']);
    const documentId = parseDocumentId(args.documentId);
    const summaryOnly = optionalBoolean(args, 'summaryOnly') ?? false;
    const maxIssues = optionalIntegerInRange(args, 'maxIssues', 1);
    const validation = await this.exportService.validateForExport(documentId);
    const exportOptions = { summaryOnly, maxIssues };
    const exports = {
      docx: exportCheckResult(validation.checks.docx, exportOptions),
      pdf: {
        ...exportCheckResult(validation.checks.pdf, exportOptions),
        available: validation.pdfAvailable,
      },
      xml: exportCheckResult(validation.checks.xml, exportOptions),
      html: exportCheckResult(validation.checks.html, exportOptions),
    };
    const countBySeverity = (severity: string) =>
      validation.problems.filter((p) => p.severity === severity).length;
    const problemSummary = {
      total: validation.problems.length,
      error: countBySeverity('error'),
      warning: countBySeverity('warning'),
      info: countBySeverity('info'),
    };
    if (summaryOnly) {
      return jsonResult({
        revision: validation.revision,
        problemSummary,
        exports,
        quality: {
          profile: validation.quality.profile,
          rulesVersion: validation.quality.rulesVersion,
          summary: validation.quality.summary,
          coverage: validation.quality.coverage,
        },
      });
    }
    const problems =
      maxIssues !== undefined && validation.problems.length > maxIssues
        ? validation.problems.slice(0, maxIssues)
        : validation.problems;
    const qualityIssues =
      maxIssues !== undefined && validation.quality.issues.length > maxIssues
        ? validation.quality.issues.slice(0, maxIssues)
        : validation.quality.issues;
    const exportProblemsTruncated =
      maxIssues !== undefined &&
      [
        validation.checks.docx,
        validation.checks.pdf,
        validation.checks.xml,
        validation.checks.html,
      ].some((check) => check !== null && check.problems.length > maxIssues);
    const truncated =
      maxIssues !== undefined &&
      (problems.length < validation.problems.length ||
        qualityIssues.length < validation.quality.issues.length ||
        exportProblemsTruncated);
    return jsonResult({
      revision: validation.revision,
      problems,
      quality:
        qualityIssues.length < validation.quality.issues.length
          ? { ...validation.quality, issues: qualityIssues }
          : validation.quality,
      exports,
      ...(truncated
        ? {
            problemSummary,
            truncated: {
              problems: validation.problems.length > problems.length,
              qualityIssues:
                validation.quality.issues.length > qualityIssues.length,
              exportProblems: exportProblemsTruncated,
            },
          }
        : {}),
    });
  }

  /**
   * 出件。调用与 REST 导出接口相同的 `ExportService.export*`（含导出前检查），不重复实现任何导出逻辑；
   * 文件内容不进入工具结果：只有下载地址，以及（给了 outputPath 时）写到本机的文件。
   *
   * 顺序：先校验参数与 outputPath（开关、解析路径、扩展名、父目录、允许目录、已存在），再导出，最后写文件——
   * 路径不对时不会白白跑一遍 PDF 管线。outputPath 只能写到允许目录内（相对路径与只给文件名相对于第一个允许目录），
   * 约束见 mcp-file-output.ts。
   * 日志只记录文档 id、格式、字节数与错误码，不记录路径。
   */
  private async exportDocument(
    args: ToolArgs,
    context: McpToolContext,
  ): Promise<CallToolResult> {
    assertOnlyKeys(args, ['documentId', 'format', 'outputPath', 'overwrite']);
    const documentId = parseDocumentId(args.documentId);
    const format = requiredEnum(args, 'format', EXPORT_FORMATS);
    const outputPath = optionalNonEmptyString(
      args,
      'outputPath',
      '导出文件的文件名或路径',
    );
    const overwrite = optionalBoolean(args, 'overwrite') ?? false;

    const target =
      outputPath === undefined
        ? undefined
        : await prepareOutputTarget(outputPath, format, overwrite);
    const exported = await this.runExport(documentId, format);

    if (target !== undefined) {
      if (format === 'xml') {
        const actualExt = extname(exported.filename).toLowerCase();
        const targetExt = extname(target).toLowerCase();
        if (targetExt !== actualExt) {
          throw new OutputFileException(
            400,
            'invalid-output-extension',
            actualExt === '.zip'
              ? `该文档含图片资源，XML 导出为资源包（.zip），请把 outputPath 的扩展名改为 .zip（当前：${target}）`
              : `该文档不含图片资源，XML 导出为单个 .xml 文件，请把 outputPath 的扩展名改为 .xml（当前：${target}）`,
          );
        }
      }
      try {
        await writeOutputFile(target, exported.bytes, overwrite);
      } catch (error) {
        // 错误消息里有路径，不进日志：只记错误码。
        const code =
          error instanceof HttpException
            ? (error.getResponse() as { code?: unknown }).code
            : undefined;
        this.logger.warn(
          `文档 #${documentId} 的 ${format} 导出文件写入本机失败（${typeof code === 'string' ? code : '未知'}）`,
        );
        throw error;
      }
      this.logger.log(
        `文档 #${documentId} 的 ${format} 导出文件已写入本机（${exported.bytes.length} 字节）`,
      );
    }
    return jsonResult({
      format,
      filename: exported.filename,
      size: exported.bytes.length,
      warnings: exported.warnings,
      downloadUrl: `${downloadBaseUrl(context.host)}/api/documents/${documentId}/export/${format}`,
      ...(target === undefined ? {} : { savedTo: target }),
    });
  }

  /** 按格式调用对应的 ExportService 方法（REST 导出接口调用的同一批），统一成字节与告警。 */
  private async runExport(
    documentId: number,
    format: ExportFormat,
  ): Promise<{
    bytes: Uint8Array;
    warnings: ExportWarning[];
    filename: string;
  }> {
    switch (format) {
      case 'docx': {
        const { bytes, warnings, filename } =
          await this.exportService.exportDocx(documentId);
        return { bytes, warnings, filename };
      }
      case 'pdf': {
        const { bytes, warnings, filename } =
          await this.exportService.exportPdf(documentId);
        return { bytes, warnings, filename };
      }
      case 'xml': {
        const { bytes, warnings, filename } =
          await this.exportService.exportXml(documentId);
        return { bytes, warnings, filename };
      }
      case 'html': {
        const { content, filename } =
          await this.exportService.exportHtml(documentId);
        return { bytes: Buffer.from(content, 'utf8'), warnings: [], filename };
      }
      case 'json': {
        const { content, filename } =
          await this.exportService.exportJson(documentId);
        return { bytes: Buffer.from(content, 'utf8'), warnings: [], filename };
      }
    }
  }

  private getAuthoringReference(args: ToolArgs): Promise<CallToolResult> {
    assertOnlyKeys(args, ['topic', 'topics']);
    const topic = optionalEnum(args, 'topic', AUTHORING_REFERENCE_TOPICS);
    const topics = optionalEnumArray(
      args,
      'topics',
      AUTHORING_REFERENCE_TOPICS,
      MAX_AUTHORING_TOPICS_PER_CALL,
    );
    if (topic !== undefined && topics !== undefined) {
      throw new BadRequestException('topic 与 topics 不能同时指定');
    }
    const text = getAuthoringReferenceContent(authoringReference, {
      ...(topic !== undefined ? { topic } : {}),
      ...(topics !== undefined ? { topics } : {}),
    });
    return Promise.resolve({
      content: [{ type: 'text', text }],
    });
  }

  private async listTemplates(args: ToolArgs): Promise<CallToolResult> {
    assertOnlyKeys(args, []);
    const list = await this.templates.list();
    return jsonResult({
      templates: list.map((tpl) => ({
        id: tpl.id,
        uid: tpl.uid,
        name: tpl.name,
        description: tpl.description,
        baseType: tpl.baseType,
        defaultStage: tpl.defaultStage,
        defaultMeta: tpl.defaultMeta,
        ...(tpl.coverLayout ? { coverLayout: tpl.coverLayout } : {}),
        source: tpl.source,
        readonly: tpl.readonly,
        revision: tpl.revision,
        hasPreviousContent: Boolean(tpl.hasPreviousContent),
      })),
    });
  }

  private parseTemplateIdentifier(raw: unknown): string | number {
    if (typeof raw === 'number') {
      if (!Number.isSafeInteger(raw) || raw < 1) {
        throw new BadRequestException('templateId 必须是正整数或非空字符串');
      }
      return raw;
    }
    if (typeof raw === 'string' && raw.trim().length > 0) {
      return raw.trim();
    }
    throw new BadRequestException('templateId 必须是正整数或非空字符串');
  }

  private async getTemplate(args: ToolArgs): Promise<CallToolResult> {
    assertOnlyKeys(args, ['templateId', 'nodeId', 'container']);
    const templateId = this.parseTemplateIdentifier(args.templateId);
    const nodeId = optionalNonEmptyString(args, 'nodeId', '节点 id');
    const container = optionalNonEmptyString(args, 'container', '容器名');
    if (nodeId !== undefined && container !== undefined) {
      throw new BadRequestException('nodeId 与 container 不能同时指定');
    }

    const tpl = await this.templates.resolveByIdentifier(templateId);
    const normalized = normalizeContent(tpl.content);

    if (nodeId !== undefined) {
      const read = readNode(normalized, nodeId);
      if (!read.ok) {
        throw new BadRequestException({
          statusCode: read.code === 'node-not-found' ? 404 : 422,
          code: read.code,
          message: read.reason,
        });
      }
      return jsonResult({
        templateId: tpl.id,
        revision: tpl.revision,
        node: read.node,
      });
    }

    if (container !== undefined) {
      if (!(READABLE_CONTAINERS as readonly string[]).includes(container)) {
        throw new BadRequestException({
          code: 'invalid-container',
          message: `container 必须是 ${READABLE_CONTAINERS.join('、')} 之一`,
        });
      }
      const read = readContainer(
        normalized,
        container as (typeof READABLE_CONTAINERS)[number],
      );
      if (!read.ok) {
        throw new BadRequestException({
          code: read.code,
          message: read.reason,
        });
      }
      return jsonResult({
        templateId: tpl.id,
        revision: tpl.revision,
        container: read.container,
      });
    }

    return jsonResult({
      template: {
        id: tpl.id,
        uid: tpl.uid,
        name: tpl.name,
        description: tpl.description,
        baseType: tpl.baseType,
        defaultStage: tpl.defaultStage,
        defaultMeta: tpl.defaultMeta,
        ...(tpl.coverLayout ? { coverLayout: tpl.coverLayout } : {}),
        source: tpl.source,
        readonly: tpl.readonly,
        revision: tpl.revision,
        hasPreviousContent: Boolean(tpl.hasPreviousContent),
      },
      outline: buildOutline(normalized),
    });
  }

  private async createTemplate(
    args: ToolArgs,
    context: McpToolContext,
  ): Promise<CallToolResult> {
    assertOnlyKeys(args, [
      'name',
      'baseType',
      'description',
      'defaultStage',
      'defaultMeta',
      'coverLayout',
      'fromDocumentId',
      'fromTemplateId',
      'operations',
    ]);
    const name = requiredNonEmptyString(args, 'name', '模板名称');
    const baseType = optionalEnum(args, 'baseType', STANDARD_TYPES);
    const defaultStage = optionalEnum(args, 'defaultStage', DOCUMENT_STAGES);
    const description = optionalString(args, 'description');

    const { operations, ...rest } = args;
    const prevalidatedOps =
      operations !== undefined
        ? parseDocumentOperationsRequest({
            baseRevision: 0,
            operations,
            source: 'ai',
            client: normalizeClientName(context.clientName),
          })
        : undefined;

    const baseUrl = editorBaseUrl();
    const created = await this.templates.create(
      {
        ...rest,
        name,
        ...(baseType !== undefined ? { baseType } : {}),
        ...(defaultStage !== undefined ? { defaultStage } : {}),
        ...(description !== undefined ? { description } : {}),
      },
      'agent',
    );

    let finalRevision = created.revision;
    if (prevalidatedOps !== undefined) {
      try {
        const applied = await this.templates.applyOperations(created.id, {
          ...prevalidatedOps,
          baseRevision: created.revision,
        });
        finalRevision = applied.revision;
      } catch (error) {
        await this.templates.remove(created.id).catch(() => undefined);
        throw error;
      }
    }

    return jsonResult({
      templateId: created.id,
      uid: created.uid,
      revision: finalRevision,
      name: created.name,
      editorUrl: `${baseUrl}/templates/${created.id}`,
    });
  }

  private async updateTemplate(args: ToolArgs): Promise<CallToolResult> {
    assertOnlyKeys(args, [
      'templateId',
      'baseRevision',
      'name',
      'description',
      'baseType',
      'defaultStage',
      'defaultMeta',
      'coverLayout',
    ]);
    const { templateId: rawId, ...body } = args;
    const templateId = parseDocumentId(rawId);
    const updated = await this.templates.update(templateId, body, 'agent');
    return jsonResult({
      templateId: updated.id,
      uid: updated.uid,
      revision: updated.revision,
      name: updated.name,
    });
  }

  private async applyTemplateOperations(
    args: ToolArgs,
    context: McpToolContext,
  ): Promise<CallToolResult> {
    assertOnlyKeys(args, ['templateId', 'baseRevision', 'operations', 'note']);
    const templateId = parseDocumentId(args.templateId);
    const request = parseDocumentOperationsRequest({
      baseRevision: args.baseRevision,
      operations: args.operations,
      source: 'ai',
      client: normalizeClientName(context.clientName),
      ...(args.note === undefined ? {} : { note: args.note }),
    });
    const result = await this.templates.applyOperations(templateId, request);
    return jsonResult({
      templateId: result.template.id,
      revision: result.revision,
      operations: result.operations,
      problems: result.problems,
      warnings: result.warnings,
    });
  }

  private async applyTemplate(
    args: ToolArgs,
    context: McpToolContext,
  ): Promise<CallToolResult> {
    assertOnlyKeys(args, [
      'documentId',
      'baseRevision',
      'templateId',
      'metaMode',
    ]);
    const documentId = parseDocumentId(args.documentId);
    const baseRevision = parseBaseRevision(args.baseRevision);
    const templateId = parseTemplateIdentifier(args.templateId);
    const metaMode = optionalEnum(args, 'metaMode', APPLY_TEMPLATE_META_MODES);
    const result = await this.templates.applyTemplateToDocument(
      documentId,
      {
        baseRevision,
        templateId,
        ...(metaMode !== undefined ? { metaMode } : {}),
      },
      {
        source: 'ai',
        client: normalizeClientName(context.clientName),
      },
    );
    return jsonResult(result);
  }
}
