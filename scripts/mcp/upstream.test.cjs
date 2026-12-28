'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const {
  mkdirSync,
  mkdtempSync,
  rmdirSync,
  writeFileSync,
  rmSync,
} = require('node:fs');
const { dirname, join } = require('node:path');
const { tmpdir } = require('node:os');
const snapshot = require('./snapshot.json');

const rpc = (id, method, params) => ({ jsonrpc: '2.0', id, method, params });
const hello = rpc('init', 'initialize', {
  clientInfo: { name: '中文 Agent', version: '1' },
  protocolVersion: '2025-06-18',
  capabilities: snapshot.ui.capabilities,
  _meta: { hello: true },
});
const call = (id, name = 'create_document') =>
  rpc(id, 'tools/call', {
    name,
    arguments: { titleCn: '标准', standardType: 'national' },
    _meta: { progressToken: id },
  });
const instance = {
  ...snapshot.serverInfo,
  runId: '31a41dc6-baf9-40bc-833f-14a62f7037ac',
  snapshotVersion: 1,
  portable: true,
  appsEnabled: true,
};
const refused = () => {
  throw Object.assign(Error(), { cause: { code: 'ECONNREFUSED' } });
};
const html = () =>
  new Response(
    '<title>SES标准化文件编辑系统</title><div id="app"></div><script type="module" src="/assets/main.js"></script>',
    { headers: { 'content-type': 'text/html' } },
  );
function fake(t, action, probe) {
  const dir = mkdtempSync(join(tmpdir(), 'ses upstream '));
  t.after(() => rmSync(dir, { force: true, recursive: true }));
  const file = join(dir, 'instance');
  writeFileSync(file, instance.runId);
  const requests = [];
  const count = (name) =>
    requests.filter(
      (r) => (r.body?.params?.name ?? r.body?.method ?? r.method) === name,
    ).length;
  async function http(url, opts) {
    assert.equal(opts.redirect, 'error');
    const { port, hostname, pathname } = new URL(url);
    if (!opts.body && opts.method !== 'DELETE') {
      if (probe) return probe(port, hostname, pathname);
      if (hostname === '[::1]') return refused();
      return pathname === '/mcp/instance' ? Response.json(instance) : html();
    }
    const body = opts.body && JSON.parse(opts.body);
    const headers = new Headers(opts.headers);
    requests.push({ body, headers, method: opts.method });
    if (body?.method === 'initialize')
      return Response.json(
        {
          jsonrpc: '2.0',
          id: body.id,
          result: {
            serverInfo: snapshot.serverInfo,
            capabilities: snapshot.ui.capabilities,
            protocolVersion: hello.params.protocolVersion,
          },
        },
        { headers: { 'Mcp-Session-Id': 's' + count('initialize') } },
      );
    if (!body || body.method.startsWith('notifications/'))
      return new Response(null, { status: 202 });
    const ok = () =>
      Response.json({
        jsonrpc: '2.0',
        id: body.id,
        result: {
          content: [{ type: 'text', text: headers.get('mcp-session-id') }],
        },
      });
    return action ? action(body, headers, ok, opts.signal) : ok();
  }
  return { requests, count, http, file };
}

test('lost create response never replays the write', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'ses stdio '));
  t.after(() => rmSync(dir, { force: true, recursive: true }));
  const guard = join(dir, 'guard.cjs');
  writeFileSync(
    guard,
    `
 const fs=require('node:fs');
 const original=fs.readFileSync;
 const info=${JSON.stringify(instance)};
 fs.readFileSync=function(file,...args){
 if(String(file).endsWith('mcp-instance'))return info.runId;
 return original.call(this,file,...args);
 };
 global.fetch=async(url,opts)=>{
 const {hostname,pathname}=new URL(url);
 if(hostname==='[::1]')return (${refused})();
 if(!opts.body&&opts.method!=='DELETE')return pathname==='/mcp/instance'?Response.json(info):(${html})();
 const body=opts.body&&JSON.parse(opts.body);
 console.error(body?.params?.name??body?.method??opts.method);
 if(body?.method==='initialize')return Response.json({jsonrpc:'2.0',id:body.id,result:{serverInfo:${JSON.stringify(snapshot.serverInfo)},capabilities:${JSON.stringify(snapshot.ui.capabilities)},protocolVersion:'2025-06-18'}},{headers:{'Mcp-Session-Id':'s1'}});
 if(body?.method==='tools/call')throw Error('lost');
 return new Response(null,{status:202});
 };
 `,
  );
  const child = spawn(
    process.execPath,
    ['--require', guard, join(__dirname, '../ses-mcp.cjs')],
    { timeout: 5000, env: { ...process.env, SES_MCP_APPS: '1' } },
  );
  let out = '',
    err = '';
  child.stdout.setEncoding('utf8').on('data', (data) => {
    out += data;
    if (out.trim().split('\n').length === 2) child.stdin.end();
  });
  child.stderr.setEncoding('utf8').on('data', (data) => (err += data));
  const closed = require('node:events').once(child, 'close');
  child.stdin.write(
    [hello, rpc(undefined, 'notifications/initialized'), call(1)]
      .map((m) => JSON.stringify(m))
      .join('\n') + '\n',
  );
  assert.equal((await closed)[0], 0, err);
  const count = (name) => err.split(/\r?\n/).filter((n) => n === name).length;
  assert.equal(count('create_document'), 1);
  const reply = JSON.parse(out.trim().split('\n').at(-1));
  assert.equal(reply.result.isError, true);
  assert.equal(
    JSON.parse(reply.result.content[0].text).code,
    'outcome-unknown',
  );
  assert.equal(count('initialize'), 1);
  assert.equal(count('DELETE'), 1);
});

