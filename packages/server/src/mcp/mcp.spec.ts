/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-call --
   工具结果是运行时解析出来的 JSON（形状因工具而异），用例按需逐字段断言，不为每种形状单独声明类型。 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { InternalServerErrorException, Logger } from '@nestjs/common';
import {
  DocumentStage,
  StandardType,
  createNewDocument,
  type NewDocForm,
} from '@ses/shared';
import type { DocumentChangeEvent } from '../document/document-events.service';
import { DocumentEntity } from '../document/document.entity';
import { MAX_CLIENT_LENGTH } from '../version/version.service';
import {
  normalizeContent,
  normalizeContentDetailed,
} from '../editor-schema/editor-schema';
import { readZipEntries } from '../export/__fixtures__/read-zip';
import {
  canonical,
  chapter,
  doc,
  para,
  sampleDocument,
} from '../test-support/sample-documents';
import {
  connectMcp,
  TEST_CLIENT_INFO,
  type McpTestClient,
} from '../test-support/mcp-test-client';
import { createTestApp, type TestApp } from '../test-support/test-app';
import { MCP_INSTRUCTIONS } from './mcp.constants';

const AUTHORING_REFERENCE_PATH = join(
  __dirname,
  '../../../../docs/wp9-authoring-reference.md',
);

const SECRET = '机密正文-8f3a91';

/** 深拷贝并去掉所有节点的 nodeId 属性（nodeId 是随机生成的，比较内容时要忽略）。 */
function stripNodeIds<T>(value: T): T {
  if (Array.isArray(value)) {
    return (value as unknown[]).map((item) => stripNodeIds(item)) as T;
  }
  if (typeof value !== 'object' || value === null) return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([key]) => key !== 'nodeId')
      .map(([key, item]) => [key, stripNodeIds(item)]),
  ) as T;
}
const meta = { titleCn: 'MCP 测试标准', standardType: 'national' };

