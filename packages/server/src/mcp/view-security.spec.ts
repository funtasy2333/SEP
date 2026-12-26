import type { PMJsonNode, ViewTicket } from '@ses/shared';
import { DocumentEntity } from '../document/document.entity';
import {
  connectMcp,
  type McpTestClient,
} from '../test-support/mcp-test-client';
import {
  chapter,
  clause,
  doc,
  para,
  text,
} from '../test-support/sample-documents';
import { createTestApp, type TestApp } from '../test-support/test-app';

const ui = {
  extensions: {
    'io.modelcontextprotocol/ui': { mimeTypes: ['text/html;profile=mcp-app'] },
  },
};
const nonce = 'child-window-nonce-0001';
const previewTool = 'read_document_preview';
const editorOrigin = 'http://127.0.0.1:5173';

describe('T04 view security', () => {
  let t: TestApp;
  let mcp: McpTestClient;
  let now: number;

  beforeEach(async () => {
    jest.replaceProperty(process, 'env', { ...process.env, SES_MCP_APPS: '1' });
    now = 1_000_000;
    t = await createTestApp({ mcp: { now: () => now } });
    mcp = await connectMcp(t, undefined, ui);
  });

  afterEach(async () => {
    await mcp.close();
    await t.app.close();
    jest.restoreAllMocks();
  });

  async function createDocument(content: PMJsonNode) {
    const created = await t.documents.create({
      title: '预览测试稿',
      meta: { titleCn: '预览测试稿', standardType: 'group' },
      stage: 'working_draft',
      content: { ...content },
    });
    if (!created.uid) throw new Error('Invalid test fixture');
    return { documentId: created.id, uid: created.uid };
  }

  function create(value: string | PMJsonNode, ...more: PMJsonNode[]) {
    const first = typeof value === 'string' ? para('p-1', value) : value;
    return createDocument(
      doc(
        chapter('ch-1', '范围', clause('cl-1', 1, '适用范围', first, ...more)),
      ),
    );
  }

  async function read(uri: string) {
    const { contents } = await mcp.client.readResource({ uri });
    const [item] = contents;
    if (!('text' in item)) throw new Error('Expected JSON text resource');
    expect(item.mimeType).toBe('application/json');
    return JSON.parse(item.text) as Record<string, unknown>;
  }

  async function issue(
    ref: { documentId: number; uid: string },
    challenge = nonce,
  ) {
    return (await read(
      `ses://view-session/${ref.documentId}/${ref.uid}?nonce=${challenge}`,
    )) as ViewTicket;
  }

  function consume(ticket: ViewTicket, origin = editorOrigin) {
    return t.http
      .post('/api/mcp-view/consume')
      .set('Origin', origin)
      .send(ticket);
  }

  it('restricts status and private handshake tickets to active App sessions', async () => {
    const ref = await create('仅供编辑器显示');
    const name = 'read_view_session';
    const definition = (await mcp.client.listTools()).tools.find(
      (t) => t.name === name,
    );
    expect(definition?._meta?.ui).toEqual({ visibility: ['app'] });
    const status = await mcp.client.callTool({ name, arguments: ref });
    expect(status.structuredContent).toEqual(
      await read(`ses://status/${ref.documentId}/${ref.uid}`),
    );
    expect(JSON.stringify(status)).not.toMatch(/viewToken|仅供编辑器显示/);
    for (const args of [
      { ...ref, uid: 'other', nonce },
      { ...ref, nonce: 'invalid' },
      { ...ref, unexpected: true },
    ]) {
      const failure = await mcp.client.callTool({ name, arguments: args });
      expect(failure.isError).toBe(true);
      expect(failure._meta).toBeUndefined();
    }
    const issueInApp = async () => {
      const result = await mcp.client.callTool({
        name,
        arguments: { ...ref, nonce },
      });
      const ticket = (result._meta as { viewTicket: ViewTicket }).viewTicket;
      expect(ticket).toMatchObject({
        ...ref,
        nonce,
        viewToken: expect.any(String),
      });
      const visible = JSON.stringify([
        result.content,
        result.structuredContent,
      ]);
      expect(visible).not.toContain(ticket.viewToken);
      expect(visible).not.toContain(nonce);
      return ticket;
    };
    const ticket = await issueInApp();
    await consume(ticket).expect(200);
    await consume(ticket).expect(403);
    const legacy = await connectMcp(t);
    try {
      expect(
        (await legacy.client.callTool({ name, arguments: { ...ref, nonce } }))
          .isError,
      ).toBe(true);
    } finally {
      await legacy.close();
    }
    const revoked = await issueInApp();
    await mcp.transport.terminateSession();
    await consume(revoked).expect(403);
  });

  it('reject stale identity, expired or replayed tickets', async () => {
    const ref = await create('正文');
    const valid = await issue(ref);
    expect(valid).toMatchObject({ ...ref, nonce, expiresAt: now + 60_000 });
    expect(Buffer.from(valid.viewToken, 'base64url')).toHaveLength(32);
    const replies = await Promise.all([consume(valid), consume(valid)]);
    expect(replies.map((reply) => reply.status).sort()).toEqual([200, 403]);
    const success = replies.find((reply) => reply.status === 200)!;
    expect(success.headers['cache-control']).toBe('no-store');
    expect(success.body).toEqual(ref);

    const expired = await issue(ref);
    now += 60_000;
    await consume(expired).expect(403);

    const stale = await issue(ref);
    await t.dataSource.getRepository(DocumentEntity).update(ref.documentId, {
      uid: 'a28caa43-941c-48f5-9dde-09e2cdb38535',
    });
    await consume(stale).expect(403);
    await expect(
      read(`ses://document-preview/${ref.documentId}/${ref.uid}`),
    ).rejects.toMatchObject({
      data: { code: 'view-identity-mismatch' },
    });
  });

  it('bounds ticket issuance and revokes tickets on session termination', async () => {
    const ref = await create('正文');
    const first = await issue(ref);
    for (let i = 0; i < 16; i++) await issue(ref, `${nonce}-${i}`);
    const last = await issue(ref, `${nonce}-last`);
    await consume(first).expect(403);
    await mcp.transport.terminateSession();
    await consume(last).expect(403);
  });

  it('requires a verified editor source, JSON and a matching nonce', async () => {
    const ticket = await issue(await create('正文'));
    await t.http.post('/api/mcp-view/consume').send(ticket).expect(403);
    await consume(ticket, 'http://localhost:3000').expect(403);
    await t.http
      .post('/api/mcp-view/consume')
      .set('Origin', editorOrigin)
      .type('text/plain')
      .send(JSON.stringify(ticket))
      .expect(415);
    const error = await consume({ ...ticket, nonce: `${nonce}-wrong` }).expect(
      403,
    );
    expect(error.text).not.toContain(ticket.viewToken);
    await consume(await issue(ticket)).expect(200);
  });

  it('accepts a same-origin editor fetch without Origin only with matching browser metadata', async () => {
    const ref = await create('正文');
    const ticket = await issue(ref);
    const headers = {
      Host: '127.0.0.1:5173',
      Referer:
        editorOrigin + '/editor/' + ref.documentId + '?embed=mcp-app&node=p1',
      'Sec-Fetch-Site': 'same-origin',
      'Sec-Fetch-Mode': 'same-origin',
    };
    const post = (changes: Record<string, string> = {}) =>
      t.http.post('/api/mcp-view/consume').set({ ...headers, ...changes });
    for (const key of ['Referer', 'Sec-Fetch-Site', 'Sec-Fetch-Mode']) {
      await post().unset(key).send(ticket).expect(403);
    }
    for (const changes of [
      { Origin: 'null' },
      { Origin: 'https://outside.invalid' },
      { Origin: 'http://localhost:3000' },
      { 'Sec-Fetch-Site': 'same-site' },
      { 'Sec-Fetch-Site': 'cross-site' },
      { 'Sec-Fetch-Mode': 'navigate' },
      { 'Sec-Fetch-Mode': 'cors' },
      { Referer: 'null' },
      { Referer: 'http://localhost:5173/editor/1' },
      { Referer: 'http://127.0.0.1:5173@outside.invalid/' },
      { Referer: 'http://outside.invalid@127.0.0.1:5173/' },
      { Referer: 'https://127.0.0.1:5173/' },
      { Host: '127.0.0.1:3000', Referer: 'http://127.0.0.1:3000/editor/1' },
    ] as Record<string, string>[]) {
      await post(changes).send(ticket).expect(403);
    }
    await post().type('text/plain').send(JSON.stringify(ticket)).expect(415);
    await post().send(ticket).expect(200, ref);
    await post().send(ticket).expect(403);
    const local = {
      Host: 'localhost:5173',
      Referer:
        'http://localhost:5173/editor/' + ref.documentId + '?embed=mcp-app',
    };
    const fresh = await issue(ref);
    await post(local)
      .send({ ...fresh, nonce: nonce + '-wrong' })
      .expect(403);
    await post(local)
      .send(await issue(ref))
      .expect(200, ref);
  });

  it('does not echo malformed JSON sent to the ticket endpoint', async () => {
    const value = 'invalid-ticket-payload';
    const response = await t.http
      .post('/api/mcp-view/consume')
      .set('Origin', editorOrigin)
      .type('application/json')
      .send(value)
      .expect(400);
    expect(response.text).not.toContain(value);
    expect(response.headers['cache-control']).toBe('no-store');
  });

  it('offers the same read-only preview to the app without publishing it to legacy clients', async () => {
    const value = '<script>未信任正文</script>';
    const ref = await create(value);
    const before = await t.documents.findOne(ref.documentId);
    const uri = `ses://document-preview/${ref.documentId}/${ref.uid}`;
    const definition = (await mcp.client.listTools()).tools.find(
      (tool) => tool.name === previewTool,
    );
    expect(definition).toMatchObject({
      _meta: { ui: { visibility: ['app'] } },
      annotations: { readOnlyHint: true },
    });
    const result = await mcp.client.callTool({
      name: previewTool,
      arguments: ref,
    });
    expect(result.isError).not.toBe(true);
    expect(result.structuredContent).toEqual(await read(uri));
    expect(result.structuredContent).toMatchObject({
      ...ref,
      revision: before.revision,
      blocks: expect.arrayContaining([
        expect.objectContaining({
          nodeId: 'p-1',
          clauseLabel: '1.1',
          text: value,
        }),
      ]),
    });
    expect(JSON.stringify(result.content)).not.toContain(value);
    expect(await t.documents.findOne(ref.documentId)).toEqual(before);
    const legacy = await connectMcp(t);
    try {
      expect(
        (await legacy.client.listTools()).tools.map((tool) => tool.name),
      ).not.toContain(previewTool);
      expect(
        (await legacy.client.callTool({ name: previewTool, arguments: ref }))
          .isError,
      ).toBe(true);
    } finally {
      await legacy.close();
    }
  });

  it('paginates Unicode text within 64 KiB and rejects invalid cursors', async () => {
    const value = '字😀\n'.repeat(12_000);
    const ref = await create(value);
    const uri = `ses://document-preview/${ref.documentId}/${ref.uid}`;
    let page = await read(uri);
    expect(typeof page.next).toBe('string');
    let reconstructed = '';
    for (let count = 0; ; count++) {
      expect(count).toBeLessThan(10);
      expect(Buffer.byteLength(JSON.stringify(page))).toBeLessThanOrEqual(
        64 * 1024,
      );
      const blocks = page.blocks as Array<{ nodeId?: string; text: string }>;
      for (const block of blocks.filter(({ nodeId }) => nodeId === 'p-1')) {
        expect(block.text).not.toMatch(/[\uD800-\uDFFF]/u);
        reconstructed += block.text;
      }
      if (!page.next) break;
      page = await read(`${uri}?cursor=${String(page.next)}`);
    }
    expect(reconstructed).toBe(value);
    await expect(read(`${uri}?cursor=invalid`)).rejects.toMatchObject({
      code: -32602,
    });
    await expect(read(`${uri}?cursor=abc&unexpected=1`)).rejects.toMatchObject({
      code: -32602,
    });
  });

  it('keeps image placeholders for persisted figures with or without captions', async () => {
    const source = 'https://example.invalid/private-figure.png';
    const figure = (id: string, caption?: string): PMJsonNode => ({
      type: 'figure',
      attrs: { nodeId: id },
      content: [
        { type: 'figureImage', attrs: { src: source } },
        { type: 'figureCaption', content: caption ? [text(caption)] : [] },
      ],
    });
    const ref = await create(
      '正文',
      figure('figure-1'),
      figure('figure-2', '测量装置'),
    );
    const preview = await read(
      `ses://document-preview/${ref.documentId}/${ref.uid}`,
    );
    expect(preview.blocks).toEqual(
      expect.arrayContaining([
        { nodeId: 'figure-1', clauseLabel: '1.1', text: '[图片]' },
        { nodeId: 'figure-2', clauseLabel: '1.1', text: '[图片]' },
        { nodeId: 'figure-2', clauseLabel: '1.1', text: '测量装置' },
      ]),
    );
    expect(JSON.stringify(preview)).not.toContain(source);
  });

  it('maps persisted terminology entries and nested terms to their own clause labels', async () => {
    const term = (
      id: string,
      level: number,
      name: string,
      definition: string,
      ...nested: PMJsonNode[]
    ): PMJsonNode => ({
      type: 'termDef',
      attrs: { nodeId: id, level },
      content: [
        { type: 'termName', content: [text(name)] },
        { type: 'termDefinition', content: [text(definition)] },
        ...nested,
      ],
    });
    const terms = chapter(
      'ch-3',
      '术语和定义',
      term(
        'term-1',
        1,
        '试样',
        '供检验的样品',
        term('term-1-1', 2, '标准试样', '具有确定特性的试样'),
      ),
    );
    terms.attrs = { ...terms.attrs, secType: 'terms' };
    const ref = await createDocument(
      doc(chapter('ch-1', '范围'), chapter('ch-2', '规范性引用文件'), terms),
    );
    const result = await mcp.client.callTool({
      name: previewTool,
      arguments: ref,
    });
    expect(result.isError).not.toBe(true);
    expect(result.structuredContent).toMatchObject({
      blocks: expect.arrayContaining([
        { nodeId: 'term-1', clauseLabel: '3.1', text: '试样' },
        { nodeId: 'term-1', clauseLabel: '3.1', text: '供检验的样品' },
        { nodeId: 'term-1-1', clauseLabel: '3.1.1', text: '标准试样' },
        {
          nodeId: 'term-1-1',
          clauseLabel: '3.1.1',
          text: '具有确定特性的试样',
        },
      ]),
    });
  });

  it('keeps a footnoted qualification and shared footnote references in the preview', async () => {
    const ref = await create(
      {
        type: 'stdParagraph',
        attrs: { nodeId: 'p-1' },
        content: [
          text('应进行检验'),
          {
            type: 'footnoteRef',
            attrs: {
              nodeId: 'fn-1',
              content: [
                text('仅限室内条件。'),
                { type: 'hardBreak' },
                text('<script>原文</script>'),
              ],
            },
          },
          {
            type: 'sharedFootnoteRef',
            attrs: { targetId: 'fn-shared', refText: 'a' },
          },
          text('。'),
          {
            type: 'sharedFootnoteRef',
            attrs: { targetId: 'missing-note', refText: 'b' },
          },
          { type: 'footnoteRef', attrs: { nodeId: 'fn-empty', content: [] } },
        ],
      },
      {
        type: 'stdParagraph',
        attrs: { nodeId: 'p-2' },
        content: [
          {
            type: 'sharedFootnoteDefinition',
            attrs: {
              nodeId: 'fn-shared',
              content: [text('共享限定条件。')],
            },
          },
        ],
      },
    );
    const result = await mcp.client.callTool({
      name: previewTool,
      arguments: ref,
    });
    expect(result.isError).not.toBe(true);
    expect(result.structuredContent).toEqual(
      await read(`ses://document-preview/${ref.documentId}/${ref.uid}`),
    );
    expect(result.structuredContent).toMatchObject({
      blocks: expect.arrayContaining([
        {
          nodeId: 'p-1',
          clauseLabel: '1.1',
          text: '应进行检验[脚注 1：仅限室内条件。\n<script>原文</script>][共享脚注 3]。[共享脚注未显示][脚注 2：正文未显示]',
        },
        {
          nodeId: 'p-2',
          clauseLabel: '1.1',
          text: '[共享脚注 3：共享限定条件。]',
        },
      ]),
    });
    expect((await t.documents.findOne(ref.documentId)).revision).toBe(0);
  });

  it('restarts from page one when the revision advances and marks dynamic HTTP responses no-store', async () => {
    const ref = await create('字😀'.repeat(12_000));
    const uri = `ses://document-preview/${ref.documentId}/${ref.uid}`;
    const first = await read(uri);
    expect(typeof first.next).toBe('string');
    await t.http.post(`/api/documents/${ref.documentId}/archive`).expect(200);
    const revisedFirst = await read(uri);
    expect(revisedFirst.revision).toBe(1);
    expect(await read(`${uri}?cursor=${String(first.next)}`)).toEqual(
      revisedFirst,
    );

    const sessionId = mcp.transport.sessionId;
    if (!sessionId) throw new Error('Missing MCP session');
    const response = await t.http
      .post('/mcp')
      .set('Mcp-Session-Id', sessionId)
      .set('Accept', 'application/json, text/event-stream')
      .send({
        jsonrpc: '2.0',
        id: 100,
        method: 'resources/read',
        params: { uri },
      })
      .expect(200);
    expect(response.headers['cache-control']).toBe('no-store');
  });

  it('keeps archived text read-only and denies deleted documents', async () => {
    const ref = await create('归档文字');
    const uri = `ses://document-preview/${ref.documentId}/${ref.uid}`;
    await t.http.post(`/api/documents/${ref.documentId}/archive`).expect(200);
    const archived = await t.documents.findOne(ref.documentId);
    expect(
      await read(`ses://status/${ref.documentId}/${ref.uid}`),
    ).toMatchObject({ ...ref, archivedAt: expect.any(String) });
    expect(JSON.stringify(await read(uri))).toContain('归档文字');
    expect(await t.documents.findOne(ref.documentId)).toEqual(archived);
    await t.documents.remove(ref.documentId);
    await expect(read(uri)).rejects.toMatchObject({ code: -32002 });
  });
});
