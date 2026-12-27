const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const test = require('node:test');

const caps = {
  extensions: {
    'io.modelcontextprotocol/ui': { mimeTypes: ['text/html;profile=mcp-app'] },
  },
};
const rpc = (id, method, params) => ({ jsonrpc: '2.0', id, method, params });
const init = (capabilities = caps, protocolVersion = '2025-06-18') =>
  rpc(0, 'initialize', {
    protocolVersion,
    clientInfo: { name: '中文宿主', version: '1' },
    capabilities,
  });
const ready = rpc(undefined, 'notifications/initialized');

async function replay(t, messages, enabled = '1') {
  const cwd = mkdtempSync(join(tmpdir(), 'ses discovery-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  mkdirSync(join(cwd, 'mcp'));
  copyFileSync(join(__dirname, '../ses-mcp.cjs'), join(cwd, 'ses-mcp.cjs'));
  for (const file of [
    'discovery.cjs',
    'upstream.cjs',
    'snapshot.json',
    'start.cjs',
  ]) {
    copyFileSync(join(__dirname, file), join(cwd, 'mcp', file));
  }
  writeFileSync(
    join(cwd, 'guard.cjs'),
    `
    let spawns = 0, networkCalls = 0;
    for (const key of ['spawn', 'spawnSync', 'exec', 'execFile', 'execSync', 'execFileSync', 'fork'])
      require('node:child_process')[key] = () => { spawns++; throw Error('spawn'); };
    global.fetch = require('node:net').Socket.prototype.connect = () => { networkCalls++; throw Error('network'); };
    process.on('exit', () => require('node:fs').writeFileSync('counts', JSON.stringify({spawns, networkCalls})));
  `,
  );
  const child = spawn(
    process.execPath,
    ['--require', './guard.cjs', 'ses-mcp.cjs'],
    {
      cwd,
      env: { ...process.env, SES_MCP_APPS: enabled, NODE_PATH: '' },
      timeout: 10000,
    },
  );
  const closed = once(child, 'close');
  let out = '',
    err = '';
  child.stdout.setEncoding('utf8').on('data', (data) => (out += data));
  child.stderr.setEncoding('utf8').on('data', (data) => (err += data));
  const input = Buffer.from(
    messages
      .map((m) => (typeof m === 'string' ? m : JSON.stringify(m)))
      .join('\r\n') + '\n',
  );
  const split = input.indexOf('中文') + 1;
  child.stdin.write(input.subarray(0, split));
  await new Promise((resolve) => setTimeout(resolve, 30));
  child.stdin.end(input.subarray(split));
  assert.equal((await closed)[0], 0, err);
  const { spawns, networkCalls } = JSON.parse(
    readFileSync(join(cwd, 'counts')),
  );
  assert.equal(spawns, 0);
  assert.equal(networkCalls, 0);
  const lines = out.trimEnd().split('\n');
  assert.ok(lines.every((line) => JSON.parse(line).jsonrpc === '2.0'));
  return lines.map((line) => JSON.parse(line));
}

test('discovery runs without dependencies or server', async (t) => {
  const replies = await replay(t, [
    init(),
    ready,
    rpc('中文', 'tools/list'),
    rpc(2, 'resources/list'),
    rpc(3, 'resources/templates/list'),
    rpc(4, 'resources/read', { uri: 'ui://ses/document-view' }),
    rpc(undefined, 'notifications/cancelled', { requestId: 2 }),
    rpc('', 'ping'),
  ]);
  const snapshot = require('./snapshot.json');
  assert.deepEqual(
    replies.map((r) => r.id),
    [0, '中文', 2, 3, 4, ''],
  );
  assert.deepEqual(replies[0].result, {
    protocolVersion: '2025-06-18',
    serverInfo: snapshot.serverInfo,
    instructions: snapshot.instructions,
    capabilities: snapshot.ui.capabilities,
  });
  assert.deepEqual(replies[1].result.tools, snapshot.ui.tools);
  assert.deepEqual(replies[2].result.resources, snapshot.ui.resources);
  assert.deepEqual(replies[3].result.resourceTemplates, []);
  assert.deepEqual(replies[4].result, snapshot.ui.shell);
  assert.deepEqual(replies[5].result, {});
});

test('bad frames, invalid handshakes and historical reads cannot start SES', async (t) => {
  const replies = await replay(t, [
    '{',
    [],
    rpc(null, 'ping'),
    rpc(1, 'tools/list'),
    init(caps, 'unknown'),
    init(),
    rpc(2, 'tools/call', { name: 'create_document', arguments: {} }),
    ready,
    init(),
    rpc(3, 'resources/read', { uri: 'ses://status/0/old' }),
    rpc(4, 'unknown'),
    rpc(5, 'ping'),
  ]);
  assert.deepEqual(
    replies.slice(0, 5).map((r) => r.error.code),
    [-32700, -32600, -32600, -32002, -32602],
  );
  assert.ok(replies[5].result);
  for (const reply of replies.slice(6, 10)) assert.ok(reply.error);
  assert.deepEqual(replies[10].result, {});
});

test('text and disabled clients have exactly the HTTP tool list and no resources', async (t) => {
  for (const [capabilities, enabled, mode] of [
    [{}, '1', 'text'],
    [caps, ' 0 ', 'disabled'],
  ]) {
    const [hello, list, resources] = await replay(
      t,
      [
        init(capabilities),
        ready,
        rpc(1, 'tools/list'),
        rpc(2, 'resources/list'),
      ],
      enabled,
    );
    assert.deepEqual(hello.result.capabilities, { tools: {} });
    assert.deepEqual(list.result.tools, require('./snapshot.json')[mode].tools);
    assert.equal(resources.error.code, -32601);
  }
});

test('only dynamic work falls through to the session layer', () => {
  const { discoveryReply } = require('./discovery.cjs');
  const snapshot = require('./snapshot.json');
  const previous = process.env.SES_MCP_APPS;
  try {
    process.env.SES_MCP_APPS = '1';
    for (const version of snapshot.protocolVersions) {
      assert.equal(
        discoveryReply(init(caps, version), caps, snapshot).result
          .protocolVersion,
        version,
      );
    }
    for (const message of [
      rpc(1, 'resources/read', { uri: 'ses://document-preview/1/old' }),
      rpc(2, 'tools/call', { name: 'list_documents' }),
      rpc(3, 'unknown'),
    ])
      assert.equal(discoveryReply(message, caps, snapshot), undefined);
    const unsupported = {
      extensions: {
        'io.modelcontextprotocol/ui': { mimeTypes: ['text/html'] },
      },
    };
    assert.equal(
      discoveryReply(
        rpc(4, 'resources/read', { uri: 'ui://ses/document-view' }),
        unsupported,
        snapshot,
      ).error.code,
      -32601,
    );
  } finally {
    if (previous === undefined) delete process.env.SES_MCP_APPS;
    else process.env.SES_MCP_APPS = previous;
  }
});

test('many large static replies survive backpressure and EOF in order', async (t) => {
  const messages = Array.from({ length: 24 }, (_, id) =>
    rpc(id + 1, 'resources/read', { uri: 'ui://ses/document-view' }),
  );
  const replies = await replay(t, [init(), ready, ...messages]);
  assert.deepEqual(
    replies.map((r) => r.id),
    Array.from({ length: 25 }, (_, i) => i),
  );
});

test('only verified UI clients discover local app-only startup and malformed calls never probe', async (t) => {
  for (const name of ['codex-mcp-client', 'antigravity-client', 'WorkBuddy']) {
    const hello = init();
    hello.params.clientInfo.name = name;
    const [, list, resource, ...invalid] = await replay(t, [
      hello,
      ready,
      rpc(1, 'tools/list'),
      rpc(2, 'resources/read', { uri: 'ses://launcher' }),
      ...[
        { name: 'start_ses', arguments: { cmd: 'ignored' } },
        { name: 'create_document', arguments: {} },
        { name: 'create_document', arguments: { titleCn: ' ' } },
        { name: 'open_document_view', arguments: { documentId: 0 } },
        { name: 'export_document', arguments: { documentId: 1, format: 'no' } },
        { name: 'list_documents', _meta: 1 },
        { name: 'get_node', arguments: { documentId: 1 } },
        {
          name: 'apply_operations',
          arguments: {
            documentId: 1,
            baseRevision: 0,
            operations: [{ op: 'delete' }],
          },
        },
        { name: 'start_ses', params: 'wrong' },
        {
          name: 'apply_operations',
          arguments: { documentId: 1, baseRevision: 0, operations: [{}] },
        },
      ].map((p, i) => rpc(10 + i, 'tools/call', p)),
    ]);
    const tools = list.result.tools;
    if (name === 'WorkBuddy') {
      assert.ok(resource.error);
    } else {
      const local = tools.pop();
      assert.equal(local.name, 'start_ses');
      assert.deepEqual(local._meta.ui.visibility, ['app']);
      assert.deepEqual(JSON.parse(resource.result.contents[0].text), {
        version: 1,
        tool: 'start_ses',
      });
    }
    assert.deepEqual(tools, require('./snapshot.json').ui.tools);
    assert.equal(invalid.length, 10);
    assert.ok(invalid.every((v) => v.error));
  }
});

test('validation follows nested schema constraints before considering startup', () => {
  const { validCall } = require('./discovery.cjs');
  const tool = require('./snapshot.json').ui.tools.find(
    (t) => t.name === 'update_document_metadata',
  );
  const valid = (meta) =>
    validCall(
      rpc(1, 'tools/call', {
        name: tool.name,
        arguments: { documentId: 1, baseRevision: 0, meta },
      }),
      tool,
    );
  assert.equal(valid({}), false);
  assert.equal(valid({ titleCn: '标准' }), true);
});

test('invalid template requests cause neither network activity nor startup', async (t) => {
  const invalid = [
    ['get_template', { templateId: 1, nodeId: 'n', container: 'foreword' }],
    ['get_template', { templateId: '  ' }],
    ['create_document', { titleCn: '标题', templateId: ' ' }],
    ['apply_template', { documentId: 1, baseRevision: 0, templateId: ' ' }],
    ['create_template', { name: '', baseType: 'group' }],
    ['update_template', { name: '  ', templateId: 1, baseRevision: 0 }],
    ['create_template', { name: 'n' }],
    ['create_template', { name: 'n', fromTemplateId: ' ' }],
    [
      'create_template',
      { name: 'n', baseType: 'group', operations: [{ op: 'delete' }] },
    ],
  ];
  const [, ...replies] = await replay(t, [
    init(),
    ready,
    ...invalid.map(([name, args], id) =>
      rpc(id + 1, 'tools/call', { name, arguments: args }),
    ),
  ]);
  assert.equal(replies.length, invalid.length);
  assert.ok(replies.every((r) => r.error?.code === -32602));
});

test('template lookup accepts optional location and creation accepts optional operations', () => {
  const { validCall } = require('./discovery.cjs');
  const { tools } = require('./snapshot.json').ui;
  for (const [name, args] of [
    ['get_template', { templateId: 'builtin:group' }],
    ['get_template', { templateId: 1, nodeId: 'n' }],
    ['get_template', { templateId: 1, container: 'foreword' }],
    ['create_template', { name: '模板', baseType: 'group' }],
    ['create_template', { name: '模板', fromDocumentId: 1 }],
    [
      'create_template',
      {
        name: '模板',
        fromTemplateId: 'builtin:group',
        operations: [{ op: 'delete', nodeId: 'n' }],
      },
    ],
  ]) {
    assert.equal(
      validCall(
        rpc(1, 'tools/call', { name, arguments: args }),
        tools.find((t) => t.name === name),
      ),
      true,
    );
  }
});
