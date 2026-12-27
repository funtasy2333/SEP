'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const { createInterface } = require('node:readline');
const snapshot = require('./snapshot.json');

function fixture(t) {
  const root = fs.mkdtempSync(join(tmpdir(), 'ses 启动 & '));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(join(root, '.ses-run'));
  return root;
}
function host(t, root) {
  const child = spawn(
    process.execPath,
    ['--require', './mock.cjs', 'scripts/ses-mcp.cjs'],
    { cwd: root, timeout: 8000, env: { ...process.env, SES_MCP_APPS: '1' } },
  );
  const closed = once(child, 'close');
  t.after(() => child.kill());
  const lines = createInterface({ input: child.stdout })[
    Symbol.asyncIterator
  ]();
  const send = (id, method, params) =>
    child.stdin.write(
      JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n',
    );
  const read = async () => JSON.parse((await lines.next()).value);
  send(0, 'initialize', {
    clientInfo: { name: 'antigravity-client', version: '1' },
    protocolVersion: '2025-06-18',
    capabilities: snapshot.ui.capabilities,
  });
  send(undefined, 'notifications/initialized');
  return {
    send,
    read,
    async close() {
      child.stdin.end();
      assert.equal((await closed)[0], 0);
      assert.equal((await lines.next()).done, true);
    },
  };
}
test('concurrent hosts start once and a cancelled caller never writes', async (t) => {
  const root = fixture(t);
  fs.mkdirSync(join(root, 'scripts/mcp'), { recursive: true });
  for (const name of [
    '../ses-mcp.cjs',
    'discovery.cjs',
    'snapshot.json',
    'start.cjs',
    'upstream.cjs',
  ]) {
    fs.copyFileSync(join(__dirname, name), join(root, 'scripts/mcp', name));
  }
  fs.writeFileSync(
    join(root, 'scripts/ses-local.sh'),
    `set -eu
 test "$1" = start
 echo child >> events
 if [ "$SES_NO_OPEN" != 1 ]; then echo browser >> events; fi
 if [ "$SES_NO_SHORTCUT" != 1 ]; then echo shortcut >> events; fi
 test "$SES_NO_PAUSE" = 1
 echo log-only
 sleep 0.4
 printf '31a41dc6-baf9-40bc-833f-14a62f7037ac' > .ses-run/mcp-instance`,
  );
  fs.writeFileSync(
    join(root, 'scripts/ses-windows.ps1'),
    `
 if ($args[0] -ne "start" -or $env:SES_NO_PAUSE -ne "1") { exit 1 }
 Add-Content events child -Encoding ASCII
 if ($env:SES_NO_OPEN -ne "1") { Add-Content events browser -Encoding ASCII }
 if ($env:SES_NO_SHORTCUT -ne "1") { Add-Content events shortcut -Encoding ASCII }
 Write-Output 'log-only'
 Start-Sleep -Milliseconds 400
 Set-Content .ses-run/mcp-instance '31a41dc6-baf9-40bc-833f-14a62f7037ac' -Encoding ASCII -NoNewline`,
  );
  fs.writeFileSync(
    join(root, 'mock.cjs'),
    `
 const fs=require('node:fs');
 global.fetch=async(url,opts)=>{
 const file='.ses-run/mcp-instance';
 if(!fs.existsSync(file)||url.includes('[::1]'))throw Object.assign(Error(),{cause:{code:'ECONNREFUSED'}});
 const info={...${JSON.stringify(snapshot.serverInfo)},runId:fs.readFileSync(file,'utf8'),snapshotVersion:1,portable:true,appsEnabled:true};
 if(opts.method==='DELETE')return new Response(null,{status:202});
 if(!opts.body)return url.endsWith('/instance')?Response.json(info):new Response('<title>SES标准化文件编辑系统</title>',{headers:{'content-type':'text/html'}});
 const {method,id,params}=JSON.parse(opts.body);
 if(method==='notifications/initialized')return new Response(null,{status:202});
 if(method==='initialize')return Response.json({jsonrpc:'2.0',id,result:{serverInfo:${JSON.stringify(snapshot.serverInfo)},capabilities:${JSON.stringify(snapshot.ui.capabilities)},protocolVersion:params.protocolVersion}},{headers:{'mcp-session-id':'abc'}});
 fs.appendFileSync('events',String(id)+'\\n');
 return Response.json({jsonrpc:'2.0',id,result:{content:[{type:'text',text:'original'}],structuredContent:{id}}});
 };`,
  );
  const a = host(t, root),
    b = host(t, root);
  await Promise.all([a.read(), b.read()]);
  a.send(9, 'tools/call', {
    name: 'read_view_session',
    arguments: { documentId: 1, uid: 'history' },
  });
  const offline = await a.read();
  assert.equal(JSON.parse(offline.result.content[0].text).code, 'ses-offline');
  assert.equal(fs.existsSync(join(root, 'events')), false);
  a.send(10, 'tools/call', {
    name: 'read_document_preview',
    arguments: { documentId: 1, uid: 'history' },
  });
  assert.equal(
    JSON.parse((await a.read()).result.content[0].text).code,
    'ses-offline',
  );
  a.send(11, 'resources/read', { uri: 'ses://status/1/history' });
  assert.equal((await a.read()).error.data.code, 'ses-offline');
  assert.equal(fs.existsSync(join(root, 'events')), false);
  const call = {
    name: 'create_document',
    arguments: { titleCn: '标准', standardType: 'national' },
  };
  a.send(1, 'tools/call', call);
  a.send(2, 'tools/call', call);
  b.send(3, 'tools/call', call);
  a.send(4, 'tools/call', call);
  a.send(undefined, 'notifications/cancelled', { requestId: 1 });
  const replies = await Promise.all([a.read(), b.read(), a.read()]);
  const events = () =>
    fs.existsSync(join(root, 'events'))
      ? fs.readFileSync(join(root, 'events'), 'utf8').trim().split(/\r?\n/)
      : [];
  const count = (x) => events().filter((v) => v === x).length;
  assert.equal(count('child'), 1);
  assert.equal(count('browser'), 0);
  assert.equal(count('shortcut'), 0);
  assert.equal(count('1'), 0);
  assert.deepEqual(offline.result._meta.launcher, {
    version: 1,
    tool: 'start_ses',
  });
  assert.equal(
    replies.filter((r) => r.result.content[1]?.text === '已自动在后台启动 SES')
      .length,
    1,
  );
  for (const r of replies) {
    assert.equal(r.result.content[0].text, 'original');
    assert.equal(r.result.structuredContent.id, r.id);
    assert.equal(count(String(r.id)), 1);
  }
  fs.unlinkSync(join(root, '.ses-run/mcp-instance'));
  b.send(5, 'tools/call', { name: 'start_ses', arguments: {} });
  assert.equal((await b.read()).result.content[0].text, '已自动在后台启动 SES');
  assert.equal(count('child'), 2);
  assert.equal(count('5'), 0);
  await Promise.all([a.close(), b.close()]);
});
test('waits for manual launch, refuses conflicts, times out and recovers dead owners', async (t) => {
  const { createStarter } = require('./start.cjs');
  const root = fixture(t),
    run = join(root, '.ses-run'),
    lock = join(run, 'mcp-start.lock');
  let now = 0,
    state = 'foreign',
    starts = 0;
  const starter = createStarter({
    root,
    probe: async () => state,
    now: () => now,
    sleep: async () => {
      now += 1000;
    },
    launch: () => {
      starts++;
      return Promise.resolve(0);
    },
  });
  const ensure = (mode = 'portable') =>
    starter(mode, new AbortController().signal);
  for (state of ['foreign', 'incompatible'])
    await assert.rejects(ensure(), { code: 'ses-' + state });
  fs.mkdirSync(join(run, 'start.lock'));
  state = 'foreign';
  const manual = createStarter({
    root,
    probe: async () => state,
    sleep: async () => {
      fs.rmdirSync(join(run, 'start.lock'));
      state = 'ready';
    },
    launch: () => {
      throw Error('manual start');
    },
  });
  assert.deepEqual(await manual('source', new AbortController().signal), {
    started: false,
  });
  assert.equal(starts, 0);
  if (process.platform === 'win32')
    fs.writeFileSync(join(run, 'launcher.lock'), '');
  state = 'offline';
  fs.mkdirSync(lock);
  fs.writeFileSync(
    join(lock, '2147483647-123-31a41dc6-baf9-40bc-833f-14a62f7037ac'),
    '',
  );
  for (const [mode, ms] of [
    ['portable', 60000],
    ['source', 300000],
  ]) {
    now = 0;
    await assert.rejects(ensure(mode), { code: 'ses-timeout' });
    assert.equal(now, ms);
    assert.equal(fs.existsSync(lock), false);
  }
  assert.equal(starts, 2);
});

