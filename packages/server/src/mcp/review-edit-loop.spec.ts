/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-call */
import { Logger } from '@nestjs/common';
import {
  connectMcp,
  type McpTestClient,
} from '../test-support/mcp-test-client';
import { createTestApp, type TestApp } from '../test-support/test-app';

describe('审查→授权修改→校验→复核闭环（隔离测试库 + 合成样稿）', () => {
  let t: TestApp;
  let mcp: McpTestClient;

  beforeAll(async () => {
    jest.spyOn(Logger.prototype, 'log').mockImplementation();
    jest.spyOn(Logger.prototype, 'warn').mockImplementation();
    t = await createTestApp();
    mcp = await connectMcp(t);
  });

  afterAll(async () => {
    await mcp.close();
    await t.app.close();
    jest.restoreAllMocks();
  });

  it('只审查不写入；授权仅改起草规范性问题后技术指标原样保留；并发 409 重读恢复；按需读取写作参考', async () => {
    // 1. 新建合成样稿（含起草规范性问题：表题手写编号/注含「应」；以及技术指标：排放限值 10 mg/m³）
    const created = await mcp.call('create_document', {
      titleCn: '合成审查样稿',
      standardType: 'group',
    });
    expect(created.isError).toBe(false);
    const documentId = created.body.documentId as number;

    const outline0 = await mcp.call('get_outline', {
      documentId,
      maxDepth: 1,
      include: ['body'],
    });
    const scopeId = outline0.body.outline.body[0].nodeId as string;

    const seeded = await mcp.call('apply_operations', {
      documentId,
      baseRevision: outline0.body.revision,
      operations: [
        {
          op: 'insert',
          parent: scopeId,
          position: 'end',
          content: [
            {
              kind: 'paragraph',
              id: 'p-metric',
              content: '排放限值不应超过 10 mg/m³。',
            },
            {
              kind: 'note',
              id: 'n-drafting-bad',
              content: '注：本条应严格执行。',
            },
            {
              kind: 'paragraph',
              id: 'p-list-intro',
              content: '包含以下项目：',
            },
            {
              kind: 'list',
              id: 'l-drafting-bad',
              listType: 'dash',
              items: ['项目甲', '项目乙'],
            },
          ],
        },
      ],
      note: '初始化合成样稿',
    });
    expect(seeded.isError).toBe(false);
    const revBeforeReview = seeded.body.revision as number;

    // 2. 按需读取：打开文档无需加载全文参考；仅改注/列项时只读取对应主题
    const viewOnly = await mcp.call('open_document_view', { documentId });
    expect(viewOnly.isError).toBe(false);
    expect(viewOnly.body.documentId).toBe(documentId);
    expect(viewOnly.body.uid).toBeTruthy();
    expect(viewOnly.body.editorUrl).toContain(`/editor/${documentId}`);

    const listRefRes = await mcp.client.callTool({
      name: 'get_authoring_reference',
      arguments: { topics: ['note', 'list'] },
    });
    const listRefText = (listRefRes.content as Array<{ text: string }>)[0].text;
    expect(listRefText).toContain('### 4.2 列项');
    expect(listRefText).toContain('### 4.6 注');
    expect(listRefText).not.toContain('### 4.11 参考文献条目');

    // 3. 只审查阶段（严格只读）：正文与 revision 均保持不变
    const summaryBefore = await mcp.call('get_node', {
      documentId,
      nodeId: scopeId,
      readOnly: true,
      view: 'summary',
    });
    expect(summaryBefore.isError).toBe(false);
    expect(summaryBefore.body.revision).toBe(revBeforeReview);
    expect(summaryBefore.body.node.ir).toBeUndefined();

    const metricBefore = await mcp.call('get_node', {
      documentId,
      nodeId: 'p-metric',
      readOnly: true,
    });
    const valBefore = await mcp.call('validate_document', {
      documentId,
      summaryOnly: true,
    });
    expect(valBefore.isError).toBe(false);
    expect(valBefore.body.revision).toBe(revBeforeReview);
    expect((await t.documents.findOne(documentId)).revision).toBe(
      revBeforeReview,
    );

    // 4. 授权仅修改起草规范性问题（n-drafting-bad 去掉「注：」及「应」；l-drafting-bad 补齐标点），保留 p-metric
    const applied = await mcp.call('apply_operations', {
      documentId,
      baseRevision: revBeforeReview,
      operations: [
        {
          op: 'replace',
          nodeId: 'n-drafting-bad',
          content: [
            {
              kind: 'note',
              id: 'n-drafting-bad',
              content: '本条说明了执行要求。',
            },
          ],
        },
        {
          op: 'replace',
          nodeId: 'l-drafting-bad',
          content: [
            {
              kind: 'list',
              id: 'l-drafting-bad',
              listType: 'dash',
              items: ['项目甲；', '项目乙。'],
            },
          ],
        },
      ],
      note: '仅修正起草规范性问题（保留技术指标）',
    });
    expect(applied.isError).toBe(false);
    expect(applied.body.revision).toBe(revBeforeReview + 1);
    expect(applied.body.versionId).toBeDefined();

    // 5. 校验并回读复核：技术指标原样未改，授权项已更新
    const valAfter = await mcp.call('validate_document', {
      documentId,
      summaryOnly: true,
    });
    expect(valAfter.isError).toBe(false);
    expect(valAfter.body.exports.docx.ok).toBe(true);

    const metricAfter = await mcp.call('get_node', {
      documentId,
      nodeId: 'p-metric',
    });
    expect(metricAfter.body.node.ir).toEqual(metricBefore.body.node.ir);

    const noteAfter = await mcp.call('get_node', {
      documentId,
      nodeId: 'n-drafting-bad',
    });
    expect(JSON.stringify(noteAfter.body.node.ir)).toContain('本条说明了执行要求。');
    expect(JSON.stringify(noteAfter.body.node.ir)).not.toContain('注：');

    // 6. 模拟并发修改：旧 revision 写入返回 409，绝不覆盖用户编辑
    const stale = await mcp.call('apply_operations', {
      documentId,
      baseRevision: revBeforeReview,
      operations: [
        {
          op: 'replace',
          nodeId: 'n-drafting-bad',
          content: [
            {
              kind: 'note',
              id: 'n-drafting-bad',
              content: '过期覆盖内容。',
            },
          ],
        },
      ],
    });
    expect(stale.isError).toBe(true);
    expect(stale.body.status).toBe(409);
    expect(stale.body.revision).toBe(revBeforeReview + 1);
  });
});
