'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');

const PLUGIN_ROOT = path.resolve(__dirname, '../../plugins/ses-standard-expert');
const { locateSes } = require(path.join(PLUGIN_ROOT, 'scripts/ses-locate.cjs'));
const { resolveKnowledgeDirs, findKnowledge, initUserDir } = require(path.join(PLUGIN_ROOT, 'scripts/ses-knowledge.cjs'));
const { scanInstall } = require(path.join(PLUGIN_ROOT, 'scripts/ses-migrate-check.cjs'));
const BATCH_SCRIPT = path.join(PLUGIN_ROOT, 'scripts/ses-batch.cjs');
const MCP_BRIDGE_SCRIPT = path.join(PLUGIN_ROOT, 'scripts/ses-plugin-mcp.cjs');

function makeTempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function runCli(args) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [BATCH_SCRIPT, ...args], { stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '', err = '';
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (c) => { out += c; });
    child.stderr.on('data', (c) => { err += c; });
    child.on('close', (code) => resolve({ code, stdout: out, stderr: err }));
  });
}


function makeFakeSes(root, version = '0.4.2-preview') {
  const dir = path.join(root, 'My SES 安装 [测试]');
  fs.mkdirSync(path.join(dir, 'scripts'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'ses-build.json'), JSON.stringify({ version }), 'utf8');
  fs.writeFileSync(
    path.join(dir, 'scripts/ses-mcp.cjs'),
    `'use strict';\nconst readline = require('node:readline');\nconst rl = readline.createInterface({ input: process.stdin });\nrl.on('line', (line) => {\n  const m = JSON.parse(line);\n  if (m.method === 'initialize') process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: m.id, result: { protocolVersion: m.params.protocolVersion, serverInfo: { name: 'ses', version: '${version}' }, capabilities: { tools: {} } } }) + '\\n');\n  else if (m.method === 'tools/list') process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: m.id, result: { tools: [{ name: 'list_documents', inputSchema: { type: 'object' } }] } }) + '\\n');\n  else if (m.method === 'tools/call') process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: m.id, result: { content: [{ type: 'text', text: JSON.stringify({ ok: true, from: 'fake-ses' }) }] } }) + '\\n');\n});\n`,
    'utf8',
  );
  return dir;
}