test('cancellation after spawn keeps the election until script success, including for other hosts', async (t) => {
  const { createStarter } = require('./start.cjs');
  const root = fixture(t);
  let state = 'offline',
    spawns = 0,
    finish,
    spawned;
  const launching = new Promise((resolve) => {
    spawned = resolve;
  });
  const config = {
    root,
    probe: async () => state,
    launch: () => {
      spawns++;
      spawned();
      return new Promise((resolve) => {
        finish = resolve;
      });
    },
    sleep: () => new Promise((resolve) => setTimeout(resolve, 5)),
  };
  const ensure = createStarter(config),
    controller = new AbortController();
  const first = ensure('portable', controller.signal);
  const cancelled = assert.rejects(first, { name: 'AbortError' });
  await launching;
  controller.abort();
  let ready = 0;
  const peer = createStarter(config);
  const calls = [peer, ensure].map((f) =>
    f('portable', new AbortController().signal).then(() => ready++),
  );
  await new Promise((resolve) => setTimeout(resolve, 25));
  state = 'ready';
  await new Promise((resolve) => setTimeout(resolve, 25));
  const before = ready;
  finish(0);
  await Promise.all([...calls, cancelled]);
  assert.equal(before, 0);
  assert.equal(spawns, 1);
  assert.equal(ready, 2);
});
test('Windows startup uses system PowerShell with a fixed file and action', () => {
  const { command } = require('./start.cjs');
  const [file, args] = command('win32');
  assert.match(file, /\\System32\\WindowsPowerShell\\v1.0\\powershell.exe$/i);
  assert.deepEqual(args.slice(-3), [
    '-File',
    'scripts\\ses-windows.ps1',
    'start',
  ]);
  assert.ok(args.includes('-NonInteractive'));
});