function setup(t, action, probe) {
  const stub = fake(t, action, probe);
  const { createUpstream } = require('./upstream.cjs');
  return {
    ...stub,
    ...createUpstream(hello, { http: stub.http, file: stub.file }),
  };
}
const expired = (status = 404, code = -32001) =>
  Response.json(
    { jsonrpc: '2.0', id: null, error: { code, message: 'gone' } },
    { status },
  );
test('single handshake on concurrent expiry, preserves client, IDs and metadata', async (t) => {
  const f = setup(t, (_, headers, ok) =>
    headers.get('mcp-session-id') === 's1' ? expired() : ok(),
  );
  const replies = await Promise.all([1, '1'].map((id) => f.forward(call(id))));
  assert.deepEqual(
    replies.map((r) => r.id),
    [1, '1'],
  );
  assert.deepEqual(
    replies.map((r) => r.result.content[0].text),
    ['s2', 's2'],
  );
  assert.equal(f.count('initialize'), 2);
  assert.equal(f.count('notifications/initialized'), 2);
  for (const { body, headers } of f.requests) {
    if (body.method === 'initialize') assert.deepEqual(body, hello);
    else
      assert.equal(
        headers.get('mcp-protocol-version'),
        hello.params.protocolVersion,
      );
    if (body.method === 'tools/call') assert.deepEqual(body, call(body.id));
  }
});
test('only exact session loss retries once', async (t) => {
  for (const [action, n] of [
    [() => expired(), 2],
    [() => expired(409), 1],
    [() => expired(404, -32002), 1],
    [() => new Response('{"jsonrpc":'), 1],
    [() => Response.json({ error: { code: -32001 } }, { status: 404 }), 1],
    [() => Response.json({ jsonrpc: '2.0', id: 2, result: {} }), 1],
    [
      () => {
        throw new DOMException('timeout', 'TimeoutError');
      },
      1,
    ],
  ]) {
    const f = setup(t, action);
    const reply = await f.forward(call(1));
    assert.ok(reply.error || reply.result.isError);
    assert.equal(f.count('create_document'), n);
    assert.equal(f.count('initialize'), n);
  }
});
test('cancelled calls never join a later retry or interfere with peers', async (t) => {
  const controller = new AbortController();
  const f = setup(t, (body, _, ok) => {
    if (body.id === 1) {
      controller.abort();
      return expired();
    }
    return ok();
  });
  const [first, second] = await Promise.all([
    f.forward(call(1), controller.signal),
    f.forward(call(2)),
  ]);
  assert.ok(first.error || first.result.isError);
  assert.equal(second.result.content[0].text, 's1');
  assert.equal(f.count('initialize'), 1);
  await f.forward(call(3), controller.signal);
  assert.equal(f.count('create_document'), 2);
});
test('offline app tools and resources, no undeclared forwarding', async (t) => {
  const f = setup(t, null, refused);
  for (const name of ['read_document_preview', 'read_view_session']) {
    const reply = await f.forward(call(1, name));
    assert.equal(reply.result.isError, true);
    assert.equal(JSON.parse(reply.result.content[0].text).code, 'ses-offline');
  }
  assert.equal(
    (await f.forward(rpc(2, 'resources/read', { uri: 'ses://status/1/old' })))
      .error.data.code,
    'ses-offline',
  );
  assert.ok((await f.forward(call(3, 'unknown'))).error);
  assert.equal(f.requests.length, 0);
});
test('rejects partial listeners, stale marker, generic pages, incompatible snapshots and split frontends', async (t) => {
  for (const [expected, probe] of [
    ['offline', refused],
    ['foreign', (port) => (port === '3000' ? refused() : html())],
    [
      'foreign',
      (port) => (port === '5173' ? refused() : Response.json(instance)),
    ],
    ['foreign', (port) => (port === '5173' ? html() : Response.json(instance))],
    [
      'foreign',
      (port) =>
        port === '3000'
          ? Response.json({ ...instance, runId: 'other' })
          : html(),
    ],
    [
      'incompatible',
      (port) =>
        port === '3000'
          ? Response.json({ ...instance, snapshotVersion: 2 })
          : html(),
    ],
    [
      'foreign',
      (port, host, path) =>
        host === '[::1]'
          ? html()
          : path === '/mcp/instance'
            ? Response.json(instance)
            : html(),
    ],
    [
      'foreign',
      (_, host, path) =>
        host === '[::1]'
          ? refused()
          : path === '/mcp/instance'
            ? Response.json(instance)
            : new Response('<div id="app"></div>'),
    ],
  ]) {
    const f = setup(t, null, probe);
    assert.equal(await f.probeInstance(), expected);
    await f.forward(call(1));
    assert.equal(f.requests.length, 0);
  }
});
test('Vite on IPv6 requires matching proxy and directory marker', async (t) => {
  let marker = 'wrong';
  const f = setup(t, null, (port, host, path) => {
    const info = { ...instance, portable: false };
    if (port === '3000') return Response.json(info);
    if (host !== '[::1]') return refused();
    if (path === '/api/mcp-view/instance')
      return Response.json(info, {
        headers: { 'x-ses-editor-instance': marker },
      });
    return html();
  });
  assert.equal(await f.probeInstance(), 'foreign');
  marker = instance.runId;
  assert.equal(await f.probeInstance(), 'ready');
});