test('ses-locate: supports spaces/CJK paths, config priority, missing & version mismatch', () => {
  const tmp = makeTempDir('ses-loc-');
  try {
    const valid = makeFakeSes(tmp, '0.4.2-preview');
    const oldSes = makeFakeSes(path.join(tmp, 'old'), '0.3.9');
    const invalidDir = path.join(tmp, 'invalid');
    fs.mkdirSync(invalidDir, { recursive: true });
    const cfgPath = path.join(tmp, 'plugin-config.json');
    fs.writeFileSync(cfgPath, JSON.stringify({ sesHome: valid }), 'utf8');

    // Config file lookup with spaces + CJK
    const fromCfg = locateSes({ env: { SES_PLUGIN_CONFIG: cfgPath }, homeDir: tmp, candidates: [] });
    assert.equal(fromCfg.ok, true);
    assert.equal(fromCfg.status, 'ok');
    assert.equal(fromCfg.sesHome, valid);

    // SES_HOME overrides config -> incompatible
    const incompat = locateSes({ env: { SES_HOME: oldSes, SES_PLUGIN_CONFIG: cfgPath }, homeDir: tmp, candidates: [] });
    assert.equal(incompat.ok, false);
    assert.equal(incompat.status, 'incompatible');

    // Missing directory
    const missing = locateSes({ env: { SES_HOME: path.join(tmp, 'nope') }, homeDir: tmp, candidates: [] });
    assert.equal(missing.ok, false);
    assert.equal(missing.status, 'missing');

    // Invalid directory (missing scripts/ses-mcp.cjs)
    const invalid = locateSes({ env: { SES_HOME: invalidDir }, homeDir: tmp, candidates: [] });
    assert.equal(invalid.ok, false);
    assert.equal(invalid.status, 'invalid');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('macOS: independent plugin reads SES.app, stale records, moved installs and explicit overrides', (t) => {
  const tmp = fs.realpathSync(makeTempDir('ses-standalone-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const pluginRoot = path.join(tmp, 'plugins', 'standalone');
  fs.cpSync(path.join(PLUGIN_ROOT, 'scripts'), path.join(pluginRoot, 'scripts'), { recursive: true });
  fs.copyFileSync(path.join(PLUGIN_ROOT, 'compatibility.json'), path.join(pluginRoot, 'compatibility.json'));
  const locator = require(path.join(pluginRoot, 'scripts/ses-locate.cjs'));
  const opts = { platform: 'darwin', homeDir: tmp, env: {} };
  const locate = () => locator.locateSes(opts);
  const original = makeFakeSes(path.join(tmp, 'PycharmProjects'), '0.5.0-preview');
  const moved = makeFakeSes(path.join(tmp, 'moved'));
  const record = path.join(tmp, '.ses/last-install.json');
  const config = path.join(tmp, '.ses/plugin-config.json');
  fs.mkdirSync(path.dirname(record));
  fs.writeFileSync(record, JSON.stringify({ sesHome: path.join(tmp, 'missing') }));
  const shortcut = folder => path.join(tmp, folder, 'SES.app/Contents/Resources/ses-root.txt');
  for (const folder of ['Desktop', 'Applications']) fs.mkdirSync(path.dirname(shortcut(folder)), { recursive: true });
  fs.writeFileSync(shortcut('Desktop'), moved);
  fs.writeFileSync(shortcut('Applications'), '\uFEFF' + original + '\r\n');
  assert.equal(locate().sesHome, original);
  assert.equal(locate().source, 'SES.app');
  fs.writeFileSync(shortcut('Applications'), '../relative');
  assert.equal(locate().sesHome, moved);
  fs.writeFileSync(shortcut('Applications'), original);
  fs.writeFileSync(record, JSON.stringify({ sesHome: moved }));
  assert.equal(locate().sesHome, moved);
  assert.equal(locate().source, record);
  fs.writeFileSync(config, JSON.stringify({ sesHome: original }));
  assert.equal(locate().sesHome, original);
  opts.env.SES_HOME = path.join(tmp, 'explicit-missing');
  assert.equal(locate().status, 'missing');
});

test('marketplace copies never shadow the installed SES, even under a custom CODEX_HOME', (t) => {
  const tmp = makeTempDir('ses-marketplace-');
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const env = { CODEX_HOME: path.join(tmp, 'custom codex') };
  const real = makeFakeSes(tmp);
  fs.renameSync(real, path.join(tmp, 'SES'));
  const expected = path.join(tmp, 'SES');
  const record = path.join(tmp, '.ses/last-install.json');
  fs.mkdirSync(path.dirname(record));
  for (const base of [path.join(tmp, '.codex/.tmp/marketplaces'), path.join(env.CODEX_HOME, 'marketplaces'),
                      path.join(tmp, '.codex/plugins/cache'), path.join(tmp, '.workbuddy/plugins/marketplaces')]) {
    const cached = makeFakeSes(base);
    fs.mkdirSync(path.join(cached, 'packages/server/node_modules'), { recursive: true });
    const opts = { env, homeDir: tmp, platform: 'darwin', pluginRoot: path.join(cached, 'plugins/ses-standard-expert-codex') };
    fs.writeFileSync(record, JSON.stringify({ sesHome: cached }));
    assert.equal(locateSes(opts).sesHome, expected);
    assert.equal(locateSes({ ...opts, env: { SES_HOME: cached } }).sesHome, cached);
  }
  const checkout = makeFakeSes(path.join(tmp, 'fresh clone'));
  const pluginRoot = path.join(checkout, 'plugins/ses-standard-expert');
  const opts = { env, homeDir: tmp, platform: 'darwin', pluginRoot };
  assert.equal(locateSes(opts).sesHome, expected);
  fs.mkdirSync(path.join(checkout, '.ses-run'));
  fs.writeFileSync(path.join(checkout, '.ses-run/mcp-instance'), 'test');
  assert.equal(locateSes(opts).sesHome, checkout);
});

test('Windows: last successful launch follows a moved installation, manual paths take priority', (t) => {
  const tmp = makeTempDir('ses-move-');
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const old = makeFakeSes(tmp);
  fs.mkdirSync(path.join(old, 'packages/server/node_modules'), { recursive: true });
  const moved = makeFakeSes(path.join(tmp, 'nested folder'), '0.5.0-preview');
  const profile = path.join(tmp, '.ses');
  fs.mkdirSync(profile);
  const hint = path.join(profile, 'last-install.json');
  const config = path.join(profile, 'plugin-config.json');
  // Use a valid source checkout as the lower-priority fallback on every OS.
  const opts = { platform: 'win32', homeDir: tmp, env: {}, pluginRoot: path.join(old, 'plugins', 'test') };
  assert.equal(locateSes(opts).sesHome, old);
  for (const invalid of ['{', '{"sesHome":"relative"}', JSON.stringify({ sesHome: path.join(tmp, 'removed') })]) {
    fs.writeFileSync(hint, invalid);
    assert.equal(locateSes(opts).sesHome, old);
  }
  const nodePath = path.join(moved, '.ses-runtime', 'node.exe');
  fs.mkdirSync(path.dirname(nodePath));
  fs.writeFileSync(nodePath, '');
  fs.writeFileSync(hint, JSON.stringify({ sesHome: moved }));
  const detected = locateSes(opts);
  assert.equal(detected.sesHome, moved);
  assert.equal(detected.mode, 'portable');
  assert.equal(detected.nodePath, nodePath);
  assert.equal(detected.mcpScript, path.join(moved, 'scripts', 'ses-mcp.cjs'));
  fs.writeFileSync(config, JSON.stringify({ sesHome: old }));
  assert.equal(locateSes(opts).sesHome, old);
  assert.equal(locateSes({ ...opts, env: { SES_HOME: moved } }).sesHome, moved);
  fs.writeFileSync(config, JSON.stringify({ sesHome: path.join(tmp, 'bad') }));
  assert.equal(locateSes(opts).status, 'missing');
});

function buildWindowsLnk({
  targetPath = '',
  envTargetPath = '',
  name = '',
  relativePath = '',
  workingDirectory = '',
  arguments: args = '',
  iconLocation = '',
  unicodeLinkInfo = false,
  includeIdList = true,
}) {
  let flags = 0x80; // IsUnicode
  const parts = [];
  if (includeIdList) {
    flags |= 0x01;
    // Minimal IDList: 2-byte size (2) + 2-byte terminator (0x0000)
    const idList = Buffer.alloc(4);
    idList.writeUInt16LE(2, 0);
    parts.push(idList);
  }
  if (targetPath) {
    flags |= 0x02; // HasLinkInfo
    const headerSize = unicodeLinkInfo ? 36 : 28;
    const volumeId = Buffer.alloc(17);
    volumeId.writeUInt32LE(17, 0);
    volumeId.writeUInt32LE(3, 4); // DRIVE_FIXED
    volumeId.writeUInt32LE(16, 12); // VolumeLabelOffset -> empty NUL
    const localAnsi = Buffer.from(targetPath + '\0', 'latin1');
    const suffixAnsi = Buffer.from('\0', 'latin1');
    const localUni = unicodeLinkInfo ? Buffer.from(targetPath + '\0', 'utf16le') : Buffer.alloc(0);
    const suffixUni = unicodeLinkInfo ? Buffer.from('\0', 'utf16le') : Buffer.alloc(0);
    const totalSize = headerSize + volumeId.length + localAnsi.length + suffixAnsi.length + localUni.length + suffixUni.length;
    const info = Buffer.alloc(headerSize);
    info.writeUInt32LE(totalSize, 0);
    info.writeUInt32LE(headerSize, 4);
    info.writeUInt32LE(0x01, 8); // VolumeIDAndLocalBasePath
    info.writeUInt32LE(headerSize, 12); // VolumeIDOffset
    info.writeUInt32LE(headerSize + volumeId.length, 16); // LocalBasePathOffset
    info.writeUInt32LE(0, 20); // CommonNetworkRelativeLinkOffset
    info.writeUInt32LE(headerSize + volumeId.length + localAnsi.length, 24); // CommonPathSuffixOffset
    if (unicodeLinkInfo) {
      info.writeUInt32LE(headerSize + volumeId.length + localAnsi.length + suffixAnsi.length, 28);
      info.writeUInt32LE(headerSize + volumeId.length + localAnsi.length + suffixAnsi.length + localUni.length, 32);
    }
    parts.push(info, volumeId, localAnsi, suffixAnsi, localUni, suffixUni);
  }
  const addString = (flag, value) => {
    if (!value) return;
    flags |= flag;
    const data = Buffer.from(value, 'utf16le');
    const len = Buffer.alloc(2);
    len.writeUInt16LE(value.length, 0);
    parts.push(len, data);
  };
  addString(0x04, name);
  addString(0x08, relativePath);
  addString(0x10, workingDirectory);
  addString(0x20, args);
  addString(0x40, iconLocation);
  if (envTargetPath) {
    flags |= 0x200; // HasExpString
    const block = Buffer.alloc(788);
    block.writeUInt32LE(788, 0);
    block.writeUInt32LE(0xa0000001, 4);
    Buffer.from(envTargetPath, 'latin1').copy(block, 8, 0, 259);
    Buffer.from(envTargetPath, 'utf16le').copy(block, 268, 0, 518);
    parts.push(block);
  }
  parts.push(Buffer.alloc(4)); // TerminalBlock

  const header = Buffer.alloc(76);
  header.writeUInt32LE(0x4c, 0);
  Buffer.from('0114020000000000c000000000000046', 'hex').copy(header, 4);
  header.writeUInt32LE(flags, 20);
  return Buffer.concat([header, ...parts]);
}

test('Windows: SES.lnk reader handles Unicode paths, brackets, startup args and rejects untrusted shortcuts', (t) => {
  const { defaultCandidates } = require(path.join(PLUGIN_ROOT, 'scripts/ses-locate.cjs'));
  const tmp = makeTempDir('SES 插件 ');
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const programs = path.join(tmp, 'Programs');
  const desktop = path.join(tmp, 'Desktop');
  const startup = path.join(tmp, 'Startup');
  for (const dir of [programs, desktop, startup]) fs.mkdirSync(dir, { recursive: true });

  const root = 'D:\\a\\_temp\\SES [preview] 中文 path\\SES';
  const launcher = `${root}\\scripts\\ses-windows.ps1`;
  const psExe = 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe';
  const env = {
    SystemRoot: 'C:\\Windows',
    SES_START_MENU_DIR: programs,
    SES_DESKTOP_DIR: desktop,
    SES_STARTUP_DIR: startup,
  };

  // 1. Standard Start Menu shortcut (ANSI LinkInfo + UTF-16LE StringData with CJK & brackets)
  fs.writeFileSync(path.join(programs, 'SES.lnk'), buildWindowsLnk({
    targetPath: psExe,
    name: 'SES 标准化文件编辑系统',
    workingDirectory: root,
    arguments: `-NoLogo -NoProfile -ExecutionPolicy Bypass -File "${launcher}" start -GuiError`,
    iconLocation: `${root}\\scripts\\ses.ico`,
  }));
  assert.equal(defaultCandidates({ platform: 'win32', env, homeDir: tmp })[0], root);

  // 2. Startup shortcut using EnvironmentVariableDataBlock (%SystemRoot%) without LinkInfo
  fs.rmSync(path.join(programs, 'SES.lnk'));
  fs.writeFileSync(path.join(startup, 'SES.lnk'), buildWindowsLnk({
    envTargetPath: '%SystemRoot%\\System32\\WindowsPowerShell\\v1.0\\powershell.exe',
    workingDirectory: root,
    arguments: `-NoLogo -NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File "${launcher}" start -NoOpen`,
  }));
  assert.equal(defaultCandidates({ platform: 'win32', env, homeDir: tmp })[0], root);

  // 3. Unicode LinkInfo with different casing in SystemRoot
  fs.rmSync(path.join(startup, 'SES.lnk'));
  fs.writeFileSync(path.join(desktop, 'SES.lnk'), buildWindowsLnk({
    targetPath: 'C:\\WINDOWS\\system32\\WindowsPowerShell\\v1.0\\powershell.exe',
    unicodeLinkInfo: true,
    workingDirectory: root,
    arguments: `-File "${launcher}" start`,
  }));
  assert.equal(defaultCandidates({ platform: 'win32', env, homeDir: tmp })[0], root);

  // 4. Reject untrusted/mismatched/malformed shortcuts
  const badShortcuts = [
    buildWindowsLnk({ targetPath: 'C:\\Windows\\System32\\cmd.exe', workingDirectory: root, arguments: `-File "${launcher}" start` }),
    buildWindowsLnk({ targetPath: psExe, workingDirectory: root, arguments: `-File "D:\\other\\scripts\\ses-windows.ps1" start` }),
    buildWindowsLnk({ targetPath: psExe, workingDirectory: root, arguments: `-File "${launcher}" stop` }),
    buildWindowsLnk({ targetPath: psExe, workingDirectory: '\\\\server\\share\\SES', arguments: '-File "\\\\server\\share\\SES\\scripts\\ses-windows.ps1" start' }),
    Buffer.from('not-a-valid-lnk-file'),
  ];
  for (const bad of badShortcuts) {
    fs.writeFileSync(path.join(desktop, 'SES.lnk'), bad);
    assert.ok(!defaultCandidates({ platform: 'win32', env, homeDir: tmp }).includes(root));
  }
});

test('WorkBuddy: explicit configuration and tools/call from the root .mcp.json', (t) => {
  const tmp = makeTempDir('ses-workbuddy-');
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const sesHome = makeFakeSes(tmp, '0.5.0-preview');
  const config = path.join(tmp, '.ses', 'plugin-config.json');
  const env = { ...process.env, SES_PLUGIN_CONFIG: config };
  delete env.SES_HOME;
  const bind = home => spawnSync(process.execPath, ['scripts/ses-locate.cjs', '--set-home', home], {
    cwd: PLUGIN_ROOT, env, encoding: 'utf8',
  });
  const first = bind(sesHome);
  assert.equal(first.status, 0, first.stderr);
  assert.equal(JSON.parse(fs.readFileSync(config)).sesHome, sesHome);
  fs.writeFileSync(config, '\uFEFF{"knowledgeDir":"D:/knowledge"}');
  assert.equal(bind(sesHome).status, 0);
  const saved = fs.readFileSync(config, 'utf8');
  assert.deepEqual(JSON.parse(saved), { knowledgeDir: 'D:/knowledge', sesHome });
  assert.equal(bind(path.join(tmp, 'missing')).status, 1);
  assert.equal(fs.readFileSync(config, 'utf8'), saved);

  const { mcpServers } = JSON.parse(fs.readFileSync(path.join(PLUGIN_ROOT, '.mcp.json')));
  assert.deepEqual(Object.keys(mcpServers), ['ses']);
  const { command, args, env: serverEnv } = mcpServers.ses;
  assert.equal(command, 'node');
  const expand = arg => arg.replace('${CODEBUDDY_PLUGIN_ROOT}', PLUGIN_ROOT);
  assert.equal(expand(serverEnv.SES_PLUGIN_ROOT), PLUGIN_ROOT);
  const input = [
    { id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'workbuddy', version: '1' } } },
    { method: 'notifications/initialized' },
    { id: 2, method: 'tools/call', params: { name: 'list_documents', arguments: {} } },
  ].map(msg => JSON.stringify({ jsonrpc: '2.0', ...msg })).join('\n') + '\n';
  const run = spawnSync(command, args.map(expand), {
    cwd: tmp, env: { ...env, SES_PLUGIN_ROOT: expand(serverEnv.SES_PLUGIN_ROOT) },
    input, encoding: 'utf8', timeout: 5000,
  });
  assert.equal(run.status, 0, run.stderr);
  const replies = run.stdout.trim().split('\n').map(line => JSON.parse(line));
  assert.deepEqual(JSON.parse(replies[1].result.content[0].text), { ok: true, from: 'fake-ses' });

  fs.writeFileSync(config, '{');
  assert.equal(bind(sesHome).status, 1);
  assert.equal(fs.readFileSync(config, 'utf8'), '{');
});

test('ses-plugin-mcp: offline discovery without SES, structured 503 on call, delegates when compatible', async () => {
  const tmp = makeTempDir('ses-bridge-');
  try {
    // 1. Missing SES -> offline discovery succeeds, business call returns 503 ses-not-found
    const replyLines = await new Promise((resolve, reject) => {
      const child = spawn(process.execPath, [MCP_BRIDGE_SCRIPT], {
        env: { ...process.env, SES_HOME: path.join(tmp, 'missing-ses'), SES_PLUGIN_CONFIG: path.join(tmp, 'none.json') },
        stdio: ['pipe', 'pipe', 'pipe'],
      });
      let out = '';
      child.stdout.setEncoding('utf8');
      child.stdout.on('data', (c) => { out += c; });
      child.on('error', reject);
      child.on('close', () => resolve(out.trim().split('\n').map((l) => JSON.parse(l))));
      const msgs = [
        { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: { extensions: { 'io.modelcontextprotocol/ui': { mimeTypes: ['text/html;profile=mcp-app'] } } }, clientInfo: { name: 'test-client', version: '1.0' } } },
        { jsonrpc: '2.0', method: 'notifications/initialized' },
        { jsonrpc: '2.0', id: 2, method: 'tools/list' },
        { jsonrpc: '2.0', id: 3, method: 'resources/read', params: { uri: 'ui://ses/document-view' } },
        { jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'list_documents', arguments: {} } },
      ];
      child.stdin.end(msgs.map((m) => JSON.stringify(m)).join('\n') + '\n');
    });

    assert.equal(replyLines.length, 4);
    assert.equal(replyLines[0].result.serverInfo.name, 'ses');
    assert.ok(replyLines[1].result.tools.some((t) => t.name === 'open_document_view'));
    assert.equal(replyLines[2].result.contents[0].uri, 'ui://ses/document-view');
    assert.equal(replyLines[3].result.isError, true);
    const errBody = JSON.parse(replyLines[3].result.content[0].text);
    assert.equal(errBody.status, 503);
    assert.equal(errBody.code, 'ses-not-found');

    // 2. Compatible fake SES -> delegates cleanly
    const fakeSes = makeFakeSes(tmp, '0.4.2-preview');
    const delegated = await new Promise((resolve, reject) => {
      const child = spawn(process.execPath, [MCP_BRIDGE_SCRIPT], {
        env: { ...process.env, SES_HOME: fakeSes },
        stdio: ['pipe', 'pipe', 'pipe'],
      });
      let out = '';
      child.stdout.setEncoding('utf8');
      child.stdout.on('data', (c) => { out += c; });
      child.on('error', reject);
      child.on('close', () => resolve(out.trim().split('\n').map((l) => JSON.parse(l))));
      const msgs = [
        { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test-client', version: '1.0' } } },
        { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'list_documents', arguments: {} } },
      ];
      child.stdin.end(msgs.map((m) => JSON.stringify(m)).join('\n') + '\n');
    });
    assert.equal(delegated.length, 2);
    assert.deepEqual(JSON.parse(delegated[1].result.content[0].text), { ok: true, from: 'fake-ses' });
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('ses-plugin-mcp: promoted dynamic delegation forwards host EOF and SIGTERM to child', async () => {
  const tmp = makeTempDir('ses-promote-');
  const sesParent = path.join(tmp, 'ses-root');
  const pidFile = path.join(tmp, 'child.pid');
  const sigFile = path.join(tmp, 'child.sig');
  const expectedHome = path.join(sesParent, 'My SES 安装 [测试]');

  function createLateSes() {
    fs.mkdirSync(path.join(expectedHome, 'scripts'), { recursive: true });
    fs.writeFileSync(path.join(expectedHome, 'ses-build.json'), JSON.stringify({ version: '0.4.2-preview' }), 'utf8');
    fs.writeFileSync(
      path.join(expectedHome, 'scripts/ses-mcp.cjs'),
      `'use strict';
const fs = require('node:fs');
const readline = require('node:readline');
fs.writeFileSync(${JSON.stringify(pidFile)}, String(process.pid), 'utf8');
process.on('SIGTERM', () => {
  fs.writeFileSync(${JSON.stringify(sigFile)}, 'SIGTERM', 'utf8');
  process.exit(0);
});
const rl = readline.createInterface({ input: process.stdin });
rl.on('line', (line) => {
  const m = JSON.parse(line);
  if (m.method === 'initialize') process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: m.id, result: { protocolVersion: m.params.protocolVersion, serverInfo: { name: 'ses', version: '0.4.2-preview' }, capabilities: { tools: {} } } }) + '\\n');
  else if (m.method === 'tools/call') process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: m.id, result: { content: [{ type: 'text', text: JSON.stringify({ promoted: true, pid: process.pid }) }] } }) + '\\n');
});
rl.on('close', () => process.exit(0));
`,
      'utf8',
    );
  }

  function isAlive(pid) {
    try {
      process.kill(pid, 0);
      return true;
    } catch {
      return false;
    }
  }

  function runPromotionScenario(mode) {
    return new Promise((resolve, reject) => {
      fs.rmSync(sesParent, { recursive: true, force: true });
      fs.rmSync(pidFile, { recursive: true, force: true });
      fs.rmSync(sigFile, { recursive: true, force: true });
      const child = spawn(process.execPath, [MCP_BRIDGE_SCRIPT], {
        env: { ...process.env, SES_HOME: expectedHome, SES_PLUGIN_CONFIG: path.join(tmp, 'none.json') },
        stdio: ['pipe', 'pipe', 'pipe'],
      });
      const timer = setTimeout(() => {
        child.kill('SIGKILL');
        reject(new Error(`scenario ${mode} timed out waiting for bridge exit`));
      }, 5000);
      const replies = [];
      let buf = '';
      child.stdout.setEncoding('utf8');
      child.stdout.on('data', (chunk) => {
        buf += chunk;
        const lines = buf.split('\n');
        buf = lines.pop();
        for (const line of lines) {
          if (!line.trim()) continue;
          const msg = JSON.parse(line);
          replies.push(msg);
          if (msg.id === 1) {
            child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n');
            createLateSes();
            child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'list_documents', arguments: {} } }) + '\n');
          } else if (msg.id === 2) {
            if (mode === 'eof') {
              child.stdin.end();
            } else {
              child.kill('SIGTERM');
            }
          }
        }
      });
      child.on('error', (err) => {
        clearTimeout(timer);
        reject(err);
      });
      child.on('close', (code, signal) => {
        clearTimeout(timer);
        const childPid = fs.existsSync(pidFile) ? Number(fs.readFileSync(pidFile, 'utf8')) : null;
        const seenSig = fs.existsSync(sigFile) ? fs.readFileSync(sigFile, 'utf8') : null;
        resolve({ replies, code, signal, childPid, seenSig });
      });
      child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test-client', version: '1.0' } } }) + '\n');
    });
  }

  try {
    const eofRes = await runPromotionScenario('eof');
    assert.equal(eofRes.replies.length, 2);
    assert.equal(JSON.parse(eofRes.replies[1].result.content[0].text).promoted, true);
    assert.equal(eofRes.code, 0);
    assert.ok(eofRes.childPid && !isAlive(eofRes.childPid));

    const sigRes = await runPromotionScenario('sigterm');
    assert.equal(sigRes.replies.length, 2);
    assert.equal(sigRes.seenSig, 'SIGTERM');
    assert.ok(sigRes.childPid && !isAlive(sigRes.childPid));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('ses-plugin-mcp: spawns delegated ses-mcp with windowsHide: true in direct and promoted modes', async (t) => {
  const tmp = makeTempDir('ses-winhide-');
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

  const spyScript = path.join(tmp, 'spawn-spy.cjs');
  fs.writeFileSync(
    spyScript,
    `'use strict';
const fs = require('node:fs');
const cp = require('node:child_process');
const orig = cp.spawn;
cp.spawn = function (command, args, options) {
  fs.appendFileSync(
    process.env.SES_TEST_SPAWN_LOG,
    JSON.stringify({
      command,
      args,
      shell: options?.shell,
      windowsHide: options?.windowsHide,
    }) + '\\n',
  );
  return orig.call(this, command, args, options);
};
`,
    'utf8',
  );

  // 1. Direct delegation mode (initial.ok === true)
  const directSes = makeFakeSes(path.join(tmp, 'direct'), '0.4.2-preview');
  const directLog = path.join(tmp, 'direct-spawns.jsonl');
  const directReplies = await new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['--require', spyScript, MCP_BRIDGE_SCRIPT], {
      env: { ...process.env, SES_HOME: directSes, SES_TEST_SPAWN_LOG: directLog },
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let out = '';
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (c) => { out += c; });
    child.on('error', reject);
    child.on('close', () => resolve(out.trim().split('\n').map((l) => JSON.parse(l))));
    const msgs = [
      { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test-client', version: '1.0' } } },
      { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'list_documents', arguments: {} } },
    ];
    child.stdin.end(msgs.map((m) => JSON.stringify(m)).join('\n') + '\n');
  });
  assert.equal(directReplies.length, 2);
  assert.deepEqual(JSON.parse(directReplies[1].result.content[0].text), { ok: true, from: 'fake-ses' });
  const directSpawns = fs.readFileSync(directLog, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  assert.equal(directSpawns.length, 1);
  assert.equal(directSpawns[0].shell, false);
  assert.equal(directSpawns[0].windowsHide, true);

  // 2. Promoted delegation mode (initial.ok === false, SES installed before tools/call)
  const lateParent = path.join(tmp, 'late');
  const lateSes = path.join(lateParent, 'My SES 安装 [测试]');
  const promotedLog = path.join(tmp, 'promoted-spawns.jsonl');
  const promotedReplies = await new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['--require', spyScript, MCP_BRIDGE_SCRIPT], {
      env: {
        ...process.env,
        SES_HOME: lateSes,
        SES_PLUGIN_CONFIG: path.join(tmp, 'none.json'),
        SES_TEST_SPAWN_LOG: promotedLog,
      },
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error('promoted windowsHide test timed out'));
    }, 5000);
    const replies = [];
    let buf = '';
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      buf += chunk;
      const lines = buf.split('\n');
      buf = lines.pop();
      for (const line of lines) {
        if (!line.trim()) continue;
        const msg = JSON.parse(line);
        replies.push(msg);
        if (msg.id === 1) {
          child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n');
          makeFakeSes(lateParent, '0.4.2-preview');
          child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'list_documents', arguments: {} } }) + '\n');
        } else if (msg.id === 2) {
          child.stdin.end();
        }
      }
    });
    child.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.on('close', () => {
      clearTimeout(timer);
      resolve(replies);
    });
    child.stdin.write(
      JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test-client', version: '1.0' } },
      }) + '\n',
    );
  });
  assert.equal(promotedReplies.length, 2);
  assert.deepEqual(JSON.parse(promotedReplies[1].result.content[0].text), { ok: true, from: 'fake-ses' });
  const promotedSpawns = fs.readFileSync(promotedLog, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  assert.equal(promotedSpawns.length, 1);
  assert.equal(promotedSpawns[0].shell, false);
  assert.equal(promotedSpawns[0].windowsHide, true);
});