test('entry uses bundled node from another cwd and ignores caller arguments', async (t) => {
  const root = fixture(t);
  const windows = process.platform === 'win32';
  const file = windows ? 'ses-mcp.cmd' : 'ses-mcp.command';
  fs.copyFileSync(join(__dirname, '../..', file), join(root, file));
  fs.mkdirSync(join(root, '.ses-runtime'));
  fs.mkdirSync(join(root, 'scripts'));
  if (windows)
    fs.copyFileSync(process.execPath, join(root, '.ses-runtime/node.exe'));
  else
    fs.writeFileSync(
      join(root, '.ses-runtime/node'),
      '#!/bin/bash\nexport BUNDLED_NODE=1\nexec "$TEST_NODE" "$@"\n',
      { mode: 0o755 },
    );
  fs.writeFileSync(
    join(root, 'scripts/ses-mcp.cjs'),
    'console.log(JSON.stringify([process.env.BUNDLED_NODE||process.execPath,...process.argv.slice(2)]))',
  );
  const opts = {
    cwd: tmpdir(),
    timeout: 8000,
    windowsHide: true,
    env: { ...process.env, SES_TEST_ROOT: root, TEST_NODE: process.execPath },
  };
  const child = windows
    ? spawn(
        process.env.ComSpec,
        ['/d', '/v:off', '/s', '/c', '""%SES_TEST_ROOT%\\ses-mcp.cmd" extra"'],
        { ...opts, windowsVerbatimArguments: true },
      )
    : spawn(join(root, file), ['extra'], opts);
  let data = '';
  child.stdout.on('data', (chunk) => (data += chunk));
  assert.equal((await once(child, 'close'))[0], 0);
  assert.deepEqual(JSON.parse(data), [
    windows ? fs.realpathSync(join(root, '.ses-runtime/node.exe')) : '1',
  ]);
});

test('a failed final check suppresses ready and allows a clean retry', async (t) => {
  const { createStarter } = require('./start.cjs');
  const root = fixture(t);
  let state = 'offline';
  const ensure = createStarter({
    root,
    probe: async () => state,
    sleep: async () => {},
    launch: async () => {
      state = 'ready';
      return 1;
    },
  });
  await assert.rejects(ensure('portable', new AbortController().signal), {
    code: 'ses-start-failed',
  });
  assert.deepEqual(await ensure('portable', new AbortController().signal), {
    started: false,
  });
});

test('owner publication failure releases only the empty directory created by this attempt', async (t) => {
  const { createStarter } = require('./start.cjs');
  const root = fixture(t),
    lock = join(root, '.ses-run/mcp-start.lock');
  let state = 'offline',
    now = 0;
  const ensure = createStarter({
    root,
    probe: async () => state,
    launch: async () => {
      state = 'ready';
      return 0;
    },
    now: () => now,
    sleep: async () => {
      now += 1000;
    },
  });
  const call = () => ensure('portable', new AbortController().signal);
  const ioError = Object.assign(Error('write failed'), { code: 'ENOSPC' });
  const mock = t.mock.method(fs, 'writeFileSync', () => {
    throw ioError;
  });
  await assert.rejects(call(), ioError);
  mock.mock.restore();
  assert.equal(fs.existsSync(lock), false);
  assert.deepEqual(await call(), { started: true });
  state = 'offline';
  fs.mkdirSync(lock);
  fs.writeFileSync(join(lock, 'unknown'), 'preserve');
  await assert.rejects(call(), { code: 'ses-timeout' });
  assert.equal(fs.readFileSync(join(lock, 'unknown'), 'utf8'), 'preserve');
});
