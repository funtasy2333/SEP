import { Logger } from '@nestjs/common';
import { DocumentEntity } from '../document/document.entity';
import {
  connectMcp,
  type McpTestClient,
} from '../test-support/mcp-test-client';
import { chapter, doc, para } from '../test-support/sample-documents';
import { createTestApp, type TestApp } from '../test-support/test-app';

describe('open_document_view', () => {
  let t: TestApp;
  let mcp: McpTestClient;
  const originalBase = process.env.SES_EDITOR_BASE_URL;

  beforeEach(async () => {
    delete process.env.SES_EDITOR_BASE_URL;
    jest.spyOn(Logger.prototype, 'log').mockImplementation();
    t = await createTestApp();
    mcp = await connectMcp(t);
  });

  afterEach(async () => {
    if (originalBase === undefined) delete process.env.SES_EDITOR_BASE_URL;
    else process.env.SES_EDITOR_BASE_URL = originalBase;
    await mcp.close();
    await t.app.close();
    jest.restoreAllMocks();
  });

  function create(
    content = doc(chapter('ch-1', '范围', para('p-1', '内部正文'))),
  ) {
    return t.documents.create({
      title: '测试标准',
      meta: { titleCn: '测试标准', standardType: 'national' },
      stage: 'working_draft',
      content: { ...content },
    });
  }

  it('open remains read-only with missing node IDs', async () => {
    const { id } = await create(
      doc(chapter(null, '范围', para(null, '内部正文'))),
    );
    const before = await t.documents.findOne(id);
    const events: unknown[] = [];
    const subscription = t.events.events(id).subscribe((e) => events.push(e));
    for (const args of [
      { documentId: id },
      { documentId: id, nodeId: 'gone' },
    ]) {
      const result = await mcp.client.callTool({
        name: 'open_document_view',
        arguments: args,
      });
      expect(result.isError).not.toBe(true);
      const content = result.content as Array<{ type: string; text: string }>;
      expect(result.structuredContent).toEqual(JSON.parse(content[0].text));
      expect(result.structuredContent).toEqual({
        documentId: id,
        uid: before.uid,
        title: before.title,
        revision: before.revision,
        editorUrl: `http://localhost:5173/editor/${id}`,
        embedUrl: `http://localhost:5173/editor/${id}?embed=mcp-app`,
      });
      expect(JSON.stringify(result)).not.toMatch(/viewToken|内部正文/);
      if (args.nodeId) expect(content[1]?.text).toContain('顶部');
      expect(content).toHaveLength(args.nodeId ? 3 : 2);
      expect(content.at(-1)?.text).toBe(
        `[在 SES 工作台打开](<http://localhost:5173/editor/${id}>)`,
      );
    }
    subscription.unsubscribe();
    const after = await t.documents.findOne(id);
    expect(after.revision).toBe(before.revision);
    expect(after).toEqual(before);
    expect(events).toEqual([]);
    expect(await t.versions.findByDocument(id)).toEqual([]);
  });

  it('encodes a nested node in a local embed URL on an archived document', async () => {
    process.env.SES_EDITOR_BASE_URL = ' http://127.0.0.1:5173/ ';
    const nodeId = 'a&b=#?';
    const { id } = await create(
      doc(chapter('ch', '范围', para(nodeId, '正文'))),
    );
    await t.http.post(`/api/documents/${id}/archive`).expect(200);
    const before = await t.documents.findOne(id);
    const result = await mcp.call('open_document_view', {
      documentId: id,
      nodeId,
    });
    expect(result.structured).toMatchObject({
      revision: before.revision,
      nodeId,
      embedUrl: `http://127.0.0.1:5173/editor/${id}?embed=mcp-app&node=a%26b%3D%23%3F`,
    });
    expect(await t.documents.findOne(id)).toEqual(before);
  });

  it('does not choose between duplicate IDs or repair them', async () => {
    const { id } = await create(
      doc(chapter('dup', '范围', para('dup', '正文'))),
    );
    const result = await mcp.call('open_document_view', {
      documentId: id,
      nodeId: 'dup',
    });
    expect(result.structured).toMatchObject({
      embedUrl: `http://localhost:5173/editor/${id}?embed=mcp-app`,
    });
    expect(result.structured).not.toHaveProperty('nodeId');
    expect((await t.documents.findOne(id)).revision).toBe(0);
  });

  it('rejects malformed arguments before lookup', async () => {
    for (const args of [
      {},
      { documentId: 0 },
      { documentId: 1.5 },
      { documentId: '1' },
      { documentId: 1, nodeId: '  ' },
      { documentId: 1, nodeId: null },
      { documentId: 1, extra: true },
    ]) {
      expect(await mcp.call('open_document_view', args)).toMatchObject({
        isError: true,
        body: { status: 400 },
      });
    }
  });

  it('stops on missing identity and returns 404 after soft deletion', async () => {
    const { id } = await create();
    await t.dataSource.getRepository(DocumentEntity).update(id, { uid: null });
    const open = () => mcp.call('open_document_view', { documentId: id });
    expect(await open()).toMatchObject({
      isError: true,
      body: { code: 'missing-document-uid' },
    });
    expect((await t.documents.findOne(id)).uid).toBeNull();
    await t.documents.remove(id);
    expect(await open()).toMatchObject({
      isError: true,
      body: { status: 404 },
    });
  });

  it('keeps custom HTTP(S) links outside the embed allowlist', async () => {
    const { id } = await create();
    for (const base of [
      'https://ses.example.org/office',
      'https://ses.example.org/office(beta)',
      'http://localhost:5174',
      'https://localhost:5173',
      'http://localhost.example.org:5173',
    ]) {
      process.env.SES_EDITOR_BASE_URL = base + '/';
      const result = await mcp.call('open_document_view', { documentId: id });
      expect(result.structured).toMatchObject({
        editorUrl: `${base}/editor/${id}`,
      });
      expect(result.structured).not.toHaveProperty('embedUrl');
    }
  });

  it('rejects invalid editor bases without echoing credentials or query secrets', async () => {
    const { id } = await create();
    for (const base of [
      'javascript:secret',
      'file:///tmp/secret',
      'not a URL',
      'http://user:secret@localhost:5173',
      'https://example.org/?key=secret',
      'http://localhost:5173/#secret',
    ]) {
      process.env.SES_EDITOR_BASE_URL = base;
      const result = await mcp.call('open_document_view', { documentId: id });
      expect(result).toMatchObject({
        isError: true,
        body: { code: 'invalid-editor-base-url' },
      });
      expect(JSON.stringify(result)).not.toContain('secret');
    }
  });
});