test('a second frontend without content type blocks forwarding and the body is closed', async (t) => {
  let cancelled = 0;
  const f = setup(t, null, (_, host, path) => {
    if (host === '[::1]')
      return new Response(
        new ReadableStream({
          cancel() {
            cancelled++;
          },
        }),
      );
    return path === '/mcp/instance' ? Response.json(instance) : html();
  });
  assert.equal(await f.probeInstance(), 'foreign');
  assert.equal(cancelled, 1);
});

test('an explicit loopback URL requires that exact editor listener', async (t) => {
  for (const editorFamily of [4, 6]) {
    let listening = editorFamily === 4 ? '[::1]' : '127.0.0.1';
    const f = setup(t, null, (port, host, path) => {
      if (port === '5173' && host !== listening) return refused();
      return path === '/mcp/instance'
        ? Response.json({ ...instance, editorFamily })
        : html();
    });
    assert.equal(await f.probeInstance(), 'foreign');
    await f.forward(call(1));
    assert.equal(f.requests.length, 0);
    listening = editorFamily === 4 ? '127.0.0.1' : '[::1]';
    assert.equal(await f.probeInstance(), 'ready');
  }
});

test('an upgrade blocks a write after handshake and before retrying an expired session', async (t) => {
  const { createUpstream } = require('./upstream.cjs');
  for (const phase of ['ack', 'expired']) {
    const stub = fake(t, (_, __, ok) =>
      phase === 'expired' && stub.count('create_document') === 1
        ? expired()
        : ok(),
    );
    const root = dirname(stub.file);
    const lock = join(root, '.ses-update/lock');
    const session = createUpstream(hello, {
      root,
      file: stub.file,
      http: async (url, opts) => {
        const response = await stub.http(url, opts);
        if (
          (phase === 'ack' && response.status === 202 && opts.body) ||
          (phase === 'expired' && response.status === 404)
        )
          mkdirSync(lock, { recursive: true });
        return response;
      },
    });
    const reply = await session.forward(call(1));
    assert.equal(reply.result.isError, true);
    assert.equal(
      JSON.parse(reply.result.content[0].text).code,
      'ses-upgrading',
    );
    assert.equal(stub.count('initialize'), 1);
    assert.equal(stub.count('create_document'), phase === 'ack' ? 0 : 1);
    rmdirSync(lock);
    assert.equal((await session.forward(call(2))).id, 2);
    assert.equal(stub.count('create_document'), phase === 'ack' ? 1 : 2);
    assert.equal(stub.requests.at(-1).body.id, 2);
    await session.close();
  }
});
