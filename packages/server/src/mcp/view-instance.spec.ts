import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createTestApp } from '../test-support/test-app';
import { ViewInstanceService } from './view-instance.service';
import { MCP_SERVER_INFO } from './mcp.constants';
import { ViewTicketsService, viewTicketSchema } from './view-tickets.service';
import { VersionEntity } from '../version/version.entity';

it('guards the unprefixed instance and restores the original AI author after restart', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ses instance '));
  const file = join(dir, 'mcp-instance');
  const env = jest.replaceProperty(process, 'env', {
    ...process.env,
    SES_MCP_INSTANCE_FILE: file,
    SES_EDITOR_BASE_URL: '',
    SES_MCP_APPS: '1',
    SES_CLIENT_DIST: '',
  });
  let app = await createTestApp();
  try {
    const url = '/mcp/instance';
    await app.http.get('/api/mcp/instance').expect(404);
    await app.http.get(url).set('Origin', 'https://example.com').expect(403);
    await app.http.get(url).set('Host', 'example.com').expect(403);
    await app.http
      .post('/mcp')
      .set('X-SES-Instance', 'other')
      .send({})
      .expect(409);
    const info = (
      await app.http.get(url).expect(200).expect('Cache-Control', 'no-store')
    ).body as { runId: string };
    expect(info).toEqual({
      ...MCP_SERVER_INFO,
      runId: readFileSync(file, 'utf8'),
      snapshotVersion: 1,
      appsEnabled: true,
      portable: false,
    });
    const { createUpstream } =
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      require('../../../../scripts/mcp/upstream.cjs') as {
        createUpstream(
          this: void,
          hello: object,
          options: {
            file: string;
            http: (
              url: string,
              options: RequestInit,
            ) => Promise<Response> | Response;
          },
        ): {
          forward(
            message: { method: 'tools/call' } & Record<string, unknown>,
          ): Promise<{
            error?: unknown;
            result: { isError?: boolean; content: { text: string }[] };
          }>;
          forward(
            message: { method: 'resources/read' } & Record<string, unknown>,
          ): Promise<{ result: { contents: { text: string }[] } }>;
          close(): Promise<void>;
        };
      };
    const hello = {
      jsonrpc: '2.0',
      id: 0,
      method: 'initialize',
      params: {
        protocolVersion: '2025-06-18',
        clientInfo: { name: '测试客户端', version: '1' },
        capabilities: {
          extensions: {
            'io.modelcontextprotocol/ui': {
              mimeTypes: ['text/html;profile=mcp-app'],
            },
          },
        },
      },
    };
    const session = createUpstream(hello, {
      file,
      http: (u: string, opts: RequestInit) => {
        const { pathname, port, hostname } = new URL(u);
        if (port === '3000') return fetch(app.url + pathname, opts);
        if (hostname === '[::1]')
          throw Object.assign(new Error(), { cause: { code: 'ECONNREFUSED' } });
        if (pathname === '/api/mcp-view/instance')
          return fetch(app.url + url).then(async (r) =>
            Response.json(await r.json(), {
              headers: { 'x-ses-editor-instance': readFileSync(file, 'utf8') },
            }),
          );
        return new Response(
          '<title>SES标准化文件编辑系统</title><div id="app"></div><script type="module" src="/src/main.ts"></script>',
          { headers: { 'content-type': 'text/html' } },
        );
      },
    });
    let id = 1;
    async function call<T = unknown>(name: string, args: object) {
      const r = await session.forward({
        jsonrpc: '2.0',
        id: id++,
        method: 'tools/call',
        params: { name, arguments: args },
      });
      expect(r.error).toBeUndefined();
      if (r.result.isError) throw Error(r.result.content[0].text);
      return JSON.parse(r.result.content[0].text) as T;
    }
    await call('list_documents', {});
    await app.app.close();
    let now = 100;
    app = await createTestApp({ mcp: { idleTimeoutMs: 100, now: () => now } });
    expect(readFileSync(file, 'utf8')).not.toEqual(info.runId);
    const { documentId } = await call<{ documentId: number }>(
      'create_document',
      {
        titleCn: '测试标准',
        standardType: 'national',
      },
    );
    const { uid } = await app.documents.findOne(documentId);
    const getTicket = async () => {
      const reply = await session.forward({
        jsonrpc: '2.0',
        id: id++,
        method: 'resources/read',
        params: {
          uri:
            'ses://view-session/' +
            documentId +
            '/' +
            uid +
            '?nonce=0123456789abcdef',
        },
      });
      return viewTicketSchema.parse(JSON.parse(reply.result.contents[0].text));
    };
    const first = await getTicket();
    now += 101;
    const second = await getTicket();
    expect(first.viewToken).not.toBe(second.viewToken);
    const tickets = app.app.get(ViewTicketsService);
    expect(tickets.consume(first)).toBe(false);
    expect(tickets.consume(second)).toBe(true);
    const { outline } = await call<{ outline: { body: { nodeId: string }[] } }>(
      'get_outline',
      { documentId },
    );
    await call('apply_operations', {
      documentId,
      baseRevision: 0,
      operations: [
        {
          op: 'insert',
          parent: outline.body[0].nodeId,
          position: 'end',
          content: ['测试。'],
        },
      ],
    });
    expect(
      await app.dataSource
        .getRepository(VersionEntity)
        .findOneBy({ documentId, source: 'ai' }),
    ).toMatchObject({ client: '测试客户端' });
    await session.close();
    expect(app.mcp.size).toBe(0);
  } finally {
    await app.app.close();
    env.restore();
    rmSync(dir, { recursive: true, force: true });
  }
});

it.each([
  [' http://127.0.0.1:5173/ ', 4],
  ['http://[::1]:5173/path', 6],
  ['http://localhost:5173', undefined],
  ['https://custom.example:8443/private', undefined],
  ['bad configuration', undefined],
] as const)(
  'exposes only the fixed local editor family for %s',
  (base, family) => {
    const env = jest.replaceProperty(process, 'env', {
      ...process.env,
      SES_MCP_INSTANCE_FILE: '',
      SES_EDITOR_BASE_URL: base,
    });
    try {
      const info = new ViewInstanceService().info;
      expect(info.editorFamily).toBe(family);
      expect(JSON.stringify(info)).not.toContain(base.trim());
    } finally {
      env.restore();
    }
  },
);