describe('MCP 工具', () => {
  let t: TestApp;
  let mcp: McpTestClient;
  let savedMetadataWrite: string | undefined;

  beforeEach(async () => {
    savedMetadataWrite = process.env.SES_MCP_ALLOW_METADATA_WRITE;
    process.env.SES_MCP_ALLOW_METADATA_WRITE = '1';
    // 会话建立等日志在每个用例里都会出现，保持测试输出干净；需要检查日志的用例自行读取 mock 记录。
    jest.spyOn(Logger.prototype, 'log').mockImplementation();
    t = await createTestApp();
    mcp = await connectMcp(t);
  });
  afterEach(async () => {
    await mcp.close();
    await t.app.close();
    jest.restoreAllMocks();
    delete process.env.SES_EDITOR_BASE_URL;
    if (savedMetadataWrite === undefined)
      delete process.env.SES_MCP_ALLOW_METADATA_WRITE;
    else process.env.SES_MCP_ALLOW_METADATA_WRITE = savedMetadataWrite;
  });

  /** 直接写库建一份带完整 nodeId 的示例文档（nodeId 见 sampleDocument 的说明）。 */
  async function createSampleDoc(
    content: Record<string, unknown> = canonical(sampleDocument()),
  ): Promise<number> {
    const created = await t.documents.create({
      title: 'MCP 测试标准',
      meta,
      stage: 'working_draft',
      content,
    });
    return created.id;
  }

  function collectEvents(id: number): DocumentChangeEvent[] {
    const collected: DocumentChangeEvent[] = [];
    t.events.events(id).subscribe((event) => collected.push(event));
    return collected;
  }

  it('archived documents remain readable and visible but reject MCP writes', async () => {
    const id = await createSampleDoc();
    await t.http.post(`/api/documents/${id}/archive`).expect(200);
    const listing = await mcp.call('list_documents');
    expect(listing.body.documents).toEqual(expect.arrayContaining([expect.objectContaining({ id, archivedAt: expect.any(String) })]));
    const metadata = await mcp.call('get_document_metadata', { documentId: id });
    expect(metadata.body).toMatchObject({ documentId: id, archivedAt: expect.any(String) });
    expect((await mcp.call('get_outline', { documentId: id })).isError).toBe(false);
    expect((await mcp.call('validate_document', { documentId: id })).isError).toBe(false);
    const update = await mcp.call('update_document_metadata', { documentId: id, baseRevision: 1, title: 'blocked' });
    expect(update.body).toMatchObject({ status: 409 });
  });

  it('requires server opt-in for metadata writes and keeps reads available', async () => {
    const id = await createSampleDoc();
    const events = collectEvents(id);
    const before = await t.documents.findOne(id);
    for (const setting of [undefined, 'false', '0', 'yes']) {
      if (setting === undefined)
        delete process.env.SES_MCP_ALLOW_METADATA_WRITE;
      else process.env.SES_MCP_ALLOW_METADATA_WRITE = setting;
      const read = await mcp.call('get_document_metadata', { documentId: id });
      expect(read.body).toMatchObject({ documentId: id, revision: 0 });
      for (const extra of [{}, { allowMetadataWrite: true }]) {
        const denied = await mcp.call('update_document_metadata', {
          documentId: id,
          baseRevision: 0,
          meta: { titleCn: 'blocked' },
          ...extra,
        });
        expect(denied.body).toMatchObject({
          status: 403,
          code: 'metadata-write-disabled',
        });
      }
      expect(await t.documents.findOne(id)).toEqual(before);
      expect(events).toEqual([]);
    }
    process.env.SES_MCP_ALLOW_METADATA_WRITE = ' TrUe ';
    const enabled = await mcp.call('update_document_metadata', {
      documentId: id,
      baseRevision: 0,
      meta: { titleCn: 'allowed' },
    });
    expect(enabled.body).toMatchObject({ revision: 1, title: 'allowed' });
    expect(events).toEqual([
      expect.objectContaining({ revision: 1, source: 'ai' }),
    ]);
  });

  it('reads and patches metadata with revision checking and an AI event', async () => {
    const id = await createSampleDoc();
    const events = collectEvents(id);
    const read = await mcp.call('get_document_metadata', { documentId: id });
    expect(read.body).toMatchObject({ documentId: id, revision: 0, meta });
    expect(read.body.content).toBeUndefined();
    const updated = await mcp.call('update_document_metadata', {
      documentId: id,
      baseRevision: 0,
      meta: { titleCn: '新标题', titleEn: '' },
    });
    expect(updated.body).toMatchObject({
      revision: 1,
      title: '新标题',
      meta: { ...meta, titleCn: '新标题', titleEn: '' },
    });
    expect(events).toEqual([
      expect.objectContaining({
        source: 'ai',
        client: TEST_CLIENT_INFO.name,
        revision: 1,
      }),
    ]);
    const stale = await mcp.call('update_document_metadata', {
      documentId: id,
      baseRevision: 0,
      stage: 'working_draft',
    });
    expect(stale.body.status).toBe(409);
    expect(
      (
        await mcp.call('update_document_metadata', {
          documentId: id,
          meta: { titleCn: 'x' },
        })
      ).body.status,
    ).toBe(428);
    expect(
      (
        await mcp.call('update_document_metadata', {
          documentId: id,
          baseRevision: 1,
          meta: { unknown: 'x' },
        })
      ).body.status,
    ).toBe(400);
  });

  it('updates a coverless document without adding nodes or a subsequent repair revision', async () => {
    const id = await createSampleDoc();
    const before = await t.documents.findOne(id);
    const updated = await mcp.call('update_document_metadata', {
      documentId: id,
      baseRevision: 0,
      meta: { titleCn: '新标题' },
    });
    expect(updated.body.revision).toBe(1);
    const after = await t.documents.findOne(id);
    expect(after.meta.titleCn).toBe('新标题');
    expect(after.content).toEqual(before.content);
    const outline = await mcp.call('get_outline', { documentId: id });
    expect(outline.body.revision).toBe(1);
    expect((await t.documents.findOne(id)).revision).toBe(1);
  });

  it('reconciles explicitly edited document settings with structured metadata', async () => {
    const publisher = {
      type: 'publisher',
      attrs: { nodeId: 'publisher-old' },
      content: [{ type: 'text', text: '旧发布单位' }],
    };
    const language = {
      type: 'language',
      attrs: { nodeId: 'lang-zh', tag: 'zh' },
    };
    const id = await createSampleDoc({
      type: 'doc',
      content: [{ type: 'metadataBlock', content: [publisher, language] }],
    });
    const updated = await mcp.call('update_document_metadata', {
      documentId: id,
      baseRevision: 0,
      meta: { issuer: '' },
    });
    expect(updated.isError).toBe(false);
    expect(updated.body.meta.issuer).toBe('');
    expect((await t.documents.findOne(id)).content).toEqual({
      type: 'doc',
      content: [{ type: 'metadataBlock', content: [language] }],
    });
  });

  it('metadata patch validates fields and preserves content for empty metadata patches', async () => {
    const id = await createSampleDoc({
      type: 'standardDoc',
      content: [
        { type: 'coverPage', attrs: { nodeId: 'cover', titleCn: '旧' } },
        { type: 'paragraph', attrs: { nodeId: 'p' } },
      ],
    });
    const before = await t.documents.findOne(id);
    for (const patch of [
      { meta: { standardType: 'bad' } },
      { stage: 'bad' },
      { title: '  ' },
      { meta: { titleCn: '' } },
      { meta: { issuer: 1 } },
      { meta: {} },
      { unknown: 1 },
    ]) {
      expect(
        (
          await mcp.call('update_document_metadata', {
            documentId: id,
            baseRevision: 0,
            ...patch,
          })
        ).body.status,
      ).toBe(400);
    }
    expect((await t.documents.findOne(id)).revision).toBe(0);
    await mcp.call('update_document_metadata', {
      documentId: id,
      baseRevision: 0,
      title: '独立标题',
      meta: {},
    });
    expect((await t.documents.findOne(id)).content).toEqual(before.content);
    await mcp.call('update_document_metadata', {
      documentId: id,
      baseRevision: 1,
      meta: { titleCn: '更新' },
    });
    const after = await t.documents.findOne(id);
    if (!after.content) throw new Error('expected document content');
    expect((after.content.content as any[])[0].attrs).toMatchObject({
      nodeId: 'cover',
      titleCn: '更新',
    });
  });

  it('inserts and replaces a table with stable footnote references', async () => {
    const id = await createSampleDoc();
    const table = {
      kind: 'table',
      id: 'tab-new',
      caption: '数据',
      rows: [
        [
          {
            content: [
              {
                text: '数值',
                marks: [
                  { type: 'tableFootnoteRef', targetId: 'fn1', id: 'ref1' },
                  { type: 'tableFootnoteRef', targetId: 'fn1', id: 'ref2' },
                ],
              },
            ],
          },
        ],
      ],
      footnotes: [{ id: 'fn1', content: '说明' }],
    };
    const inserted = await mcp.call('apply_operations', {
      documentId: id,
      baseRevision: 0,
      operations: [
        { op: 'insert', parent: 'ch-req', position: 'end', content: [table] },
      ],
    });
    expect(inserted.isError).toBe(false);
    const read = await mcp.call('get_node', {
      documentId: id,
      nodeId: 'tab-new',
    });
    expect(read.body.node.replaceable).toBe(true);
    expect(JSON.stringify(read.body.node.ir)).toContain('ref1');
    expect(JSON.stringify(read.body.node.ir)).toContain('ref2');
    const replaced = await mcp.call('apply_operations', {
      documentId: id,
      baseRevision: read.body.revision,
      operations: [
        { op: 'replace', nodeId: 'tab-new', content: [read.body.node.ir] },
      ],
    });
    expect(replaced.isError).toBe(false);
    const reread = await mcp.call('get_node', {
      documentId: id,
      nodeId: 'tab-new',
    });
    expect(reread.body.node.ir).toEqual(read.body.node.ir);
    const beforeInvalid = await t.documents.findOne(id);
    const invalid = await mcp.call('apply_operations', {
      documentId: id,
      baseRevision: replaced.body.revision,
      operations: [
        { op: 'insert', parent: 'ch-req', position: 'end', content: ['有效'] },
        {
          op: 'insert',
          parent: 'ch-req',
          position: 'end',
          content: [
            {
              ...table,
              id: 'another',
              rows: [
                [
                  {
                    content: [
                      {
                        text: 'x',
                        marks: [
                          { type: 'tableFootnoteRef', targetId: 'missing' },
                        ],
                      },
                    ],
                  },
                ],
              ],
              footnotes: [],
            },
          ],
        },
      ],
    });
    expect(invalid.isError).toBe(true);
    expect(invalid.body.status).toBe(422);
    expect(JSON.stringify(invalid.body)).toContain('表脚注');
    expect(await t.documents.findOne(id)).toEqual(beforeInvalid);
  });

  // ---------------------------------------------------------------------------
  describe('initialize 与工具清单', () => {
    it('initialize：服务端信息、能力与工作流说明（instructions）', () => {
      expect(mcp.client.getServerVersion()).toMatchObject({ name: 'ses' });
      expect(mcp.client.getServerCapabilities()?.tools).toBeDefined();
      const instructions = mcp.client.getInstructions();
      expect(instructions).toBe(MCP_INSTRUCTIONS);
      // 工作流要点：先读写作说明；结构树 → 节点；baseRevision 取最近一次返回的 revision；冲突重读；
      // 写完用 validate_document 检查、用 export_document 出件；AI 修改可回滚。
      for (const keyword of [
        'get_authoring_reference',
        'get_outline',
        'get_node',
        'apply_operations',
        'baseRevision',
        'revision',
        '409',
        '重新读取',
        'validate_document',
        'export_document',
        'outputPath',
        // outputPath 只能写到允许目录；只给文件名即可，savedTo 是实际路径。
        '文件名',
        'savedTo',
        'output-dir-not-allowed',
        'SES_MCP_OUTPUT_DIRS',
        'AI 修改',
        '回滚',
      ]) {
        expect(instructions).toContain(keyword);
      }
      expect(instructions).toMatch(/明确要求打开.*新建.*导入.*批量修改成功.*收尾.*一次 open_document_view/);
      expect(instructions).toContain(
        '在对话正文附上可点击的 editorUrl 工作台 Markdown 链接',
      );
      expect(instructions).toMatch(/主文档.*未指定.*最后成功.*其余.*链接/);
      // 四条分层读取与校验策略
      expect(instructions).toContain('浅层目录');
      expect(instructions).toContain('view: "summary"');
      expect(instructions).toContain('目标节点完整数据');
      expect(instructions).toContain('summaryOnly: true');
    });

    it('get_outline / get_node / validate_document 描述明确分层读取与校验摘要优先策略', async () => {
      const { tools } = await mcp.client.listTools();
      const byName = Object.fromEntries(tools.map((tool) => [tool.name, tool]));
      expect(byName.get_outline.description).toContain('浅层目录');
      expect(byName.get_outline.description).toContain('省略则默认全部展开');
      expect(byName.get_node.description).toContain('view:"summary"');
      expect(byName.get_node.description).toContain('默认 view:"full"');
      expect(byName.validate_document.description).toContain('summaryOnly:true');
      expect(byName.validate_document.description).toContain('发现问题或导出受阻');
    });

    it('export_document 的描述与 outputPath 参数说明：只能写到允许目录、只给文件名即可、savedTo 是实际路径', async () => {
      const { tools } = await mcp.client.listTools();
      const tool = tools.find((item) => item.name === 'export_document')!;
      for (const keyword of [
        '只能写到服务端允许的目录',
        '文件名',
        'SES-exports',
        'output-dir-not-allowed',
        'SES_MCP_OUTPUT_DIRS',
        'savedTo',
        'file-exists',
        'file-write-disabled',
      ]) {
        expect(tool.description).toContain(keyword);
      }
      // 不再要求「绝对路径」。
      const outputPath = (
        tool.inputSchema as { properties: Record<string, any> }
      ).properties.outputPath;
      expect(outputPath.description).toContain('文件名');
      expect(outputPath.description).toContain('允许');
      expect(outputPath.description).not.toContain('这个绝对路径');
    });

    it('listTools：恰好 17 个工具，名称不带前缀', async () => {
      const { tools } = await mcp.client.listTools();
      expect(tools.map((tool) => tool.name)).toEqual([
        'list_documents',
        'create_document',
        'open_document_view',
        'get_document_metadata',
        'update_document_metadata',
        'get_outline',
        'get_node',
        'apply_operations',
        'validate_document',
        'export_document',
        'get_authoring_reference',
        'list_templates',
        'get_template',
        'create_template',
        'update_template',
        'apply_template_operations',
        'apply_template',
      ]);
    });

    it('listTools：描述是中文且写明用途；annotations 符合约定', async () => {
      const { tools } = await mcp.client.listTools();
      const byName = Object.fromEntries(tools.map((tool) => [tool.name, tool]));

      for (const tool of tools) {
        expect(tool.description).toMatch(/[一-鿿]/);
        expect(tool.description!.length).toBeGreaterThan(30);
        expect(tool.annotations?.openWorldHint).toBe(false);
        expect(tool.outputSchema).toBeUndefined();
      }
      for (const name of [
        'list_documents',
        'open_document_view',
        'get_document_metadata',
        'validate_document',
        'get_authoring_reference',
        'list_templates',
        'get_template',
      ]) {
        expect(byName[name].annotations).toEqual({
          readOnlyHint: true,
          openWorldHint: false,
        });
      }
      // get_outline、get_node 不是只读：它们经 DocumentOpsService.prepare() 取文档，库内 nodeId 缺失或重复时
      // 会先补齐并保存（revision 加 1、发 system 事件），标成 readOnlyHint: true 会误导客户端把它们当作无副作用。
      // 不具破坏性（只补 id）；幂等：第一次修复后 nodeId 完整，重复调用不再写库、结果相同。
      for (const name of ['get_outline', 'get_node']) {
        expect(byName[name].annotations).toEqual({
          readOnlyHint: false,
          destructiveHint: false,
          idempotentHint: true,
          openWorldHint: false,
        });
        // 描述必须如实写明会写库，与 annotations 一致。
        expect(byName[name].description).toContain('补齐');
        expect(byName[name].description).toContain('并保存');
      }
      expect(byName.create_document.annotations).toEqual({
        readOnlyHint: false,
        destructiveHint: false,
        openWorldHint: false,
      });
      expect(byName.create_template.annotations).toEqual({
        readOnlyHint: false,
        destructiveHint: false,
        openWorldHint: false,
      });
      expect(byName.update_template.annotations).toEqual({
        readOnlyHint: false,
        destructiveHint: false,
        openWorldHint: false,
      });
      expect(byName.apply_template.annotations).toEqual({
        readOnlyHint: false,
        destructiveHint: false,
        openWorldHint: false,
      });
      expect(byName.apply_operations.annotations).toEqual({
        readOnlyHint: false,
        destructiveHint: true,
        openWorldHint: false,
      });
      expect(byName.apply_template_operations.annotations).toEqual({
        readOnlyHint: false,
        destructiveHint: true,
        openWorldHint: false,
      });
      // export_document 的 overwrite 可以替换用户机器上的文件。
      expect(byName.export_document.annotations).toEqual({
        readOnlyHint: false,
        destructiveHint: true,
        openWorldHint: false,
      });
    });

    it('listTools：inputSchema 是对象 Schema，必填项与取值范围正确', async () => {
      const { tools } = await mcp.client.listTools();
      const schema = (name: string) =>
        tools.find((tool) => tool.name === name)!.inputSchema as {
          type: string;
          properties: Record<string, any>;
          required?: string[];
          additionalProperties?: boolean;
        };

      for (const tool of tools) {
        expect(tool.inputSchema.type).toBe('object');
        expect((tool.inputSchema as any).additionalProperties).toBe(false);
      }
      expect(schema('list_documents').properties).toMatchObject({
        query: { type: 'string' },
        includeArchived: { type: 'boolean' },
        limit: { type: 'integer', minimum: 1 },
      });
      expect(schema('open_document_view')).toMatchObject({
        required: ['documentId'],
        properties: {
          documentId: { type: 'integer', minimum: 1 },
          nodeId: { type: 'string', minLength: 1 },
        },
      });
      expect(Object.keys(schema('get_authoring_reference').properties)).toEqual([
        'topic',
        'topics',
      ]);

      const create = schema('create_document');
      expect(create.required).toEqual(['titleCn']);
      expect(create.properties.standardType.enum).toEqual(
        Object.values(StandardType),
      );
      expect(create.properties.stage.enum).toEqual(
        Object.values(DocumentStage),
      );
      expect(Object.keys(create.properties)).toEqual(
        expect.arrayContaining([
          'titleCn',
          'standardType',
          'stage',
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
        ]),
      );

      expect(schema('get_outline').required).toEqual(['documentId']);
      expect(schema('get_outline').properties.documentId.type).toBe('integer');

      const getNode = schema('get_node');
      expect(getNode.required).toEqual(['documentId']);
      expect(Object.keys(getNode.properties)).toEqual([
        'documentId',
        'nodeId',
        'container',
        'view',
        'includeTableLayout',
        'readOnly',
      ]);
      expect(getNode.properties.container.enum).toEqual([
        'foreword',
        'introduction',
        'bibliography',
      ]);

      const apply = schema('apply_operations');
      expect(apply.required).toEqual([
        'documentId',
        'baseRevision',
        'operations',
      ]);
      expect(Object.keys(apply.properties)).toEqual([
        'documentId',
        'baseRevision',
        'operations',
        'note',
      ]);
      // source、client 由服务端决定，不是 AI 可以填写的参数。
      expect(apply.properties).not.toHaveProperty('source');
      expect(apply.properties).not.toHaveProperty('client');
      expect(apply.properties.operations.items.properties.op.enum).toEqual([
        'insert',
        'replace',
        'delete',
        'move',
        'patch_table',
      ]);
      expect(
        apply.properties.operations.items.properties.patches.items.properties
          .action.enum,
      ).toEqual([
        'set_cell',
        'insert_row',
        'delete_row',
        'add_note',
        'update_note',
        'delete_note',
        'add_footnote',
        'update_footnote',
        'delete_footnote',
        'set_caption',
        'set_unit',
      ]);
      expect(
        schema('apply_template_operations').properties.operations.items
          .properties.op.enum,
      ).toEqual(['insert', 'replace', 'delete', 'move', 'patch_table']);

      const validate = schema('validate_document');
      expect(validate.required).toEqual(['documentId']);
      expect(Object.keys(validate.properties)).toEqual([
        'documentId',
        'summaryOnly',
        'maxIssues',
      ]);

      const exportSchema = schema('export_document');
      expect(exportSchema.required).toEqual(['documentId', 'format']);
      expect(Object.keys(exportSchema.properties)).toEqual([
        'documentId',
        'format',
        'outputPath',
        'overwrite',
      ]);
      expect(exportSchema.properties.format.enum).toEqual([
        'docx',
        'pdf',
        'xml',
        'html',
        'json',
      ]);
      expect(exportSchema.properties.outputPath.type).toBe('string');
      expect(exportSchema.properties.overwrite.type).toBe('boolean');
    });

    it('未知工具名：isError 结果（与 SDK McpServer 的处理一致），不是协议错误', async () => {
      for (const name of ['validate_doc', 'export_documents', 'nope']) {
        const result = await mcp.call(name, {});
        expect(result.isError).toBe(true);
        expect(result.body).toMatchObject({
          status: 404,
          code: 'tool-not-found',
        });
        expect(result.body.message).toContain(name);
        expect(result.body.message).toContain('list_documents');
      }
    });
  });

  // ---------------------------------------------------------------------------
  describe('create_document', () => {
    /** 工具参数 → 编辑器「新建文档」表单（未给出的字段为空串，阶段缺省为工作草案）。 */
    function formFor(args: Record<string, any>): NewDocForm {
      return {
        type: args.standardType,
        stage: args.stage ?? 'working_draft',
        stdPrefix: '',
        stdNo: '',
        titleCn: args.titleCn,
        titleEn: '',
        icsCode: '',
        ccsCode: '',
        issuer: '',
        applicant: '',
        proposer: '',
        technicalCommittee: '',
        replaces: '',
        consistency: '',
        industryName: '',
        regionName: '',
        coverDesignation: '',
        ...Object.fromEntries(
          Object.entries(args).filter(
            ([key]) => !['standardType', 'stage'].includes(key),
          ),
        ),
      } as NewDocForm;
    }

    const cases: Array<[string, Record<string, unknown>]> = [
      [
        '只给必填项的国家标准',
        { titleCn: '最小标准', standardType: 'national' },
      ],
      [
        '填满封面信息的行业标准（含阶段与首尾空白）',
        {
          titleCn: '  信息技术 标准化文件编辑系统 通用要求 ',
          standardType: 'industry',
          stage: 'review_draft',
          titleEn: 'Information technology — Editor — General requirements',
          stdPrefix: 'SJ/T',
          stdNo: '12345—2026',
          icsCode: '35.240.99',
          ccsCode: 'L 70',
          issuer: '工业和信息化部',
          applicant: '中国电子技术标准化研究院、某某大学',
          proposer: '工业和信息化部',
          technicalCommittee: '全国信息技术标准化技术委员会（SAC/TC 28）',
          replaces: 'SJ/T 1—2020',
          consistency: '（ISO 1234:2020，MOD）',
          industryName: '电子',
        },
      ],
      [
        '地方标准',
        {
          titleCn: '地方标准示例',
          standardType: 'local',
          stdPrefix: 'DB33/T',
          regionName: '浙江省',
          stage: 'comment_draft',
        },
      ],
      [
        '团体标准（覆盖封面称谓）',
        {
          titleCn: '团体标准示例',
          standardType: 'group',
          stdPrefix: 'T/ZSA',
          coverDesignation: '某某协会团体标准',
        },
      ],
      ['企业标准', { titleCn: '企业标准示例', standardType: 'enterprise' }],
      [
        '指导性技术文件',
        {
          titleCn: '指导性文件示例',
          standardType: 'guidance',
          stdNo: '99—2026',
        },
      ],
    ];

    it.each(cases)(
      '%s：与编辑器 createNewDocument 的结果一致（标题、阶段、meta 相同；正文只多了 nodeId 与 schema 缺省属性）',
      async (_name, args) => {
        const result = await mcp.call('create_document', args);
        expect(result.isError).toBe(false);
        const { documentId, revision, title, editorUrl } = result.body;
        expect(revision).toBe(0);
        expect(editorUrl).toBe(`http://localhost:5173/editor/${documentId}`);

        const expected = createNewDocument(formFor(args));
        expect(title).toBe(expected.title);

        // 库里保存的是 JSON，期望值先过一遍 JSON 往返（去掉 undefined 字段）。
        const expectedJson = JSON.parse(JSON.stringify(expected)) as {
          title: string;
          stage: string;
          meta: unknown;
          content: Record<string, unknown>;
        };
        const stored = await t.documents.findOne(documentId);
        expect(stored.revision).toBe(0);
        expect({
          title: stored.title,
          stage: stored.stage,
          meta: stored.meta,
        }).toEqual({
          title: expectedJson.title,
          stage: expectedJson.stage,
          meta: expectedJson.meta,
        });

        // 正文：createNewDocument 的输出没有 nodeId；这里保存的是同一份内容经过服务端规范化的结果
        // （编辑器打开文档后保存的也是这个形态：补上 nodeId 和 schema 的缺省属性）。
        // 1) createNewDocument 的每个节点、属性和文字都原样保留（原始内容是保存内容的子集）；
        expect(stored.content).toMatchObject(expectedJson.content);
        // 2) 多出来的只有 nodeId 与 schema 缺省属性：去掉 nodeId 后等于对原始内容单独做规范化；
        expect(stripNodeIds(stored.content)).toEqual(
          stripNodeIds(normalizeContent(expectedJson.content)),
        );
        // 3) 已经规范，之后的读取不会再补 nodeId、不会写库。
        expect(normalizeContentDetailed(stored.content).nodeIdsRepaired).toBe(
          false,
        );

        // 编辑器首页的做法：把 createNewDocument 的结果原样 POST 给 REST 接口（不带 nodeId，也不规范化）。
        // 标题、阶段、meta 与 MCP 创建的相同；正文规范化之后与 MCP 创建的相同。
        const viaRest = await t.http
          .post('/api/documents')
          .send(createNewDocument(formFor(args)))
          .expect(201);
        const restBody = viaRest.body as DocumentEntity;
        expect({
          title: restBody.title,
          stage: restBody.stage,
          meta: restBody.meta,
        }).toEqual({
          title: stored.title,
          stage: stored.stage,
          meta: stored.meta,
        });
        expect(restBody.content).toEqual(expectedJson.content);
        expect(normalizeContentDetailed(restBody.content).nodeIdsRepaired).toBe(
          true,
        );
        expect(stripNodeIds(stored.content)).toEqual(
          stripNodeIds(normalizeContent(restBody.content)),
        );
      },
    );

    it('返回 structuredContent，与文本正文相同', async () => {
      const result = await mcp.call('create_document', {
        titleCn: '结构化结果',
        standardType: 'national',
      });
      expect(result.structured).toEqual(result.body);
      expect(Object.keys(result.body).sort()).toEqual([
        'documentId',
        'editorUrl',
        'revision',
        'title',
      ]);
    });

    it('editorUrl 使用环境变量 SES_EDITOR_BASE_URL（去掉末尾斜杠；空白视为未设置）', async () => {
      process.env.SES_EDITOR_BASE_URL = 'https://ses.example.com:8443/';
      const custom = await mcp.call('create_document', {
        titleCn: '甲',
        standardType: 'national',
      });
      expect(custom.body.editorUrl).toBe(
        `https://ses.example.com:8443/editor/${custom.body.documentId}`,
      );

      process.env.SES_EDITOR_BASE_URL = '   ';
      const blank = await mcp.call('create_document', {
        titleCn: '乙',
        standardType: 'national',
      });
      expect(blank.body.editorUrl).toBe(
        `http://localhost:5173/editor/${blank.body.documentId}`,
      );
    });

    it('create_document 之后直接读取：revision 不变，没有规范化写入，没有变更事件', async () => {
      const { body: created } = await mcp.call('create_document', {
        titleCn: '可读写',
        standardType: 'national',
      });
      const events = collectEvents(created.documentId);

      const outline = await mcp.call('get_outline', {
        documentId: created.documentId,
      });
      expect(outline.isError).toBe(false);
      expect(outline.body.revision).toBe(created.revision);
      expect(outline.body.revision).toBe(0);
      const chapters = outline.body.outline.body.map(
        (item: { title: string }) => item.title,
      );
      expect(chapters).toEqual(['范围', '规范性引用文件', '术语和定义']);

      // 结构树里的 nodeId 可以直接用于读取，读取之后仍然没有写库。
      const first = outline.body.outline.body[0].nodeId as string;
      const node = await mcp.call('get_node', {
        documentId: created.documentId,
        nodeId: first,
      });
      expect(node.isError).toBe(false);
      expect(node.body.revision).toBe(0);
      const foreword = await mcp.call('get_node', {
        documentId: created.documentId,
        container: 'foreword',
      });
      expect(foreword.body.revision).toBe(0);

      expect((await t.documents.findOne(created.documentId)).revision).toBe(0);
      expect(events).toEqual([]);
    });

    it('create_document 之后直接用返回的 revision 调用 apply_operations：成功，revision 变为 1（不会 409）', async () => {
      const { body: created } = await mcp.call('create_document', {
        titleCn: '新建后立即写入',
        standardType: 'national',
      });
      expect(created.revision).toBe(0);
      const events = collectEvents(created.documentId);

      const applied = await mcp.call('apply_operations', {
        documentId: created.documentId,
        baseRevision: created.revision,
        operations: [
          {
            op: 'insert',
            parent: 'introduction',
            position: 'end',
            content: ['引言第一段。'],
          },
          {
            op: 'insert',
            parent: 'bibliography',
            position: 'end',
            content: ['GB/T 1.1—2020 标准化工作导则'],
          },
        ],
      });
      expect(applied.isError).toBe(false);
      expect(applied.body.revision).toBe(1);

      const stored = await t.documents.findOne(created.documentId);
      expect(stored.revision).toBe(1);
      expect(
        (stored.content as { content: Array<{ type: string }> }).content.map(
          (node) => node.type,
        ),
      ).toEqual([
        'coverPage',
        'foreword',
        'introduction',
        'chapter',
        'chapter',
        'chapter',
        'bibliography',
      ]);
      // 只有这一次 AI 写入：没有先发生的规范化写入（system 事件）。
      expect(events.map((event) => [event.source, event.revision])).toEqual([
        ['ai', 1],
      ]);
      const versions = await t.versions.findByDocument(created.documentId);
      expect(versions).toHaveLength(1);
      expect(versions[0]).toMatchObject({ source: 'ai' });
    });

    it.each([
      ['缺少 titleCn', { standardType: 'national' }, 'titleCn'],
      [
        'titleCn 为空白',
        { titleCn: '   ', standardType: 'national' },
        'titleCn',
      ],
      [
        'titleCn 不是字符串',
        { titleCn: 5, standardType: 'national' },
        'titleCn',
      ],
      ['缺少 standardType', { titleCn: '甲' }, 'standardType'],
      [
        '未知的 standardType',
        { titleCn: '甲', standardType: 'iso' },
        'standardType',
      ],
      [
        '未知的 stage',
        { titleCn: '甲', standardType: 'national', stage: 'draft' },
        'stage',
      ],
      [
        '可选字段不是字符串',
        { titleCn: '甲', standardType: 'national', icsCode: 35 },
        'icsCode',
      ],
      [
        '未知参数',
        { titleCn: '甲', standardType: 'national', title_cn: '乙' },
        'title_cn',
      ],
    ])(
      '参数错误（%s）：isError 400，不创建文档',
      async (_name, args, field) => {
        const result = await mcp.call('create_document', args);
        expect(result.isError).toBe(true);
        expect(result.body.status).toBe(400);
        expect(result.body.message).toContain(field);
        expect(await t.documents.findAll()).toEqual([]);
      },
    );
  });

  // ---------------------------------------------------------------------------
  it('编辑器地址含凭据时在创建前拒绝，不回显凭据或留下新文档、模板', async () => {
    process.env.SES_EDITOR_BASE_URL = 'https://user:secret@ses.example.com';
    const templates = await t.templates.list();
    for (const result of [
      await mcp.call('create_document', { titleCn: '测试', standardType: 'national' }),
      await mcp.call('create_template', { name: '测试', baseType: 'group' }),
    ]) {
      expect(result.body).toMatchObject({ code: 'invalid-editor-base-url' });
      expect(JSON.stringify(result)).not.toContain('secret');
    }
    expect(await t.documents.findSummaries()).toEqual([]);
    expect(await t.templates.list()).toEqual(templates);
  });

  describe('list_documents', () => {
    it('没有文档时返回空列表', async () => {
      const result = await mcp.call('list_documents');
      expect(result.isError).toBe(false);
      expect(result.body).toEqual({ documents: [] });
      expect(result.structured).toEqual({ documents: [] });
    });

    it('每项只有 id、title、stage、revision、updatedAt，不含 meta 与正文', async () => {
      const id = await createSampleDoc(
        canonical(
          // 正文里放一个特征串：整个返回文本都不应出现它
          JSON.parse(
            JSON.stringify(sampleDocument()).replace('前言第一段。', SECRET),
          ),
        ),
      );
      const created = await mcp.call('create_document', {
        titleCn: '另一份',
        standardType: 'group',
      });
      expect(created.isError).toBe(false);

      const result = await mcp.call('list_documents');
      const { documents } = result.body as {
        documents: Array<Record<string, unknown>>;
      };
      expect(documents).toHaveLength(2);
      for (const item of documents) {
        expect(Object.keys(item).sort()).toEqual([
          'archivedAt',
          'id',
          'revision',
          'stage',
          'title',
          'updatedAt',
        ]);
        expect(new Date(item.updatedAt as string).toISOString()).toBe(
          item.updatedAt,
        );
      }
      const byId = Object.fromEntries(documents.map((d) => [d.id, d]));
      expect(byId[id]).toMatchObject({
        title: 'MCP 测试标准',
        stage: 'working_draft',
        revision: 0,
      });
      const text = JSON.stringify(result.body);
      expect(text).not.toContain(SECRET);
      expect(text).not.toContain('"content"');
      expect(text).not.toContain('"meta"');
    });

    it('只查询摘要列，不经过读取整篇文档的 findAll', async () => {
      await createSampleDoc();
      const findAll = jest.spyOn(t.documents, 'findAll');
      const find = jest.spyOn(
        t.dataSource.getRepository(DocumentEntity),
        'find',
      );
      await mcp.call('list_documents');
      expect(findAll).not.toHaveBeenCalled();
      expect(find).toHaveBeenCalledTimes(1);
      const options = find.mock.calls[0][0];
      expect(options?.select).toEqual({
        archivedAt: true,
        id: true,
        title: true,
        stage: true,
        revision: true,
        updatedAt: true,
      });
    });

    it('最近修改的在前', async () => {
      const first = await createSampleDoc();
      const second = await createSampleDoc();
      const third = await createSampleDoc();
      await t.dataSource.query(
        `UPDATE documents SET updatedAt = '2024-01-01 00:00:00' WHERE id = ${second}`,
      );
      await t.dataSource.query(
        `UPDATE documents SET updatedAt = '2025-01-01 00:00:00' WHERE id = ${first}`,
      );
      await t.dataSource.query(
        `UPDATE documents SET updatedAt = '2026-01-01 00:00:00' WHERE id = ${third}`,
      );
      const { body } = await mcp.call('list_documents');
      expect(body.documents.map((d: { id: number }) => d.id)).toEqual([
        third,
        first,
        second,
      ]);
    });

    it('revision 反映写入后的值', async () => {
      const id = await createSampleDoc();
      await mcp.call('apply_operations', {
        documentId: id,
        baseRevision: 0,
        operations: [{ op: 'delete', nodeId: 'p-extra' }],
      });
      const { body } = await mcp.call('list_documents');
      expect(body.documents[0]).toMatchObject({ id, revision: 1 });
    });

    it('多余参数 400', async () => {
      const result = await mcp.call('list_documents', { unknownParam: 5 });
      expect(result.isError).toBe(true);
      expect(result.body.status).toBe(400);
    });
  });

  // ---------------------------------------------------------------------------
  describe('get_outline 与 get_node', () => {
    it('get_outline：返回 { revision, outline }，与 DocumentOpsService.outline 一致', async () => {
      const id = await createSampleDoc();
      const result = await mcp.call('get_outline', { documentId: id });
      expect(result.isError).toBe(false);
      expect(result.body).toEqual(
        JSON.parse(JSON.stringify(await t.ops.outline(id))),
      );
      expect(result.structured).toEqual(result.body);
      expect(result.body.revision).toBe(0);
      expect(
        result.body.outline.body.map((item: { nodeId: string }) => item.nodeId),
      ).toEqual(['ch-scope', 'ch-req', 'ch-extra']);
    });

    it('get_node：用 nodeId 读取，返回 { revision, node }', async () => {
      const id = await createSampleDoc();
      const result = await mcp.call('get_node', {
        documentId: id,
        nodeId: 'cl-2',
      });
      expect(result.isError).toBe(false);
      expect(result.body).toEqual(
        JSON.parse(JSON.stringify(await t.ops.node(id, 'cl-2'))),
      );
      expect(result.body).not.toHaveProperty('container');
      expect(result.body.node).toMatchObject({
        nodeId: 'cl-2',
        kind: 'clause',
        number: '2.2',
        replaceable: true,
      });
    });

    it('get_node：用 container 读取，返回 { revision, container }', async () => {
      const id = await createSampleDoc();
      const result = await mcp.call('get_node', {
        documentId: id,
        container: 'foreword',
      });
      expect(result.isError).toBe(false);
      expect(result.body).toEqual(
        JSON.parse(JSON.stringify(await t.ops.container(id, 'foreword'))),
      );
      expect(result.body).not.toHaveProperty('node');
      expect(result.body.container).toMatchObject({
        container: 'foreword',
        exists: true,
      });

      const absent = await mcp.call('get_node', {
        documentId: id,
        container: 'bibliography',
      });
      expect(absent.body.container).toMatchObject({
        container: 'bibliography',
        exists: false,
        nodes: [],
      });
    });

    it('get_node：nodeId 与 container 必须恰好给一个', async () => {
      const id = await createSampleDoc();
      const both = await mcp.call('get_node', {
        documentId: id,
        nodeId: 'cl-1',
        container: 'foreword',
      });
      expect(both.isError).toBe(true);
      expect(both.body.status).toBe(400);
      expect(both.body.message).toContain('恰好');

      const neither = await mcp.call('get_node', { documentId: id });
      expect(neither.isError).toBe(true);
      expect(neither.body.status).toBe(400);
      expect(neither.body.message).toContain('恰好');
    });

    it('get_node：未知 nodeId 404 并带 code；表内部节点 422；非法容器 400', async () => {
      const id = await createSampleDoc();

      const missing = await mcp.call('get_node', {
        documentId: id,
        nodeId: 'no-such-node',
      });
      expect(missing.isError).toBe(true);
      expect(missing.body).toMatchObject({
        status: 404,
        code: 'node-not-found',
      });
      expect(missing.body.message).toContain('no-such-node');

      const inner = await mcp.call('get_node', {
        documentId: id,
        nodeId: 'tbl-1-r1c1',
      });
      expect(inner.isError).toBe(true);
      expect(inner.body).toMatchObject({
        status: 422,
        code: 'node-not-addressable',
      });
      expect(inner.body.message).toContain('tbl-1');

      const badContainer = await mcp.call('get_node', {
        documentId: id,
        container: 'body',
      });
      expect(badContainer.isError).toBe(true);
      expect(badContainer.body).toMatchObject({
        status: 400,
        code: 'invalid-container',
      });
    });

    it('get_node：nodeId 或 container 为空串、类型不对 → 400', async () => {
      const id = await createSampleDoc();
      for (const extra of [
        { nodeId: '' },
        { nodeId: 5 },
        { container: '' },
        { container: ['foreword'] },
      ]) {
        const result = await mcp.call('get_node', { documentId: id, ...extra });
        expect(result.isError).toBe(true);
        expect(result.body.status).toBe(400);
      }
    });

    it('get_node readOnly:true 可复用预览 id，完整、摘要及查找失败都不保存修复', async () => {
      const id = await createSampleDoc(
        doc(chapter(null, '范围', para('dup', '甲'), para('dup', '乙'))) as never,
      );
      const before = await t.documents.findOne(id);
      const events = collectEvents(id);
      const update = jest.spyOn(t.documents, 'update');
      const args = { documentId: id, readOnly: true };
      const preview = await mcp.call('get_outline', args);
      const nodeId = preview.body.outline.body[0].nodeId as string;
      for (const view of ['summary', 'full']) {
        const node = await mcp.call('get_node', { ...args, nodeId, view });
        expect(node.body).toMatchObject({
          revision: 0,
          nodeIdsRepaired: true,
          node: { nodeId },
        });
        const container = await mcp.call('get_node', {
          ...args,
          container: 'foreword',
          view,
        });
        expect(container.body).toMatchObject({
          revision: 0,
          nodeIdsRepaired: true,
          container: { exists: false },
        });
      }
      const missing = await mcp.call('get_node', { ...args, nodeId: 'absent' });
      expect(missing.body.status).toBe(404);
      expect(update).not.toHaveBeenCalled();
      expect(events).toEqual([]);
      expect(await t.documents.findOne(id)).toMatchObject({
        revision: 0,
        content: before.content,
      });
      const normal = await mcp.call('get_node', { documentId: id, nodeId: 'dup' });
      expect(normal.body.revision).toBe(1);
      expect(normal.body).not.toHaveProperty('nodeIdsRepaired');
    });

    it('get_outline readOnly:true：不补写库内 nodeId、不递增 revision、不发事件，且后续默认读取仍会修复', async () => {
      const bare = () =>
        doc(chapter(null, '范围', para(null, '没有 nodeId 的段落。'))) as never;
      const id = await createSampleDoc(bare());
      const events = collectEvents(id);
      const update = jest.spyOn(t.documents, 'update');

      const preview = await mcp.call('get_outline', {
        documentId: id,
        readOnly: true,
      });
      expect(preview.isError).toBe(false);
      expect(preview.body.revision).toBe(0);
      expect(preview.body.nodeIdsRepaired).toBe(true);
      expect(preview.body.outline.body[0].nodeId).toMatch(/^preview-/);
      expect(update).not.toHaveBeenCalled();
      expect(events).toEqual([]);
      const stored = await t.documents.findOne(id);
      expect(stored.revision).toBe(0);
      expect(normalizeContentDetailed(stored.content).nodeIdsRepaired).toBe(
        true,
      );

      // 默认读取仍保持原有规范化持久化行为。
      const repaired = await mcp.call('get_outline', { documentId: id });
      expect(repaired.isError).toBe(false);
      expect(repaired.body.revision).toBe(1);
      expect(repaired.body.nodeIdsRepaired).toBeUndefined();
      expect(update).toHaveBeenCalledTimes(1);
      expect(events).toHaveLength(1);
    });

    it('nodeId 缺失的文档：get_outline 首次读取补齐并保存（revision 加 1、发 system 事件、无版本记录），之后重复读取不再写库、结果相同', async () => {
      // 这是 get_outline、get_node 不标 readOnlyHint 的原因（见 listTools 用例），也是 idempotentHint 的依据。
      const bare = () =>
        doc(chapter(null, '范围', para(null, '没有 nodeId 的段落。'))) as never;
      const id = await createSampleDoc(bare());
      const events = collectEvents(id);

      const first = await mcp.call('get_outline', { documentId: id });
      expect(first.isError).toBe(false);
      expect(first.body.revision).toBe(1);
      expect((await t.documents.findOne(id)).revision).toBe(1);
      expect(events).toHaveLength(1);
      expect(events[0]).toMatchObject({
        documentId: id,
        revision: 1,
        source: 'system',
      });
      expect(await t.versions.findByDocument(id)).toEqual([]);
      const nodeId = first.body.outline.body[0].nodeId as string;
      expect(nodeId).toBeTruthy();

      // 幂等：此后无论调用多少次、用哪个读取工具，都不再写库。
      const update = jest.spyOn(t.documents, 'update');
      const second = await mcp.call('get_outline', { documentId: id });
      const node = await mcp.call('get_node', { documentId: id, nodeId });
      expect(second.body).toEqual(first.body);
      expect(node.body.revision).toBe(1);
      expect(update).not.toHaveBeenCalled();
      expect(events).toHaveLength(1);
    });

    it('nodeId 缺失的文档：get_node 首次读取同样补齐并保存（revision 加 1）', async () => {
      const id = await createSampleDoc(
        doc(chapter(null, '范围', para(null, '没有 nodeId 的段落。'))) as never,
      );
      const result = await mcp.call('get_node', {
        documentId: id,
        container: 'foreword',
      });
      expect(result.isError).toBe(false);
      expect(result.body.revision).toBe(1);
      expect((await t.documents.findOne(id)).revision).toBe(1);
    });

    it('未知文档 404；documentId 缺失或不是正整数 400', async () => {
      for (const [tool, args] of [
        ['get_outline', {}],
        ['get_node', { nodeId: 'x' }],
        ['get_node', { container: 'foreword' }],
      ] as const) {
        const unknown = await mcp.call(tool, { documentId: 99999, ...args });
        expect(unknown.isError).toBe(true);
        expect(unknown.body.status).toBe(404);
      }
      for (const documentId of [undefined, 0, -3, 1.5, '1', null]) {
        const result = await mcp.call('get_outline', { documentId });
        expect(result.isError).toBe(true);
        expect(result.body.status).toBe(400);
        expect(result.body.message).toContain('documentId');
      }
    });

    it('文档内容为空 → 422', async () => {
      const created = await t.documents.create({
        title: '空',
        meta,
        stage: 'working_draft',
      });
      const result = await mcp.call('get_outline', { documentId: created.id });
      expect(result.isError).toBe(true);
      expect(result.body.status).toBe(422);
    });
  });

  // ---------------------------------------------------------------------------
  describe('apply_operations', () => {
    const insertClause = (id = 'cl-new') => ({
      op: 'insert',
      parent: 'ch-req',
      position: { after: 'cl-2' },
      content: [
        { kind: 'clause', id, title: '新增条', children: ['新增条正文。'] },
      ],
    });

    it('成功：revision 加 1，生成 source=ai 的版本记录，client 为该会话的 clientInfo.name', async () => {
      const id = await createSampleDoc();
      const events = collectEvents(id);

      const result = await mcp.call('apply_operations', {
        documentId: id,
        baseRevision: 0,
        operations: [insertClause()],
        note: '补充一条',
      });
      expect(result.isError).toBe(false);
      expect(result.body.revision).toBe(1);
      expect(result.body.operations).toHaveLength(1);
      expect(result.body.operations[0]).toMatchObject({
        index: 0,
        op: 'insert',
      });
      expect(result.body.operations[0].inserted).toContain('cl-new');
      expect(result.body.problems).toBeInstanceOf(Array);
      expect(result.body.warnings).toEqual([]);
      expect(typeof result.body.versionId).toBe('number');
      expect(result.structured).toEqual(result.body);

      // 文档
      const stored = await t.documents.findOne(id);
      expect(stored.revision).toBe(1);
      const outline = await mcp.call('get_outline', { documentId: id });
      expect(outline.body.revision).toBe(1);

      // 版本记录
      const versions = await t.versions.findByDocument(id);
      expect(versions).toHaveLength(1);
      expect(versions[0]).toMatchObject({
        id: result.body.versionId,
        documentId: id,
        source: 'ai',
        client: TEST_CLIENT_INFO.name,
        note: '补充一条',
      });
      const detail = await t.versions.findOne(result.body.versionId);
      expect(detail.baseContent).toEqual(canonical(sampleDocument()));
      expect(detail.content).toEqual(stored.content);

      // 变更事件
      expect(events).toHaveLength(1);
      expect(events[0]).toMatchObject({
        documentId: id,
        revision: 1,
        source: 'ai',
        client: TEST_CLIENT_INFO.name,
      });
    });

    it('没有 note 时自动生成摘要；可连续写入，每次以返回的 revision 为 baseRevision', async () => {
      const id = await createSampleDoc();
      const first = await mcp.call('apply_operations', {
        documentId: id,
        baseRevision: 0,
        operations: [insertClause('cl-a')],
      });
      const second = await mcp.call('apply_operations', {
        documentId: id,
        baseRevision: first.body.revision,
        operations: [
          { op: 'replace', nodeId: 'p-scope', content: ['改写后的范围。'] },
          { op: 'delete', nodeId: 'p-extra' },
        ],
      });
      expect(second.isError).toBe(false);
      expect(second.body.revision).toBe(2);
      const versions = await t.versions.findByDocument(id);
      expect(versions.map((v) => v.note)).toEqual([
        'AI 修改：替换 1 处、删除 1 处',
        'AI 修改：插入 1 处',
      ]);
    });

    it('过期的 baseRevision：isError 409，带当前 revision，提示重新读取；文档与版本不变', async () => {
      const id = await createSampleDoc();
      await mcp.call('apply_operations', {
        documentId: id,
        baseRevision: 0,
        operations: [insertClause()],
      });

      const stale = await mcp.call('apply_operations', {
        documentId: id,
        baseRevision: 0,
        operations: [{ op: 'delete', nodeId: 'p-extra' }],
      });
      expect(stale.isError).toBe(true);
      expect(stale.body.status).toBe(409);
      expect(stale.body.revision).toBe(1);
      expect(stale.body.message).toContain('请重新读取后再修改');
      expect((await t.documents.findOne(id)).revision).toBe(1);
      expect(await t.versions.findByDocument(id)).toHaveLength(1);
    });

    it('操作不合法：整批不写入，isError 带逐项 issues', async () => {
      const id = await createSampleDoc();

      // 形状错误（400）
      const shape = await mcp.call('apply_operations', {
        documentId: id,
        baseRevision: 0,
        operations: [{ op: 'delete', nodeId: 'p-extra' }, { op: 'explode' }],
      });
      expect(shape.isError).toBe(true);
      expect(shape.body.status).toBe(400);
      expect(shape.body.issues).toEqual([
        expect.objectContaining({
          operationIndex: 1,
          code: 'unknown-operation',
          path: 'operations[1].op',
        }),
      ]);

      // 引擎拒绝（422）：节点不存在；第一个操作本身合法，也不能写入
      const engine = await mcp.call('apply_operations', {
        documentId: id,
        baseRevision: 0,
        operations: [
          { op: 'delete', nodeId: 'p-extra' },
          { op: 'delete', nodeId: 'no-such-node' },
        ],
      });
      expect(engine.isError).toBe(true);
      expect(engine.body.status).toBe(422);
      expect(engine.body.issues).toEqual([
        expect.objectContaining({
          code: 'node-not-found',
          operationIndex: 1,
        }),
      ]);

      // 片段不合法（422）
      const fragment = await mcp.call('apply_operations', {
        documentId: id,
        baseRevision: 0,
        operations: [
          {
            op: 'insert',
            parent: 'ch-extra',
            position: 'end',
            content: [{ kind: 'quote', content: ['暂不支持'] }],
          },
        ],
      });
      expect(fragment.isError).toBe(true);
      expect(fragment.body.status).toBe(422);
      expect(fragment.body.issues[0].code).toBe('unsupported-kind');

      expect((await t.documents.findOne(id)).revision).toBe(0);
      expect(await t.versions.findByDocument(id)).toEqual([]);
    });

    it('写作片段的显式 id 不能是容器名：整批不写入，isError 带 invalid-id 与路径；换成普通 id 即可写入', async () => {
      const id = await createSampleDoc();
      const operations = (chapterId: string) => [
        // 第一个操作本身合法，也不能写入
        { op: 'delete', nodeId: 'p-extra' },
        {
          op: 'insert',
          parent: 'body',
          position: 'end',
          content: [{ kind: 'chapter', id: chapterId, title: '新章' }],
        },
      ];

      // id 为 body 的章永远无法作为 insert / move 的 parent（parent: "body" 指正文容器），所以拒绝。
      const rejected = await mcp.call('apply_operations', {
        documentId: id,
        baseRevision: 0,
        operations: operations('body'),
      });
      expect(rejected.isError).toBe(true);
      expect(rejected.body.status).toBe(422);
      expect(rejected.body.issues).toEqual([
        expect.objectContaining({
          operationIndex: 1,
          path: 'operations[1].content[0].id',
          code: 'invalid-id',
          nodeId: 'body',
          reason: expect.stringContaining('「body」是保留的容器名'),
        }),
      ]);
      expect((await t.documents.findOne(id)).revision).toBe(0);
      expect(await t.versions.findByDocument(id)).toEqual([]);

      const accepted = await mcp.call('apply_operations', {
        documentId: id,
        baseRevision: 0,
        operations: operations('ch-new'),
      });
      expect(accepted.isError).toBe(false);
      expect(accepted.body.revision).toBe(1);
      expect(accepted.body.operations[1].inserted).toContain('ch-new');
    });

    it.each([
      [
        '缺少 baseRevision',
        { operations: [{ op: 'delete', nodeId: 'x' }] },
        428,
      ],
      [
        'baseRevision 不是非负整数',
        { baseRevision: -1, operations: [{ op: 'delete', nodeId: 'x' }] },
        400,
      ],
      ['缺少 operations', { baseRevision: 0 }, 400],
      ['operations 为空数组', { baseRevision: 0, operations: [] }, 400],
      [
        'operations 不是数组',
        { baseRevision: 0, operations: { op: 'delete', nodeId: 'x' } },
        400,
      ],
      [
        'note 超长',
        {
          baseRevision: 0,
          operations: [{ op: 'delete', nodeId: 'x' }],
          note: 'n'.repeat(501),
        },
        400,
      ],
      [
        'note 不是字符串',
        {
          baseRevision: 0,
          operations: [{ op: 'delete', nodeId: 'x' }],
          note: 5,
        },
        400,
      ],
    ])('参数错误（%s）→ isError %i', async (_name, args, status) => {
      const id = await createSampleDoc();
      const result = await mcp.call('apply_operations', {
        documentId: id,
        ...args,
      });
      expect(result.isError).toBe(true);
      expect(result.body.status).toBe(status);
      expect((await t.documents.findOne(id)).revision).toBe(0);
    });

    it('不接受 source、client 等未声明的参数（AI 不能自称人工修改或冒用他人身份）', async () => {
      const id = await createSampleDoc();
      for (const extra of [{ source: 'human' }, { client: '别的客户端' }]) {
        const result = await mcp.call('apply_operations', {
          documentId: id,
          baseRevision: 0,
          operations: [{ op: 'delete', nodeId: 'p-extra' }],
          ...extra,
        });
        expect(result.isError).toBe(true);
        expect(result.body.status).toBe(400);
        expect(result.body.message).toContain(Object.keys(extra)[0]);
      }
      expect((await t.documents.findOne(id)).revision).toBe(0);
    });

    it('未知文档 404', async () => {
      const result = await mcp.call('apply_operations', {
        documentId: 424242,
        baseRevision: 0,
        operations: [{ op: 'delete', nodeId: 'x' }],
      });
      expect(result.isError).toBe(true);
      expect(result.body.status).toBe(404);
    });

    it('走现有的 DocumentOpsService.apply：请求体来源固定为 ai，client 经过清洗', async () => {
      const id = await createSampleDoc();
      const apply = jest.spyOn(t.ops, 'apply');
      await mcp.call('apply_operations', {
        documentId: id,
        baseRevision: 0,
        operations: [{ op: 'delete', nodeId: 'p-extra' }],
        note: '说明',
      });
      expect(apply).toHaveBeenCalledTimes(1);
      expect(apply).toHaveBeenCalledWith(id, {
        baseRevision: 0,
        operations: [{ op: 'delete', nodeId: 'p-extra' }],
        source: 'ai',
        client: TEST_CLIENT_INFO.name,
        note: '说明',
      });
    });

    describe('clientInfo.name 的清洗', () => {
      async function writeAs(name: string): Promise<{
        version: { client: string | null };
        event: DocumentChangeEvent;
      }> {
        const other = await connectMcp(t, { name, version: '1' });
        try {
          const id = await createSampleDoc();
          const events = collectEvents(id);
          const result = await other.call('apply_operations', {
            documentId: id,
            baseRevision: 0,
            operations: [{ op: 'delete', nodeId: 'p-extra' }],
          });
          expect(result.isError).toBe(false);
          const [version] = await t.versions.findByDocument(id);
          return { version, event: events[0] };
        } finally {
          await other.close();
        }
      }

      it('去掉控制字符与首尾空白', async () => {
        const { version, event } = await writeAs(
          ' \tbad\u0007\nclient\u0000‮ ',
        );
        expect(version.client).toBe('badclient');
        expect(event.client).toBe('badclient');
      });

      it(`超长截断到 ${MAX_CLIENT_LENGTH} 个字符`, async () => {
        const { version, event } = await writeAs('长'.repeat(500));
        expect(version.client).toBe('长'.repeat(MAX_CLIENT_LENGTH));
        expect(event.client).toBe('长'.repeat(MAX_CLIENT_LENGTH));
      });

      it('清洗后为空则用 mcp', async () => {
        for (const name of ['', '   ', '\n\t\u0007']) {
          const { version, event } = await writeAs(name);
          expect(version.client).toBe('mcp');
          expect(event.client).toBe('mcp');
        }
      });

      it('每个会话用自己的名称', async () => {
        const id = await createSampleDoc();
        const alpha = await connectMcp(t, { name: 'alpha', version: '1' });
        const beta = await connectMcp(t, { name: 'beta', version: '1' });
        try {
          await alpha.call('apply_operations', {
            documentId: id,
            baseRevision: 0,
            operations: [{ op: 'delete', nodeId: 'p-extra' }],
          });
          await beta.call('apply_operations', {
            documentId: id,
            baseRevision: 1,
            operations: [{ op: 'delete', nodeId: 'p-scope' }],
          });
        } finally {
          await alpha.close();
          await beta.close();
        }
        const versions = await t.versions.findByDocument(id);
        expect(versions.map((v) => v.client)).toEqual(['beta', 'alpha']);
      });
    });
  });

  // ---------------------------------------------------------------------------
  describe('get_authoring_reference', () => {
    it('无参返回精简索引；topic=full 原样返回 docs/wp9-authoring-reference.md 全文；支持按主题与多主题读取', async () => {
      const onDisk = readFileSync(AUTHORING_REFERENCE_PATH, 'utf-8');
      expect(onDisk.length).toBeGreaterThan(10_000);

      const indexResult = await mcp.client.callTool({
        name: 'get_authoring_reference',
        arguments: {},
      });
      expect(indexResult.isError).toBeFalsy();
      const indexContent = indexResult.content as Array<{
        type: string;
        text: string;
      }>;
      expect(indexContent).toHaveLength(1);
      expect(indexContent[0].type).toBe('text');
      expect(indexContent[0].text).toContain('# 写作参考索引');
      expect(Buffer.byteLength(indexContent[0].text, 'utf8')).toBeLessThan(4096);
      expect(indexResult.structuredContent).toBeUndefined();

      const fullResult = await mcp.client.callTool({
        name: 'get_authoring_reference',
        arguments: { topic: 'full' },
      });
      expect(fullResult.isError).toBeFalsy();
      const fullContent = fullResult.content as Array<{
        type: string;
        text: string;
      }>;
      expect(fullContent[0].text).toBe(onDisk);
      expect(fullResult.structuredContent).toBeUndefined();

      const tableResult = await mcp.client.callTool({
        name: 'get_authoring_reference',
        arguments: { topics: ['paragraph', 'table'] },
      });
      expect(tableResult.isError).toBeFalsy();
      const tableText = (tableResult.content as Array<{ text: string }>)[0].text;
      expect(tableText).toContain('### 4.1 段落');
      expect(tableText).toContain('### 4.3 表');
      expect(tableText).toContain('## 9. 局部表格操作');
      expect(tableText).not.toContain('### 4.11 参考文献条目');
    });

    it('多余参数或同时传 topic/topics 返回 400', async () => {
      const oversized = await mcp.call('get_authoring_reference', {
        topics: Array(7).fill('paragraph'),
      });
      expect(oversized.body.status).toBe(400);
      const result = await mcp.call('get_authoring_reference', { lang: 'en' });
      expect(result.isError).toBe(true);
      expect(result.body.status).toBe(400);

      const both = await mcp.call('get_authoring_reference', {
        topic: 'paragraph',
        topics: ['list'],
      });
      expect(both.isError).toBe(true);
      expect(both.body.status).toBe(400);
    });
  });

  describe('返回值精简可选参数', () => {
    it('list_documents 支持 query / includeArchived / limit', async () => {
      await t.documents.create({
        title: 'Alpha 标准',
        meta,
        stage: 'working_draft',
        content: canonical(sampleDocument()),
      });
      await t.documents.create({
        title: 'Beta 规范',
        meta,
        stage: 'working_draft',
        content: canonical(sampleDocument()),
      });
      const res = await mcp.call('list_documents', {
        query: 'alpha',
        includeArchived: false,
        limit: 1,
      });
      expect(res.isError).toBe(false);
      expect(res.body.documents.length).toBeGreaterThanOrEqual(1);
      expect(
        res.body.documents.every((d: { title: string }) =>
          d.title.toLowerCase().includes('alpha'),
        ),
      ).toBe(true);
      expect(res.body.documents.length).toBeLessThanOrEqual(1);
    });

    it('get_outline 支持 maxDepth / include；get_node 支持 view=summary；validate_document 支持 summaryOnly/maxIssues', async () => {
      const id = await createSampleDoc();
      const outline = await mcp.call('get_outline', {
        documentId: id,
        maxDepth: 1,
        include: ['body'],
      });
      expect(outline.isError).toBe(false);
      expect(Object.keys(outline.body.outline)).toEqual(['body']);
      const scope = outline.body.outline.body[0];
      expect(scope.nodeId).toBeTruthy();
      expect(scope.children).toBeUndefined();
      expect(typeof scope.childCount).toBe('number');

      const summaryNode = await mcp.call('get_node', {
        documentId: id,
        nodeId: scope.nodeId,
        view: 'summary',
      });
      expect(summaryNode.isError).toBe(false);
      expect(summaryNode.body.node.ir).toBeUndefined();
      expect(summaryNode.body.node.nodeId).toBe(scope.nodeId);
      expect(typeof summaryNode.body.node.textExcerpt).toBe('string');

      const valSummary = await mcp.call('validate_document', {
        documentId: id,
        summaryOnly: true,
      });
      expect(valSummary.isError).toBe(false);
      expect(valSummary.body.problems).toBeUndefined();
      expect(valSummary.body.problemSummary).toBeDefined();
      expect(valSummary.body.exports).toBeDefined();
      expect(valSummary.body.quality.issues).toBeUndefined();
    });

    it('validate_document 的 summaryOnly 与 maxIssues 会限制 exports.<format>.problems', async () => {
      const id = await createSampleDoc();
      const outline = await mcp.call('get_outline', { documentId: id });
      const scopeId = outline.body.outline.body[0].nodeId as string;

      const seeded = await mcp.call('apply_operations', {
        documentId: id,
        baseRevision: outline.body.revision,
        operations: [
          {
            op: 'insert',
            parent: scopeId,
            position: 'end',
            content: [
              {
                kind: 'paragraph',
                content: [{ text: '删除线一', marks: [{ type: 'strike' }] }],
              },
              {
                kind: 'paragraph',
                content: [{ text: '删除线二', marks: [{ type: 'strike' }] }],
              },
              {
                kind: 'paragraph',
                content: [{ text: '删除线三', marks: [{ type: 'strike' }] }],
              },
            ],
          },
        ],
      });
      expect(seeded.isError).toBe(false);

      const full = await mcp.call('validate_document', { documentId: id });
      expect(full.isError).toBe(false);
      expect(full.body.exports.docx.ok).toBe(false);
      const fullCount = full.body.exports.docx.problems.length as number;
      expect(fullCount).toBeGreaterThanOrEqual(3);
      expect(full.body.truncated).toBeUndefined();

      const summary = await mcp.call('validate_document', {
        documentId: id,
        summaryOnly: true,
      });
      expect(summary.isError).toBe(false);
      expect(summary.body.exports.docx.ok).toBe(false);
      expect(summary.body.exports.docx.problemCount).toBe(fullCount);
      expect(summary.body.exports.docx.problems).toBeUndefined();

      const limited = await mcp.call('validate_document', {
        documentId: id,
        maxIssues: 1,
      });
      expect(limited.isError).toBe(false);
      expect(limited.body.exports.docx.ok).toBe(false);
      expect(limited.body.exports.docx.problems).toHaveLength(1);
      expect(limited.body.exports.docx.problemCount).toBe(fullCount);
      expect(limited.body.exports.docx.truncated).toBe(true);
      expect(limited.body.truncated.exportProblems).toBe(true);
    });
  });

  // ---------------------------------------------------------------------------
  describe('错误处理与日志', () => {
    it('意外异常：通用的「服务端内部错误」，不泄露堆栈与内部信息；日志只记工具名与错误类型', async () => {
      const id = await createSampleDoc();
      const error = jest.spyOn(Logger.prototype, 'error').mockImplementation();
      jest
        .spyOn(t.ops, 'outline')
        .mockRejectedValueOnce(
          new Error('SQLITE_CORRUPT at /srv/ses/data/ses.db 机密-细节'),
        );

      const result = await mcp.call('get_outline', { documentId: id });
      expect(result.isError).toBe(true);
      expect(result.body).toEqual({ status: 500, message: '服务端内部错误' });

      expect(error).toHaveBeenCalledTimes(1);
      const logged = error.mock.calls[0].map(String).join(' ');
      expect(logged).toContain('get_outline');
      expect(logged).toContain('Error');
      expect(logged).not.toMatch(/SQLITE|srv|机密/);
    });

    it('服务层的 5xx HttpException 同样只返回通用消息', async () => {
      const id = await createSampleDoc();
      jest.spyOn(Logger.prototype, 'error').mockImplementation();
      jest
        .spyOn(t.ops, 'outline')
        .mockRejectedValueOnce(new InternalServerErrorException('内部细节'));
      const result = await mcp.call('get_outline', { documentId: id });
      expect(result.body).toEqual({ status: 500, message: '服务端内部错误' });
    });

    it('日志不含文档标题、正文、操作内容', async () => {
      const spies = (['log', 'warn', 'error', 'debug', 'verbose'] as const).map(
        (level) => jest.spyOn(Logger.prototype, level).mockImplementation(),
      );

      const created = await mcp.call('create_document', {
        titleCn: `${SECRET}标题`,
        standardType: 'national',
        applicant: `${SECRET}单位`,
      });
      const id = created.body.documentId as number;
      const outline = await mcp.call('get_outline', { documentId: id });
      const target = outline.body.outline.body[0].nodeId as string;
      await mcp.call('apply_operations', {
        documentId: id,
        baseRevision: outline.body.revision,
        operations: [
          {
            op: 'insert',
            parent: target,
            position: 'end',
            content: [`${SECRET}段落`],
          },
        ],
        note: `${SECRET}说明`,
      });
      // 失败路径：非法操作、过期 revision、未知工具
      await mcp.call('apply_operations', {
        documentId: id,
        baseRevision: 0,
        operations: [{ op: 'delete', nodeId: `${SECRET}不存在` }],
      });
      await mcp.call('apply_operations', {
        documentId: id,
        baseRevision: outline.body.revision + 1,
        operations: [{ op: 'delete', nodeId: `${SECRET}不存在` }],
      });
      await mcp.call(`${SECRET}_tool`, {});

      const logged = spies
        .flatMap((spy) => spy.mock.calls)
        .map((args) => args.map(String).join(' '))
        .join('\n');
      expect(logged).not.toContain(SECRET);
      expect(logged).toContain(TEST_CLIENT_INFO.name); // clientInfo 允许出现
    });
  });

  // ---------------------------------------------------------------------------
  describe('模板工具集成流程', () => {
    it('支持 list_templates / get_template / create_template / update_template / apply_template_operations / create_document(templateId)', async () => {
      const listed = await mcp.call('list_templates', {});
      expect(listed.isError).toBe(false);
      expect(listed.body.templates.filter((item: any) => item.readonly)).toHaveLength(6);

      const builtinTpl = await mcp.call('get_template', {
        templateId: 'builtin:group',
      });
      expect(builtinTpl.isError).toBe(false);
      expect(builtinTpl.body.template.baseType).toBe('group');
      expect(builtinTpl.body.outline.body.length).toBeGreaterThanOrEqual(3);

      const png =
        'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
      const createdTpl = await mcp.call('create_template', {
        name: '学会团体标准通用模板',
        baseType: 'group',
        description: 'Agent 创建的团体模板',
        defaultMeta: { stdPrefix: 'T/AGENT', issuer: 'AI 标准协会' },
        coverLayout: {
          logo: { dataUrl: png, position: 'replace_mark', widthMm: 32, heightMm: 16 },
          backCover: { enabled: true, copyrightNotice: '© AI 标准协会' },
        },
      });
      expect(createdTpl.isError).toBe(false);
      expect(createdTpl.body.revision).toBe(0);
      expect(createdTpl.body.editorUrl).toBe(
        `http://localhost:5173/templates/${createdTpl.body.templateId}`,
      );

      const updatedTpl = await mcp.call('update_template', {
        templateId: createdTpl.body.templateId,
        baseRevision: 0,
        description: '更新后的模板说明',
      });
      expect(updatedTpl.isError).toBe(false);
      expect(updatedTpl.body.revision).toBe(1);

      const applied = await mcp.call('apply_template_operations', {
        templateId: createdTpl.body.templateId,
        baseRevision: 1,
        operations: [
          {
            op: 'insert',
            parent: 'foreword',
            position: 'end',
            content: [{ kind: 'paragraph', content: '本文件《{{titleCn}}》由{{proposer}}提出。' }],
          },
        ],
      });
      expect(applied.isError).toBe(false);
      expect(applied.body.revision).toBe(2);

      // Instantiate new document from custom template with titleCn filled and proposer left empty
      const newDoc = await mcp.call('create_document', {
        templateId: createdTpl.body.templateId,
        titleCn: '智能体协作规范',
        stdNo: '008—2026',
      });
      expect(newDoc.isError).toBe(false);
      expect(newDoc.body.revision).toBe(0);

      // Immediately readable at revision 0 without nodeId drift
      const outline = await mcp.call('get_outline', {
        documentId: newDoc.body.documentId,
      });
      expect(outline.isError).toBe(false);
      expect(outline.body.revision).toBe(0);

      const fw = await mcp.call('get_node', {
        documentId: newDoc.body.documentId,
        container: 'foreword',
      });
      expect(JSON.stringify(fw.body)).toContain('本文件《智能体协作规范》由{{proposer}}提出。');

      const storedDoc = await t.documents.findOne(newDoc.body.documentId);
      expect(storedDoc.meta.standardType).toBe('group');
      expect(storedDoc.meta.standardNo).toBe('T/AGENT 008—2026');
      expect(storedDoc.meta.coverLayout?.logo?.position).toBe('replace_mark');
    });

    it('支持 list_templates → get_document_metadata → apply_template → export_document 闭环（默认开放、含冲突/归档/404 与 SSE ai 事件）', async () => {
      const png =
        'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
      const customTpl = await mcp.call('create_template', {
        name: 'MCP 团体模板',
        baseType: 'group',
        defaultMeta: {
          stdPrefix: 'T/MCP',
          issuer: 'MCP 测试协会',
          icsCode: '35.240.99',
        },
        coverLayout: {
          logo: { dataUrl: png, position: 'replace_mark', widthMm: 30, heightMm: 15 },
          notice: { text: 'MCP 专属声明', position: 'above_dates' },
          backCover: { enabled: true, copyrightNotice: '© 2026 MCP 协会' },
        },
      });
      expect(customTpl.isError).toBe(false);

      const createdDoc = await mcp.call('create_document', {
        titleCn: 'MCP 已有标准文档',
        standardType: 'national',
      });
      expect(createdDoc.isError).toBe(false);
      const docId = createdDoc.body.documentId as number;

      const events: Array<{ documentId: number; revision: number; source: string; client?: string }> = [];
      const sub = t.events.events(docId).subscribe((ev) => {
        events.push(ev);
      });

      try {
        const listed = await mcp.call('list_templates', {});
        const matched = (listed.body.templates as Array<{ id: number | string; uid: string }>)
          .find((item) => item.id === customTpl.body.templateId)!;
        expect(matched).toBeDefined();

        const beforeMeta = await mcp.call('get_document_metadata', { documentId: docId });
        expect(beforeMeta.isError).toBe(false);
        expect(beforeMeta.body.revision).toBe(0);

        // Apply custom template by UUID (default open, does NOT require SES_MCP_ALLOW_METADATA_WRITE)
        const applied = await mcp.call('apply_template', {
          documentId: docId,
          baseRevision: beforeMeta.body.revision,
          templateId: matched.uid,
          metaMode: 'fill_empty',
        });
        expect(applied.isError).toBe(false);
        expect(applied.body).toMatchObject({
          documentId: docId,
          revision: 1,
          title: 'MCP 已有标准文档',
          appliedTemplate: {
            id: matched.id,
            uid: matched.uid,
            name: 'MCP 团体模板',
            baseType: 'group',
            readonly: false,
          },
        });
        expect(applied.body.meta.standardNo).toBe('T/MCP XXXXX—XXXX');
        expect(applied.body.meta.issuer).toBe('MCP 测试协会');
        expect(applied.body.meta.coverLayout.notice.text).toBe('MCP 专属声明');
        expect(events.some((ev) => ev.revision === 1 && ev.source === 'ai')).toBe(true);

        // Export DOCX & verify custom layout is applied
        const docxExport = await mcp.call('export_document', {
          documentId: docId,
          format: 'docx',
        });
        expect(docxExport.isError).toBe(false);
        const docxRes = await t.http
          .get(`/api/documents/${docId}/export/docx`)
          .buffer(true)
          .parse((res, cb) => {
            const chunks: Buffer[] = [];
            res.on('data', (c: Buffer) => chunks.push(c));
            res.on('end', () => cb(null, Buffer.concat(chunks)));
          })
          .expect(200);
        const entriesWithLayout = readZipEntries(docxRes.body as Buffer);
        const xmlWithLayout = entriesWithLayout.get('word/document.xml')!.toString('utf8');
        expect(xmlWithLayout).toContain('MCP 专属声明');
        expect(xmlWithLayout).toContain('© 2026 MCP 协会');

        // Stale baseRevision -> 409
        const conflict = await mcp.call('apply_template', {
          documentId: docId,
          baseRevision: 0,
          templateId: matched.id,
        });
        expect(conflict.isError).toBe(true);
        expect(conflict.body.status).toBe(409);
        expect(conflict.body.revision).toBe(1);

        // Missing template -> 404
        const missingTpl = await mcp.call('apply_template', {
          documentId: docId,
          baseRevision: 1,
          templateId: 'does-not-exist',
        });
        expect(missingTpl.isError).toBe(true);
        expect(missingTpl.body.status).toBe(404);

        // Revert to builtin:group -> clears coverLayout with NO residue
        const reverted = await mcp.call('apply_template', {
          documentId: docId,
          baseRevision: 1,
          templateId: 'builtin:group',
        });
        expect(reverted.isError).toBe(false);
        expect(reverted.body.revision).toBe(2);
        expect(reverted.body.meta.coverLayout).toBeUndefined();

        const htmlExport = await mcp.call('export_document', {
          documentId: docId,
          format: 'html',
        });
        expect(htmlExport.isError).toBe(false);

        const docxAfterRes = await t.http
          .get(`/api/documents/${docId}/export/docx`)
          .buffer(true)
          .parse((res, cb) => {
            const chunks: Buffer[] = [];
            res.on('data', (c: Buffer) => chunks.push(c));
            res.on('end', () => cb(null, Buffer.concat(chunks)));
          })
          .expect(200);
        const entriesAfter = readZipEntries(docxAfterRes.body as Buffer);
        const xmlAfter = entriesAfter.get('word/document.xml')!.toString('utf8');
        expect(xmlAfter).not.toContain('MCP 专属声明');
        expect(xmlAfter).not.toContain('© 2026 MCP 协会');

        // Archived document -> 409 document-archived
        await t.documents.setArchived(docId, true);
        const archivedErr = await mcp.call('apply_template', {
          documentId: docId,
          baseRevision: 3,
          templateId: matched.id,
        });
        expect(archivedErr.isError).toBe(true);
        expect(archivedErr.body.status).toBe(409);
        expect(archivedErr.body.code).toBe('document-archived');
      } finally {
        sub.unsubscribe();
      }
    });
  });

  // ---------------------------------------------------------------------------
  describe('patch_table 局部表格操作（issue #115）', () => {
    it('get_node 返回 tableLayout，apply_operations 支持 patch_table 同批新增脚注/修改格子并保留 colwidth', async () => {
      const withStyledTable = canonical(
        doc(
          chapter('ch-scope', '范围', para('p-scope', '范围正文。')),
          {
            type: 'chapter',
            attrs: { nodeId: 'ch-req', secType: 'general' },
            content: [
              { type: 'chapterTitle', content: [{ type: 'text', text: '要求' }] },
              {
                type: 'stdTable',
                attrs: { nodeId: 'tbl-mcp', orientation: 'portrait', headerRowCount: 1 },
                content: [
                  { type: 'tableCaption', content: [{ type: 'text', text: '限值表' }] },
                  {
                    type: 'table',
                    content: [
                      {
                        type: 'tableRow',
                        attrs: { nodeId: 'tr-0' },
                        content: [
                          {
                            type: 'tableHeader',
                            attrs: { nodeId: 'th-0', colspan: 1, rowspan: 1, colwidth: [210] },
                            content: [para('th-0p', '参数')],
                          },
                          {
                            type: 'tableHeader',
                            attrs: { nodeId: 'th-1', colspan: 1, rowspan: 1, colwidth: [390] },
                            content: [para('th-1p', '数值')],
                          },
                        ],
                      },
                      {
                        type: 'tableRow',
                        attrs: { nodeId: 'tr-1' },
                        content: [
                          {
                            type: 'tableCell',
                            attrs: { nodeId: 'td-0', colspan: 1, rowspan: 1, colwidth: [210] },
                            content: [para('td-0p', '功耗')],
                          },
                          {
                            type: 'tableCell',
                            attrs: { nodeId: 'td-1', colspan: 1, rowspan: 1, colwidth: [390] },
                            content: [para('td-1p', '5.0')],
                          },
                        ],
                      },
                    ],
                  },
                ],
              },
            ],
          },
        ),
      );
      const created = await t.documents.create({
        title: 'MCP 局部改表测试',
        meta: { titleCn: 'MCP 局部改表测试', standardType: 'national' },
        stage: 'working_draft',
        content: withStyledTable,
      });

      const nodeRead = await mcp.call('get_node', {
        documentId: created.id,
        nodeId: 'tbl-mcp',
      });
      expect(nodeRead.isError).toBe(false);
      expect(nodeRead.body.node).toMatchObject({
        nodeId: 'tbl-mcp',
        replaceable: false,
        tableLayout: {
          rowCount: 2,
          colCount: 2,
          headerRowCount: 1,
        },
      });

      const bad = await mcp.call('apply_operations', {
        documentId: created.id,
        baseRevision: 0,
        operations: [
          {
            op: 'patch_table',
            nodeId: 'tbl-mcp',
            patches: [{ action: 'delete_note', index: 0 }],
          },
        ],
      });
      expect(bad.isError).toBe(true);
      expect(bad.body.status).toBe(422);

      const applied = await mcp.call('apply_operations', {
        documentId: created.id,
        baseRevision: 0,
        operations: [
          {
            op: 'patch_table',
            nodeId: 'tbl-mcp',
            patches: [
              { action: 'add_footnote', id: 'fn-mcp', content: '仅适用于额定工况。' },
              {
                action: 'set_cell',
                row: 1,
                col: 1,
                content: [
                  { text: '4.5', marks: [{ type: 'tableFootnoteRef', targetId: 'fn-mcp' }] },
                ],
              },
              { action: 'add_note', content: '补充表注。' },
            ],
          },
        ],
      });
      expect(applied.isError).toBe(false);
      expect(applied.body.revision).toBe(1);
      expect(applied.body.operations[0]).toMatchObject({
        op: 'patch_table',
        patched: ['tbl-mcp'],
        addedFootnoteIds: ['fn-mcp'],
      });

      const afterRead = await mcp.call('get_node', {
        documentId: created.id,
        nodeId: 'tbl-mcp',
      });
      expect(afterRead.body.node.tableLayout).toMatchObject({
        notes: [{ index: 0, text: '补充表注。' }],
        footnotes: [{ footnoteId: 'fn-mcp', label: 'a', refCount: 1, text: '仅适用于额定工况。' }],
      });
      expect(afterRead.body.node.ir.rows[1].cells[1].columnWidths).toEqual([390]);
    });

    it('apply_operations 完整覆盖行增删、表注/表脚注改删、表题/单位修改清除及版本回滚', async () => {
      const styled = canonical(
        doc(
          chapter('ch-scope', '范围', para('p-scope', '范围正文。')),
          {
            type: 'chapter',
            attrs: { nodeId: 'ch-req', secType: 'general' },
            content: [
              { type: 'chapterTitle', content: [{ type: 'text', text: '要求' }] },
              {
                type: 'stdTable',
                attrs: {
                  nodeId: 'tbl-full',
                  orientation: 'portrait',
                  headerRowCount: 1,
                  unit: 'mm',
                  columns: [
                    { width: 35, widthUnit: '%' },
                    { width: 65, widthUnit: '%' },
                  ],
                },
                content: [
                  { type: 'tableCaption', content: [{ type: 'text', text: '旧参数表' }] },
                  {
                    type: 'table',
                    content: [
                      {
                        type: 'tableRow',
                        attrs: { nodeId: 'tr-h' },
                        content: [
                          {
                            type: 'tableHeader',
                            attrs: { nodeId: 'th-0', colspan: 1, rowspan: 1, colwidth: [210] },
                            content: [para('th-0p', '参数')],
                          },
                          {
                            type: 'tableHeader',
                            attrs: { nodeId: 'th-1', colspan: 1, rowspan: 1, colwidth: [390] },
                            content: [para('th-1p', '数值')],
                          },
                        ],
                      },
                      {
                        type: 'tableRow',
                        attrs: { nodeId: 'tr-1' },
                        content: [
                          {
                            type: 'tableCell',
                            attrs: { nodeId: 'td-10', colspan: 1, rowspan: 1, colwidth: [210] },
                            content: [para('td-10p', '温度')],
                          },
                          {
                            type: 'tableCell',
                            attrs: { nodeId: 'td-11', colspan: 1, rowspan: 1, colwidth: [390] },
                            content: [
                              {
                                type: 'stdParagraph',
                                attrs: { nodeId: 'td-11p' },
                                content: [
                                  { type: 'text', text: '25' },
                                  {
                                    type: 'tableFootnoteRef',
                                    attrs: { nodeId: 'ref-del', targetId: 'fn-del' },
                                  },
                                ],
                              },
                            ],
                          },
                        ],
                      },
                      {
                        type: 'tableRow',
                        attrs: { nodeId: 'tr-2' },
                        content: [
                          {
                            type: 'tableCell',
                            attrs: { nodeId: 'td-20', colspan: 1, rowspan: 1, colwidth: [210] },
                            content: [para('td-20p', '湿度')],
                          },
                          {
                            type: 'tableCell',
                            attrs: { nodeId: 'td-21', colspan: 1, rowspan: 1, colwidth: [390] },
                            content: [para('td-21p', '60')],
                          },
                        ],
                      },
                    ],
                  },
                  {
                    type: 'tableNoteRow',
                    content: [
                      {
                        type: 'note',
                        attrs: { nodeId: 'n-0' },
                        content: [{ type: 'text', text: '原表注 1' }],
                      },
                      {
                        type: 'note',
                        attrs: { nodeId: 'n-1' },
                        content: [{ type: 'text', text: '原表注 2' }],
                      },
                    ],
                  },
                  {
                    type: 'tableFootnoteRow',
                    content: [
                      {
                        type: 'tableFootnoteEntry',
                        attrs: { nodeId: 'fn-keep' },
                        content: [{ type: 'text', text: '原保留脚注' }],
                      },
                      {
                        type: 'tableFootnoteEntry',
                        attrs: { nodeId: 'fn-del' },
                        content: [{ type: 'text', text: '原待删脚注' }],
                      },
                    ],
                  },
                ],
              },
            ],
          },
        ),
      );
      const created = await t.documents.create({
        title: 'MCP 全量改表测试',
        meta: { titleCn: 'MCP 全量改表测试', standardType: 'national' },
        stage: 'working_draft',
        content: styled,
      });
      const beforeContent = (await t.documents.findOne(created.id)).content;

      const initialRead = await mcp.call('get_node', {
        documentId: created.id,
        nodeId: 'tbl-full',
      });
      expect(initialRead.isError).toBe(false);
      expect(initialRead.body.node.tableLayout).toMatchObject({
        rowCount: 3,
        colCount: 2,
        notes: [
          { index: 0, id: 'n-0', text: '原表注 1' },
          { index: 1, id: 'n-1', text: '原表注 2' },
        ],
        footnotes: [
          { footnoteId: 'fn-keep', refCount: 0, text: '原保留脚注' },
          { footnoteId: 'fn-del', refCount: 1, text: '原待删脚注' },
        ],
      });

      // 被引用的脚注不传 removeRefs 时应阻断且不递增 revision
      const blockedDelete = await mcp.call('apply_operations', {
        documentId: created.id,
        baseRevision: 0,
        operations: [
          {
            op: 'patch_table',
            nodeId: 'tbl-full',
            patches: [{ action: 'delete_footnote', footnoteId: 'fn-del' }],
          },
        ],
      });
      expect(blockedDelete.isError).toBe(true);
      expect(blockedDelete.body.status).toBe(422);
      expect(blockedDelete.body.issues?.[0]?.code).toBe('footnote-in-use');
      expect((await t.documents.findOne(created.id)).revision).toBe(0);

      // 一次批操作覆盖行增删、表注改删、表脚注改删（带 removeRefs）、表题/英文表题与单位设置
      const applied1 = await mcp.call('apply_operations', {
        documentId: created.id,
        baseRevision: 0,
        operations: [
          {
            op: 'patch_table',
            nodeId: 'tbl-full',
            patches: [
              { action: 'insert_row', at: 1, cells: ['插入项', '88'] },
              { action: 'delete_row', row: 3 },
              { action: 'update_note', index: 0, content: '修订后表注 1' },
              { action: 'delete_note', index: 1 },
              { action: 'update_footnote', footnoteId: 'fn-keep', content: '修订后保留脚注' },
              { action: 'delete_footnote', footnoteId: 'fn-del', removeRefs: true },
              { action: 'set_caption', caption: '新参数表', captionEn: 'New Parameters' },
              { action: 'set_unit', unit: 'kPa' },
            ],
          },
        ],
      });
      expect(applied1.isError).toBe(false);
      expect(applied1.body.revision).toBe(1);
      expect(typeof applied1.body.versionId).toBe('number');
      expect(applied1.body.operations[0]).toMatchObject({
        op: 'patch_table',
        patched: ['tbl-full'],
      });

      const afterFirstRead = await mcp.call('get_node', {
        documentId: created.id,
        nodeId: 'tbl-full',
      });
      expect(afterFirstRead.isError).toBe(false);
      expect(afterFirstRead.body.node.tableLayout).toMatchObject({
        rowCount: 3,
        notes: [{ index: 0, id: 'n-0', text: '修订后表注 1' }],
        footnotes: [{ footnoteId: 'fn-keep', refCount: 0, text: '修订后保留脚注' }],
      });
      expect(afterFirstRead.body.node.tableLayout.notes).toHaveLength(1);
      expect(afterFirstRead.body.node.tableLayout.footnotes).toHaveLength(1);
      expect(JSON.stringify(afterFirstRead.body.node.ir.caption)).toContain('新参数表');
      expect(JSON.stringify(afterFirstRead.body.node.ir.captionEn)).toContain('New Parameters');
      expect(afterFirstRead.body.node.ir.unit).toBe('kPa');
      expect(afterFirstRead.body.node.ir.columns).toEqual([
        { width: { value: 35, unit: '%' } },
        { width: { value: 65, unit: '%' } },
      ]);
      expect(
        afterFirstRead.body.node.ir.rows[1].cells.map((c: any) => c.columnWidths),
      ).toEqual([[210], [390]]);
      expect(JSON.stringify(afterFirstRead.body.node.ir.rows[1])).toContain('插入项');
      expect(JSON.stringify(afterFirstRead.body.node.ir.rows[1])).toContain('88');
      expect(JSON.stringify(afterFirstRead.body.node.ir.rows[2])).not.toContain('fn-del');

      // 验证 MCP 写入产生的 AI 版本历史与 baseContent 快照
      const versions = await t.versions.findByDocument(created.id);
      expect(versions[0]).toMatchObject({
        id: applied1.body.versionId,
        source: 'ai',
        client: TEST_CLIENT_INFO.name,
        note: 'AI 修改：局部更新表格 1 处',
      });
      const versionDetail = await t.versions.findOne(applied1.body.versionId);
      expect(versionDetail?.baseContent).toEqual(beforeContent);

      // 再次通过 MCP 清除英文表题与单位
      const cleared = await mcp.call('apply_operations', {
        documentId: created.id,
        baseRevision: 1,
        operations: [
          {
            op: 'patch_table',
            nodeId: 'tbl-full',
            patches: [
              { action: 'set_caption', captionEn: null },
              { action: 'set_unit', unit: null },
            ],
          },
        ],
      });
      expect(cleared.isError).toBe(false);
      expect(cleared.body.revision).toBe(2);

      const afterClearRead = await mcp.call('get_node', {
        documentId: created.id,
        nodeId: 'tbl-full',
      });
      expect(afterClearRead.body.node.ir.captionEn).toBeUndefined();
      expect(afterClearRead.body.node.ir.unit).toBeUndefined();
      expect(JSON.stringify(afterClearRead.body.node.ir.caption)).toContain('新参数表');

      // 按 version.baseContent 回滚后，通过 MCP get_node 验证整表完全恢复原状
      await t.http
        .put(`/api/documents/${created.id}`)
        .send({
          baseRevision: 2,
          content: versionDetail!.baseContent,
        })
        .expect(200);

      const afterRollbackRead = await mcp.call('get_node', {
        documentId: created.id,
        nodeId: 'tbl-full',
      });
      expect(afterRollbackRead.isError).toBe(false);
      expect(afterRollbackRead.body.revision).toBe(3);
      expect(afterRollbackRead.body.node.tableLayout).toMatchObject({
        rowCount: 3,
        notes: [
          { index: 0, id: 'n-0', text: '原表注 1' },
          { index: 1, id: 'n-1', text: '原表注 2' },
        ],
        footnotes: [
          { footnoteId: 'fn-keep', refCount: 0, text: '原保留脚注' },
          { footnoteId: 'fn-del', refCount: 1, text: '原待删脚注' },
        ],
      });
      expect(afterRollbackRead.body.node.ir.unit).toBe('mm');
      expect(JSON.stringify(afterRollbackRead.body.node.ir.caption)).toContain('旧参数表');
      expect((await t.documents.findOne(created.id)).content).toEqual(beforeContent);
    });

    it('apply_template_operations 支持 patch_table 局部改表、占位变量实例化及模板单步回退', async () => {
      const createdTpl = await mcp.call('create_template', {
        name: '带表模板测试',
        baseType: 'group',
        defaultMeta: { stdPrefix: 'T/PATCH' },
      });
      expect(createdTpl.isError).toBe(false);
      const templateId = createdTpl.body.templateId;
      expect(createdTpl.body.revision).toBe(0);

      const inserted = await mcp.call('apply_template_operations', {
        templateId,
        baseRevision: 0,
        operations: [
          {
            op: 'insert',
            parent: 'body',
            position: 'end',
            content: [
              {
                kind: 'chapter',
                id: 'tpl-ch-req',
                title: '技术要求',
                children: [
                  {
                    kind: 'table',
                    id: 'tpl-tbl',
                    caption: '{{titleCn}}指标表',
                    rows: [
                      ['项目', '限值'],
                      [
                        '指标A',
                        {
                          content: [
                            {
                              text: '10',
                              marks: [{ type: 'tableFootnoteRef', targetId: 'tpl-fn-1' }],
                            },
                          ],
                        },
                      ],
                    ],
                    notes: ['模板初注'],
                    footnotes: [{ id: 'tpl-fn-1', content: '模板初脚注' }],
                  },
                ],
              },
            ],
          },
        ],
      });
      expect(inserted.isError).toBe(false);
      expect(inserted.body.revision).toBe(1);

      const badPatch = await mcp.call('apply_template_operations', {
        templateId,
        baseRevision: 1,
        operations: [
          {
            op: 'patch_table',
            nodeId: 'tpl-tbl',
            patches: [{ action: 'delete_row', row: 9 }],
          },
        ],
      });
      expect(badPatch.isError).toBe(true);
      expect(badPatch.body.status).toBe(422);

      const patchedTpl = await mcp.call('apply_template_operations', {
        templateId,
        baseRevision: 1,
        operations: [
          {
            op: 'patch_table',
            nodeId: 'tpl-tbl',
            patches: [
              {
                action: 'set_cell',
                row: 1,
                col: 1,
                content: [
                  {
                    text: '{{titleCn}}—20',
                    marks: [{ type: 'tableFootnoteRef', targetId: 'tpl-fn-1' }],
                  },
                ],
              },
              { action: 'insert_row', at: 'end', cells: ['指标B', '30'] },
              { action: 'update_note', index: 0, content: '适用于{{proposer}}' },
              { action: 'add_note', content: '新增模板表注' },
              {
                action: 'update_footnote',
                footnoteId: 'tpl-fn-1',
                content: '修订后模板脚注',
              },
              { action: 'set_caption', caption: '{{titleCn}}限值表' },
              { action: 'set_unit', unit: 'MPa' },
            ],
          },
        ],
      });
      expect(patchedTpl.isError).toBe(false);
      expect(patchedTpl.body.revision).toBe(2);
      expect(patchedTpl.body.operations[0]).toMatchObject({
        op: 'patch_table',
        patched: ['tpl-tbl'],
      });

      const docFromPatched = await mcp.call('create_document', {
        templateId,
        titleCn: '高速通信规程',
        proposer: '标准委',
        stdNo: '009—2026',
      });
      expect(docFromPatched.isError).toBe(false);

      const tblRead = await mcp.call('get_node', {
        documentId: docFromPatched.body.documentId,
        nodeId: 'tpl-tbl',
      });
      expect(tblRead.isError).toBe(false);
      expect(tblRead.body.node.tableLayout).toMatchObject({
        rowCount: 3,
        notes: [
          { index: 0, text: '适用于标准委' },
          { index: 1, text: '新增模板表注' },
        ],
        footnotes: [
          { footnoteId: 'tpl-fn-1', label: 'a', refCount: 1, text: '修订后模板脚注' },
        ],
      });
      expect(tblRead.body.node.ir.unit).toBe('MPa');
      expect(JSON.stringify(tblRead.body.node.ir.caption)).toContain('高速通信规程限值表');
      expect(JSON.stringify(tblRead.body.node.ir.rows[1].cells[1])).toContain('高速通信规程—20');

      // 模板单步回退到 apply_template_operations(patch_table) 之前的状态，再实例化验证恢复结果
      const reverted = await t.http
        .post(`/api/templates/${templateId}/revert`)
        .send({ baseRevision: 2 })
        .expect(200);
      expect(reverted.body.revision).toBe(3);
      expect(reverted.body.hasPreviousContent).toBe(false);

      const docAfterRevert = await mcp.call('create_document', {
        templateId,
        titleCn: '回退验证',
        stdNo: '010—2026',
      });
      expect(docAfterRevert.isError).toBe(false);

      const revertedTblRead = await mcp.call('get_node', {
        documentId: docAfterRevert.body.documentId,
        nodeId: 'tpl-tbl',
      });
      expect(revertedTblRead.isError).toBe(false);
      expect(revertedTblRead.body.node.tableLayout).toMatchObject({
        rowCount: 2,
        notes: [{ index: 0, text: '模板初注' }],
        footnotes: [{ footnoteId: 'tpl-fn-1', refCount: 1, text: '模板初脚注' }],
      });
      expect(revertedTblRead.body.node.tableLayout.notes).toHaveLength(1);
      expect(revertedTblRead.body.node.ir.unit).toBeUndefined();
      expect(JSON.stringify(revertedTblRead.body.node.ir.caption)).toContain('回退验证指标表');
    });
  });
});