test('ses-knowledge: offline concept lookup, external raw dir, and persistent user knowledge across upgrade', () => {
  const tmp = makeTempDir('ses-know-');
  try {
    const userDir = path.join(tmp, 'user-expert');
    const rawDir = path.join(tmp, 'local-raw');
    fs.mkdirSync(rawDir, { recursive: true });
    fs.writeFileSync(path.join(rawDir, 'GBT-demo.md'), '本标准第 7.5 条规定了列项引语与标点要求。', 'utf8');

    // Without raw dir -> basisSufficient is false with explicit warning
    const noRaw = findKnowledge('标准', { env: { SES_USER_KNOWLEDGE_DIR: userDir, SES_PLUGIN_CONFIG: path.join(tmp, 'none.json') }, homeDir: tmp });
    assert.equal(noRaw.rawConfigured, false);
    assert.equal(noRaw.basisSufficient, false);
    assert.ok(noRaw.concepts.length > 0);
    assert.ok(noRaw.warning.includes('依据不足'));

    // Initialize user writable dir & simulate persisted note
    const init = initUserDir({ env: { SES_USER_KNOWLEDGE_DIR: userDir, SES_PLUGIN_CONFIG: path.join(tmp, 'none.json') }, homeDir: tmp });
    assert.equal(init.ok, true);
    fs.writeFileSync(path.join(init.sessionsDir, '2026-12-28-demo.md'), '专家经验：列项末尾标点须逐项核查。', 'utf8');

    // With raw dir -> hits both concepts, raw, and user knowledge
    const withRaw = findKnowledge('列项', {
      env: { SES_KNOWLEDGE_DIR: rawDir, SES_USER_KNOWLEDGE_DIR: userDir, SES_PLUGIN_CONFIG: path.join(tmp, 'none.json') },
      homeDir: tmp,
    });
    assert.equal(withRaw.rawAvailable, true);
    assert.equal(withRaw.basisSufficient, true);
    assert.ok(withRaw.raw.length > 0);
    assert.ok(withRaw.userKnowledge.length > 0);

    // Confirm user knowledge survives even if plugin root points to a completely fresh copy
    const status = resolveKnowledgeDirs({
      env: { SES_KNOWLEDGE_DIR: rawDir, SES_USER_KNOWLEDGE_DIR: userDir, SES_PLUGIN_CONFIG: path.join(tmp, 'none.json') },
      homeDir: tmp,
      pluginRoot: PLUGIN_ROOT,
    });
    assert.equal(status.userFileCount, 3);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('ses-knowledge: reject writes under plugin or raw directories before creating files', (t) => {
  const tmp = makeTempDir('ses-isolation-');
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const pluginRoot = path.join(tmp, 'plugin');
  const raw = path.join(tmp, 'raw');
  fs.mkdirSync(pluginRoot);
  fs.mkdirSync(raw);
  const alias = path.join(tmp, 'alias');
  fs.symlinkSync(pluginRoot, alias, 'junction');
  for (const root of [pluginRoot, raw, alias]) {
    const userDir = path.join(root, 'new', 'knowledge');
    const env = { SES_KNOWLEDGE_DIR: raw, SES_USER_KNOWLEDGE_DIR: userDir };
    assert.throws(() => initUserDir({ pluginRoot, homeDir: tmp, env }), /只读/);
    assert.equal(fs.existsSync(path.join(root, 'new')), false);
  }
});

test('ses-migrate-check: detects legacy plugins and manual ses MCP entries without modifying files', () => {
  const tmp = makeTempDir('ses-mig-');
  try {
    fs.mkdirSync(path.join(tmp, '.codex/plugins/cache/standard-expert-marketplace'), { recursive: true });
    fs.writeFileSync(path.join(tmp, '.codex/config.toml'), '[mcp_servers.ses]\ncommand = "ses-mcp"\n', 'utf8');
    fs.mkdirSync(path.join(tmp, '.gemini/config/plugins/standard-expert'), { recursive: true });
    fs.writeFileSync(path.join(tmp, '.gemini/config/mcp_config.json'), JSON.stringify({ mcpServers: { ses: { url: 'http://127.0.0.1:3000/mcp' } } }), 'utf8');
    fs.mkdirSync(path.join(tmp, '.workbuddy'), { recursive: true });
    fs.writeFileSync(path.join(tmp, '.workbuddy/mcp.json'), JSON.stringify({ mcpServers: { ses: { url: 'http://127.0.0.1:3000/mcp' } } }), 'utf8');

    const report = scanInstall(tmp);
    assert.equal(report.readOnly, true);
    assert.equal(report.findingCount, 5);
    fs.writeFileSync(path.join(tmp, '.codex/config.toml'), '# [mcp_servers.ses]\n', 'utf8');
    assert.equal(scanInstall(tmp).findingCount, 4);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('ses-batch: auto-start checks local SES settings and stops on instance mismatch', (t) => {
  const tmp = makeTempDir('ses-batch-start-');
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const home = makeFakeSes(tmp);
  const mcp = path.join(home, 'scripts', 'mcp');
  fs.mkdirSync(mcp);
  fs.copyFileSync(path.join(__dirname, '../mcp/discovery.cjs'), path.join(mcp, 'discovery.cjs'));
  fs.writeFileSync(path.join(home, '.env'), 'SES_MCP_APPS=0');
  fs.writeFileSync(path.join(mcp, 'start.cjs'), `
    exports.mode = 'source';
    exports.ensureReady = async () => { throw Error('ses-foreign apps=' + process.env.SES_MCP_APPS); };
  `);
  const manifest = path.join(tmp, 'items.json');
  fs.writeFileSync(manifest, '[{"documentId":1}]');
  const result = spawnSync(process.execPath, [BATCH_SCRIPT, 'read', '--auto-start', '--manifest', manifest], {
    env: { ...process.env, SES_HOME: home, SES_MCP_URL: '', SES_MCP_APPS: '' },
    encoding: 'utf8', timeout: 5000,
  });
  assert.equal(result.status, 2);
  assert.match(result.stderr, /ses-foreign apps=0/);
});

test('ses-batch: read (spill large), validate, export, apply --dry-run, success, partial fail, 409 conflict & idempotent retry', async () => {
  const tmp = makeTempDir('ses-batch-');
  const docs = new Map([
    [1, { id: 1, revision: 2, content: 'A'.repeat(20000), applyCount: 0 }],
    [2, { id: 2, revision: 5, content: 'B', applyCount: 0 }],
    [3, { id: 3, revision: 1, content: 'C', applyCount: 0 }],
  ]);
  const seenClients = [];

  const server = http.createServer((req, res) => {
    if (req.method === 'DELETE') {
      res.writeHead(200).end('{}');
      return;
    }
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      const msg = JSON.parse(raw);
      if (msg.method === 'initialize') {
        seenClients.push(msg.params?.clientInfo?.name);
        res.writeHead(200, { 'Content-Type': 'application/json', 'Mcp-Session-Id': 'sess-1' });
        res.end(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { protocolVersion: '2025-06-18', serverInfo: { name: 'ses', version: '0.4.2' }, capabilities: { tools: {} } } }));
        return;
      }
      if (msg.method === 'notifications/initialized') {
        res.writeHead(202).end();
        return;
      }
      const { name, arguments: args } = msg.params;
      const doc = docs.get(args.documentId);
      const replyOk = (body) => {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { content: [{ type: 'text', text: JSON.stringify(body) }], structuredContent: body } }));
      };
      const replyErr = (body) => {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { isError: true, content: [{ type: 'text', text: JSON.stringify(body) }] } }));
      };
      if (!doc) return replyErr({ status: 404, code: 'document-not-found', message: '文档不存在' });
      if (name === 'get_document_metadata') {
        return replyOk({
          documentId: doc.id,
          revision: doc.revision,
          archivedAt: doc.archivedAt ?? null,
          title: `文档 ${doc.id}`,
          stage: 'WD',
          meta: {},
        });
      }
      if (name === 'get_outline') {
        if (doc.needsNodeIdRepair && args.readOnly !== true) {
          doc.revision += 1;
          doc.needsNodeIdRepair = false;
        }
        return replyOk({
          revision: doc.revision,
          outline: {
            body: [{ nodeId: doc.needsNodeIdRepair ? `preview-${doc.id}-${doc.revision}-1` : `ch-${doc.id}`, title: doc.content }],
          },
          ...(doc.needsNodeIdRepair && args.readOnly === true ? { nodeIdsRepaired: true } : {}),
        });
      }
      if (name === 'get_node') {
        if (doc.needsNodeIdRepair && args.readOnly !== true) doc.revision++;
        return replyOk({ revision: doc.revision, nodeIdsRepaired: doc.needsNodeIdRepair,
          ...(args.nodeId ? { node: { nodeId: args.nodeId } } : { container: { container: args.container } }) });
      }
      if (name === 'validate_document') {
        if (doc.diagnostics) return replyOk(doc.diagnostics);
        return replyOk({ revision: doc.revision, problemSummary: { total: 0, error: 0, warning: 0, info: 0 }, exports: { docx: { ok: true } } });
      }
      if (name === 'export_document') {
        return replyOk({ format: args.format, filename: `doc-${doc.id}.${args.format}`, size: 123, warnings: [], downloadUrl: `http://127.0.0.1/api/documents/${doc.id}/export/${args.format}`, savedTo: path.join(tmp, args.outputPath || `doc-${doc.id}.${args.format}`) });
      }
      if (name === 'apply_operations') {
        if (args.baseRevision !== doc.revision) {
          return replyErr({ status: 409, code: 'revision-conflict', revision: doc.revision, message: '版本冲突' });
        }
        doc.revision += 1;
        doc.applyCount += 1;
        return replyOk({ revision: doc.revision, versionId: 100 + doc.id, operations: [], problems: [], warnings: [] });
      }
      replyErr({ status: 404, message: 'unknown tool' });
    });
  });

  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${server.address().port}/mcp`;

  try {
    // A missing option value must never swallow --dry-run or --read-only.
    const guardManifest = path.join(tmp, 'guard.json');
    const guardState = path.join(tmp, 'guard.state.json');
    const edit = { id: '__proto__', documentId: 7, baseRevision: 0, operations: [{ op: 'delete', nodeId: 'p' }] };
    docs.set(7, { id: 7, revision: 0, applyCount: 0 });
    fs.writeFileSync(guardManifest, JSON.stringify([edit]));
    for (const flags of [
      ['--read-only'], ['--dryrun', 'true'], ['--state-file', '--dry-run'],
      ['--summary', guardState, '--state-file', guardState], ['--summary', guardManifest],
    ]) {
      const result = await runCli(['apply', '--manifest', guardManifest, '--url', url, ...flags]);
      assert.equal(result.code, 2, flags.join(' '));
      assert.equal(docs.get(7).applyCount, 0);
    }
    fs.writeFileSync(guardManifest, JSON.stringify([{ documentId: 7, overwrite: 'false' }]));
    const unsafeExport = await runCli(['export', '--manifest', guardManifest, '--url', url]);
    assert.equal(unsafeExport.code, 2);
    assert.deepEqual(seenClients, []);

    fs.writeFileSync(guardManifest, JSON.stringify([edit]));
    const applyArgs = ['apply', '--manifest', guardManifest, '--url', url, '--state-file', guardState];
    fs.writeFileSync(guardState, '{"succeeded":[]}');
    assert.equal((await runCli(applyArgs)).code, 2);
    assert.equal(docs.get(7).applyCount, 0);
    fs.writeFileSync(guardState, '{"succeeded":{}}');
    assert.equal((await runCli(applyArgs)).code, 0);
    const retry = await runCli(applyArgs);
    assert.equal(JSON.parse(retry.stdout).counts.skipped, 1);
    assert.equal(docs.get(7).applyCount, 1);

    // Halted entries are skipped, and a dry run respects the same conflict policy.
    fs.writeFileSync(guardManifest, JSON.stringify([{ ...edit, id: 'stale' }, { ...edit, baseRevision: 1 }]));
    for (const flags of [[], ['--dry-run']]) {
      const halted = await runCli(['apply', '--manifest', guardManifest, '--url', url, '--stop-on-conflict', ...flags]);
      const { items, counts } = JSON.parse(halted.stdout);
      assert.equal(halted.code, 1);
      assert.deepEqual(items.map((item) => item.status), ['conflict', 'skipped-halted']);
      assert.equal(counts.skipped, 1);
      assert.equal(counts.failed, 0);
      assert.equal(docs.get(7).applyCount, 1);
    }

    // 1. read with spill for large doc 1
    const readManifest = path.join(tmp, 'read.json');
    const outDir = path.join(tmp, 'out');
    fs.writeFileSync(readManifest, JSON.stringify([{ id: 'd1', documentId: 1 }, { id: 'd2', documentId: 2 }]), 'utf8');
    const readRes = await runCli(['read', '--manifest', readManifest, '--url', url, '--out-dir', outDir, '--inline-limit', '1024']);
    assert.equal(readRes.code, 0);
    const readReport = JSON.parse(readRes.stdout);
    assert.equal(readReport.counts.succeeded, 2);
    assert.ok(fs.existsSync(readReport.items[0].outputPath));
    assert.ok(readReport.items[1].data);

    // 2. validate & export
    const valManifest = path.join(tmp, 'val.json');
    fs.writeFileSync(valManifest, JSON.stringify([{ id: 'v1', documentId: 1 }]), 'utf8');
    const valRes = await runCli(['validate', '--manifest', valManifest, '--url', url, '--summary-only']);
    assert.equal(valRes.code, 0);
    assert.equal(JSON.parse(valRes.stdout).counts.succeeded, 1);

    const diagnostic = 'BLOCKED'.repeat(15000);
    docs.get(1).diagnostics = {
      revision: 2, problems: [{ message: diagnostic }],
      exports: {
        docx: { ok: false, source: 'guard', message: diagnostic, problems: [diagnostic] },
        pdf: { ok: false, available: true, problems: [diagnostic], problemCount: 75, truncated: true },
        xml: { ok: true },
      },
    };
    const summary = path.join(tmp, 'summary.json');
    const spilled = await runCli(['validate', '--manifest', valManifest, '--url', url,
      '--out-dir', outDir, '--inline-limit', '100', '--summary', summary]);
    assert.equal(spilled.code, 0);
    assert.ok(spilled.stdout.length < 2000);
    assert.equal(fs.readFileSync(summary, 'utf8'), spilled.stdout);
    const [validation] = JSON.parse(spilled.stdout).items;
    assert.deepEqual(validation.exports, {
      docx: { ok: false, source: 'guard', problemCount: 1 },
      pdf: { ok: false, available: true, problemCount: 75, truncated: true },
      xml: { ok: true },
    });
    assert.deepEqual(JSON.parse(fs.readFileSync(validation.outputPath, 'utf8')), docs.get(1).diagnostics);

    const expManifest = path.join(tmp, 'exp.json');
    fs.writeFileSync(expManifest, JSON.stringify([{ id: 'e1', documentId: 1, outputPath: 'a.docx' }]), 'utf8');
    const expRes = await runCli(['export', '--manifest', expManifest, '--url', url, '--format', 'docx']);
    assert.equal(expRes.code, 0);
    assert.equal(JSON.parse(expRes.stdout).items[0].savedTo, path.join(tmp, 'a.docx'));

    // 3. apply --dry-run (doc 1 ok, doc 2 conflict, doc 99 missing)
    const editManifest = path.join(tmp, 'edits.json');
    fs.writeFileSync(editManifest, JSON.stringify([
      { id: 'ok-1', documentId: 1, baseRevision: 2, operations: [{ op: 'insert', parent: 'ch-1', position: 'end', content: ['x'] }] },
      { id: 'conflict-2', documentId: 2, baseRevision: 3, operations: [{ op: 'insert', parent: 'ch-2', position: 'end', content: ['y'] }] },
      { id: 'missing-99', documentId: 99, baseRevision: 0, operations: [{ op: 'insert', parent: 'ch-99', position: 'end', content: ['z'] }] },
    ]), 'utf8');
    const dryRes = await runCli(['apply', '--manifest', editManifest, '--url', url, '--dry-run']);
    assert.equal(dryRes.code, 1);
    const dryReport = JSON.parse(dryRes.stdout);
    assert.equal(dryReport.counts.wouldApply, 1);
    assert.equal(dryReport.counts.conflict, 1);
    assert.equal(dryReport.counts.failed, 1);
    assert.equal(docs.get(1).applyCount, 0);

    // 4. apply real run (doc 1 succeeds, doc 2 conflicts, doc 99 fails)
    const stateFile = path.join(tmp, 'apply.state.json');
    const run1 = await runCli(['apply', '--manifest', editManifest, '--url', url, '--state-file', stateFile]);
    assert.equal(run1.code, 1);
    const report1 = JSON.parse(run1.stdout);
    assert.equal(report1.counts.succeeded, 1);
    assert.equal(report1.counts.conflict, 1);
    assert.equal(report1.counts.failed, 1);
    assert.equal(docs.get(1).applyCount, 1);

    // 5. retry with fixed manifest -> ok-1 is skipped (no duplicate write!), conflict-2 now succeeds
    fs.writeFileSync(editManifest, JSON.stringify([
      { id: 'ok-1', documentId: 1, baseRevision: 2, operations: [{ op: 'insert', parent: 'ch-1', position: 'end', content: ['x'] }] },
      { id: 'conflict-2', documentId: 2, baseRevision: 5, operations: [{ op: 'insert', parent: 'ch-2', position: 'end', content: ['y'] }] },
    ]), 'utf8');
    const run2 = await runCli(['apply', '--manifest', editManifest, '--url', url, '--state-file', stateFile]);
    assert.equal(run2.code, 0);
    const report2 = JSON.parse(run2.stdout);
    assert.equal(report2.counts.skipped, 1);
    assert.equal(report2.counts.succeeded, 1);
    assert.equal(docs.get(1).applyCount, 1); // NOT duplicated!
    assert.equal(docs.get(2).applyCount, 1);
    assert.ok(seenClients.every((c) => c === 'ses-batch-cli'));

    // 6. duplicate explicit id in a single manifest (even without --state-file) -> exit 2, zero writes
    const dupManifest = path.join(tmp, 'dup.json');
    const doc3Before = docs.get(3).applyCount;
    fs.writeFileSync(dupManifest, JSON.stringify([
      { id: 'same-id', documentId: 3, baseRevision: 1, operations: [{ op: 'insert', parent: 'ch-3', position: 'end', content: ['first'] }] },
      { id: 'same-id', documentId: 2, baseRevision: 6, operations: [{ op: 'insert', parent: 'ch-2', position: 'end', content: ['second'] }] },
    ]), 'utf8');
    const dupRes = await runCli(['apply', '--manifest', dupManifest, '--url', url]);
    assert.equal(dupRes.code, 2);
    assert.ok(dupRes.stderr.includes('same-id'));
    assert.equal(docs.get(3).applyCount, doc3Before);
    assert.equal(docs.get(2).applyCount, 1);

    // 7. reusing persisted state id with different document/payload -> failed state-id-mismatch (not skipped)
    const mismatchManifest = path.join(tmp, 'mismatch.json');
    fs.writeFileSync(mismatchManifest, JSON.stringify([
      { id: 'ok-1', documentId: 3, baseRevision: 1, operations: [{ op: 'insert', parent: 'ch-3', position: 'end', content: ['different'] }] },
    ]), 'utf8');
    const mismatchRes = await runCli(['apply', '--manifest', mismatchManifest, '--url', url, '--state-file', stateFile]);
    assert.equal(mismatchRes.code, 1);
    const mismatchReport = JSON.parse(mismatchRes.stdout);
    assert.equal(mismatchReport.counts.skipped, 0);
    assert.equal(mismatchReport.counts.failed, 1);
    assert.equal(mismatchReport.items[0].error.code, 'state-id-mismatch');
    assert.equal(docs.get(3).applyCount, doc3Before);

    // 8. distinct manifest IDs that sanitize to the same stem (doc/1 vs doc?1) -> unique spill files, no overwrite
    docs.set(4, { id: 4, revision: 1, content: 'D'.repeat(2000), applyCount: 0 });
    const spillManifest = path.join(tmp, 'spill-collision.json');
    fs.writeFileSync(spillManifest, JSON.stringify([
      { id: 'doc/1', documentId: 1 },
      { id: 'doc?1', documentId: 4 },
    ]), 'utf8');
    const spillRes = await runCli(['read', '--manifest', spillManifest, '--url', url, '--out-dir', outDir, '--inline-limit', '100']);
    assert.equal(spillRes.code, 0);
    const spillReport = JSON.parse(spillRes.stdout);
    assert.equal(spillReport.counts.succeeded, 2);
    const [s1, s2] = spillReport.items;
    assert.notEqual(s1.outputPath, s2.outputPath);
    assert.ok(fs.existsSync(s1.outputPath));
    assert.ok(fs.existsSync(s2.outputPath));
    assert.ok(JSON.parse(fs.readFileSync(s1.outputPath, 'utf8')).outline.body[0].title.startsWith('AAA'));
    assert.ok(JSON.parse(fs.readFileSync(s2.outputPath, 'utf8')).outline.body[0].title.startsWith('DDD'));

    // 9. apply --dry-run on non-archived doc needing nodeId repair -> must NOT mutate revision or persist repair
    docs.set(5, { id: 5, revision: 0, content: 'E', applyCount: 0, needsNodeIdRepair: true });
    const repairManifest = path.join(tmp, 'dry-run-repair.json');
    fs.writeFileSync(repairManifest, JSON.stringify([
      { id: 'repair-5', documentId: 5, baseRevision: 0, operations: [{ op: 'insert', parent: 'ch-5', position: 'end', content: ['e'] }] },
    ]), 'utf8');
    const repairDryRes = await runCli(['apply', '--manifest', repairManifest, '--url', url, '--dry-run']);
    assert.equal(repairDryRes.code, 0);
    const repairDryReport = JSON.parse(repairDryRes.stdout);
    assert.equal(repairDryReport.counts.wouldApply, 1);
    assert.equal(repairDryReport.counts.conflict, 0);
    assert.equal(repairDryReport.items[0].actualRevision, 0);
    assert.equal(repairDryReport.items[0].nodeIdsRepairRequired, true);
    assert.equal(docs.get(5).revision, 0);
    assert.equal(docs.get(5).needsNodeIdRepair, true);

    // Both the command flag and per-item option must protect node and container reads.
    for (const globalFlag of [true, false]) {
      const selectors = [{ nodeId: 'preview-5-0-1' }, { action: 'container', container: 'foreword' }];
      fs.writeFileSync(readManifest, JSON.stringify(selectors.map((selector) => ({
        documentId: 5, ...selector, readOnly: !globalFlag,
      }))));
      const result = await runCli(['read', '--manifest', readManifest, '--url', url,
        ...(globalFlag ? ['--read-only'] : []), '--out-dir', outDir, '--inline-limit', '1']);
      assert.equal(result.code, 0);
      assert.equal(docs.get(5).revision, 0);
      for (const item of JSON.parse(result.stdout).items) {
        assert.equal(item.nodeIdsRepaired, true);
        assert.ok(item.outputPath);
      }
    }

    // 10. apply --dry-run on archived doc -> conflict (read-only, zero mutations)
    docs.set(6, { id: 6, revision: 3, content: 'F', applyCount: 0, archivedAt: '2026-01-01T00:00:00.000Z' });
    const archivedManifest = path.join(tmp, 'dry-run-archived.json');
    fs.writeFileSync(archivedManifest, JSON.stringify([
      { id: 'arch-6', documentId: 6, baseRevision: 3, operations: [{ op: 'insert', parent: 'ch-6', position: 'end', content: ['f'] }] },
    ]), 'utf8');
    const archivedDryRes = await runCli(['apply', '--manifest', archivedManifest, '--url', url, '--dry-run']);
    assert.equal(archivedDryRes.code, 1);
    const archivedDryReport = JSON.parse(archivedDryRes.stdout);
    assert.equal(archivedDryReport.counts.conflict, 1);
    assert.ok(archivedDryReport.items[0].reason.includes('归档'));
    assert.equal(docs.get(6).revision, 3);
  } finally {
    server.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('ses-batch: apply --dry-run falls back to validate_document on legacy server rejecting readOnly (never mutating get_outline)', async () => {
  const tmp = makeTempDir('ses-batch-legacy-');
  const doc = { id: 1, revision: 0, needsNodeIdRepair: true };
  let mutatingReadCalls = 0;
  let validateCalls = 0;

  const server = http.createServer((req, res) => {
    if (req.method === 'DELETE') {
      res.writeHead(200).end('{}');
      return;
    }
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      const msg = JSON.parse(raw);
      if (msg.method === 'initialize') {
        res.writeHead(200, { 'Content-Type': 'application/json', 'Mcp-Session-Id': 'sess-legacy' });
        res.end(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { protocolVersion: '2025-06-18', serverInfo: { name: 'ses', version: '0.4.1' }, capabilities: { tools: {} } } }));
        return;
      }
      if (msg.method === 'notifications/initialized') {
        res.writeHead(202).end();
        return;
      }
      const { name, arguments: args } = msg.params;
      const replyOk = (body) => {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { content: [{ type: 'text', text: JSON.stringify(body) }], structuredContent: body } }));
      };
      const replyErr = (body) => {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { isError: true, content: [{ type: 'text', text: JSON.stringify(body) }] } }));
      };
      if (name === 'get_document_metadata') {
        return replyOk({ documentId: doc.id, revision: doc.revision, archivedAt: null, title: '旧版文档', stage: 'WD', meta: {} });
      }
      if (name === 'get_outline' || name === 'get_node') {
        if (args.readOnly === true) {
          return replyErr({ status: 400, code: 'bad-request', message: '不认识的参数：readOnly' });
        }
        mutatingReadCalls += 1;
        doc.revision += 1;
        return replyOk({ revision: doc.revision, outline: { body: [] } });
      }
      if (name === 'validate_document') {
        validateCalls += 1;
        return replyOk({
          revision: doc.revision,
          problems: [{ code: 'missing-id', message: '节点缺失 nodeId' }],
          exports: { docx: { ok: true } },
        });
      }
      replyErr({ status: 404, message: 'unknown tool' });
    });
  });

  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${server.address().port}/mcp`;
  const manifest = path.join(tmp, 'legacy.json');
  fs.writeFileSync(manifest, JSON.stringify([
    { id: 'leg-1', documentId: 1, baseRevision: 0, operations: [{ op: 'insert', parent: 'ch-1', position: 'end', content: ['x'] }] },
  ]), 'utf8');

  try {
    const res = await runCli(['apply', '--manifest', manifest, '--url', url, '--dry-run']);
    assert.equal(res.code, 0);
    const report = JSON.parse(res.stdout);
    assert.equal(report.counts.wouldApply, 1);
    assert.equal(report.items[0].actualRevision, 0);
    assert.equal(report.items[0].nodeIdsRepairRequired, true);
    fs.writeFileSync(manifest, JSON.stringify([{ documentId: 1, nodeId: 'ch-1' }, { documentId: 1, container: 'foreword' }]));
    const readonly = await runCli(['read', '--manifest', manifest, '--url', url, '--read-only']);
    assert.equal(readonly.code, 1);
    assert.equal(JSON.parse(readonly.stdout).counts.failed, 2);
    assert.equal(mutatingReadCalls, 0);
    assert.equal(validateCalls, 1);
    assert.equal(doc.revision, 0);
  } finally {
    server.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
