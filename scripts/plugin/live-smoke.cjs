'use strict';

// Run against an already started release in an unrelated directory. A snapshot
// alone can answer initialize and tools/list, so require a real read-only call.
const assert = require('node:assert/strict');
const { execFileSync, spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { once } = require('node:events');
const { createInterface } = require('node:readline');

async function smoke(tmp) {
  const expected = fs.realpathSync(process.argv[2]);
  const repo = path.resolve(__dirname, '../..');
  const win = process.platform === 'win32';
  const python = win ? 'python' : 'python3';
  const target = win ? 'workbuddy' : 'codex';
  execFileSync(python, ['scripts/package-plugin.py', '--skip-sync-check', '--target', target, '--output', tmp],
    { cwd: repo, stdio: 'inherit' });
  const archive = fs.readdirSync(tmp).find(name => name.endsWith('.zip'));
  execFileSync(python, ['-m', 'zipfile', '-e', archive, '.'], { cwd: tmp });
  const plugin = path.join(tmp, 'ses-standard-expert');
  const env = { ...process.env, SES_PLUGIN_CONFIG: path.join(tmp, 'absent.json') };
  delete env.SES_HOME;
  await checkBridge(plugin, tmp, env, expected, path.join(os.homedir(), '.ses', 'last-install.json'));

  // An older SES has shortcuts but no user-level launch record. Create the
  // shortcuts using the actual release scripts, entirely inside a fresh profile.
  const home = path.join(tmp, 'legacy');
  Object.assign(env, {
    HOME: home, USERPROFILE: home, SES_NO_SHORTCUT: '0',
    SES_DESKTOP_DIR: path.join(home, 'Desktop'), SES_APPLICATIONS_DIR: path.join(home, 'Applications'),
    SES_START_MENU_DIR: path.join(home, 'Programs'), SES_STARTUP_DIR: path.join(home, 'Startup'),
  });
  if (win) delete env.PSModulePath;
  const command = win ? 'powershell.exe' : '/bin/bash';
  const flags = win ? ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File'] : [];
  const script = path.join(expected, win ? 'scripts/ses-desktop.ps1' : 'scripts/ses-desktop.sh');
  execFileSync(command, [...flags, script, 'create-shortcuts'], { cwd: tmp, env });
  await checkBridge(plugin, tmp, env, expected, win ? 'SES.lnk' : 'SES.app');
}

async function checkBridge(plugin, tmp, env, expected, source) {
  const win = process.platform === 'win32';
  const found = JSON.parse(execFileSync(process.execPath, [path.join(plugin, 'scripts/ses-locate.cjs'), '--json'],
    { cwd: tmp, env, encoding: 'utf8' }));
  assert.equal(fs.realpathSync(found.sesHome), expected);
  assert.equal(found.mode, 'portable');
  assert.equal(found.source, source);

  const config = require(path.join(plugin, win ? '.mcp.json' : '.codex-plugin/mcp.json')).mcpServers.ses;
  const args = config.args.map(arg => arg.replace('${CODEBUDDY_PLUGIN_ROOT}', () => plugin));
  const child = spawn(config.command, args, {
    cwd: win ? tmp : plugin, env: { ...env, SES_PLUGIN_ROOT: plugin },
    stdio: ['pipe', 'pipe', 'inherit'], timeout: 30000,
  });
  const closed = once(child, 'close');
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  function send(msg) { child.stdin.write(JSON.stringify({ jsonrpc: '2.0', ...msg }) + '\n'); }
  async function request(id, method, params) {
    send({ id, method, params });
    const line = await lines.next();
    assert.ok(!line.done, 'Bridge closed before ' + method);
    const reply = JSON.parse(line.value);
    assert.equal(reply.id, id);
    assert.ok(reply.result && !reply.result.isError, JSON.stringify(reply));
    return reply.result;
  }
  try {
    await request(1, 'initialize', { protocolVersion: '2025-06-18', capabilities: {},
      clientInfo: { name: 'ses-live-test', version: '1' } });
    send({ method: 'notifications/initialized' });
    const { tools } = await request(2, 'tools/list', {});
    assert.ok(tools.some(tool => tool.name === 'list_documents'));
    const listing = await request(3, 'tools/call', { name: 'list_documents', arguments: {} });
    assert.ok(Array.isArray(listing.structuredContent.documents));
    console.log('OK: ' + source + ', ' + tools.length + ' tools, list_documents succeeded');
  } finally {
    child.stdin.end();
    await closed;
  }
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'SES 插件 '));
smoke(tmp).finally(() => fs.rmSync(tmp, { recursive: true, force: true }));
