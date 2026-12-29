'use strict';

const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const PLUGIN_ROOT = path.resolve(__dirname, '..');
const COMPAT_PATH = path.join(PLUGIN_ROOT, 'compatibility.json');

function readJson(filePath) {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, ''));
  } catch {
    return null;
  }
}

function getConfigPath(env = process.env, homeDir = os.homedir()) {
  const custom = env.SES_PLUGIN_CONFIG?.trim();
  if (custom) return path.resolve(custom);
  return path.join(homeDir, '.ses', 'plugin-config.json');
}

function loadPluginConfig(env = process.env, homeDir = os.homedir()) {
  const configPath = getConfigPath(env, homeDir);
  const data = readJson(configPath);
  return data && typeof data === 'object' && !Array.isArray(data)
    ? { configPath, config: data }
    : { configPath, config: {} };
}

/**
 * 解析 semver 主次修订号（忽略 `-preview` 等预发布标签，便于匹配 `0.4.2-preview`）。
 */
function parseVersion(raw) {
  if (typeof raw !== 'string') return null;
  const match = /^v?(\d+)\.(\d+)\.(\d+)/.exec(raw.trim());
  if (!match) return null;
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

function compareVersions(a, b) {
  for (let i = 0; i < 3; i++) {
    if (a[i] !== b[i]) return a[i] - b[i];
  }
  return 0;
}

function isVersionCompatible(versionStr, range) {
  const parsed = parseVersion(versionStr);
  const min = parseVersion(range?.min);
  const maxExcl = parseVersion(range?.maxExclusive);
  if (!parsed) return false;
  if (min && compareVersions(parsed, min) < 0) return false;
  if (maxExcl && compareVersions(parsed, maxExcl) >= 0) return false;
  return true;
}

function readSesVersion(sesHome) {
  const buildInfo = readJson(path.join(sesHome, 'ses-build.json'));
  if (typeof buildInfo?.version === 'string' && buildInfo.version.trim()) {
    return buildInfo.version.trim();
  }
  const pkg = readJson(path.join(sesHome, 'package.json'));
  if (typeof pkg?.version === 'string' && pkg.version.trim()) {
    return pkg.version.trim();
  }
  return null;
}

const LNK_CLSID = Buffer.from('0114020000000000c000000000000046', 'hex');

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function readNullTerminatedAnsi(buf, start, end) {
  if (start < 0 || start >= end) return '';
  let i = start;
  while (i < end && buf[i] !== 0) i++;
  return buf.toString('latin1', start, i);
}

function readNullTerminatedUtf16LE(buf, start, end) {
  if (start < 0 || start >= end) return '';
  let i = start;
  while (i + 1 < end && !(buf[i] === 0 && buf[i + 1] === 0)) i += 2;
  return buf.toString('utf16le', start, i);
}

function joinLinkInfoPath(base, suffix) {
  if (!base) return '';
  if (!suffix) return base;
  if (base.endsWith('\\') || suffix.startsWith('\\')) return base + suffix;
  return base + '\\' + suffix;
}

// Parse MS-SHLLINK (.lnk) binary metadata directly so non-ANSI paths work on
// every Windows locale without WScript.Shell or console codepage conversion.
function parseWindowsShortcut(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 76) return null;
  if (buf.readUInt32LE(0) !== 0x4c || !buf.subarray(4, 20).equals(LNK_CLSID)) return null;

  const flags = buf.readUInt32LE(20);
  let offset = 76;

  if (flags & 0x01) { // HasLinkTargetIDList
    if (offset + 2 > buf.length) return null;
    offset += 2 + buf.readUInt16LE(offset);
    if (offset > buf.length) return null;
  }

  let targetPath = '';
  if (flags & 0x02) { // HasLinkInfo
    if (offset + 4 > buf.length) return null;
    const infoStart = offset;
    const infoSize = buf.readUInt32LE(infoStart);
    if (infoSize < 28 || infoStart + infoSize > buf.length) return null;
    const infoEnd = infoStart + infoSize;
    const headerSize = buf.readUInt32LE(infoStart + 4);
    const infoFlags = buf.readUInt32LE(infoStart + 8);
    if ((infoFlags & 0x01) && headerSize >= 28 && headerSize <= infoSize) {
      if (headerSize >= 36) {
        const localUni = buf.readUInt32LE(infoStart + 28);
        const suffixUni = buf.readUInt32LE(infoStart + 32);
        if (localUni >= headerSize && localUni < infoSize) {
          const base = readNullTerminatedUtf16LE(buf, infoStart + localUni, infoEnd);
          const suffix = suffixUni >= headerSize && suffixUni < infoSize
            ? readNullTerminatedUtf16LE(buf, infoStart + suffixUni, infoEnd)
            : '';
          targetPath = joinLinkInfoPath(base, suffix);
        }
      }
      if (!targetPath) {
        const localAnsi = buf.readUInt32LE(infoStart + 16);
        const suffixAnsi = buf.readUInt32LE(infoStart + 24);
        if (localAnsi >= headerSize && localAnsi < infoSize) {
          const base = readNullTerminatedAnsi(buf, infoStart + localAnsi, infoEnd);
          const suffix = suffixAnsi >= headerSize && suffixAnsi < infoSize
            ? readNullTerminatedAnsi(buf, infoStart + suffixAnsi, infoEnd)
            : '';
          targetPath = joinLinkInfoPath(base, suffix);
        }
      }
    }
    offset = infoEnd;
  }

  const isUnicode = (flags & 0x80) !== 0;
  const readStringData = () => {
    if (offset + 2 > buf.length) return null;
    const count = buf.readUInt16LE(offset);
    offset += 2;
    const byteLen = isUnicode ? count * 2 : count;
    if (offset + byteLen > buf.length) return null;
    const value = buf.toString(isUnicode ? 'utf16le' : 'latin1', offset, offset + byteLen);
    offset += byteLen;
    return value;
  };

  let workingDirectory = '';
  let argumentsStr = '';
  if (flags & 0x04) { if (readStringData() === null) return null; } // HasName
  if (flags & 0x08) { if (readStringData() === null) return null; } // HasRelativePath
  if (flags & 0x10) { workingDirectory = readStringData(); if (workingDirectory === null) return null; }
  if (flags & 0x20) { argumentsStr = readStringData(); if (argumentsStr === null) return null; }
  if (flags & 0x40) { if (readStringData() === null) return null; } // HasIconLocation

  let envTargetPath = '';
  while (offset + 4 <= buf.length) {
    const blockSize = buf.readUInt32LE(offset);
    if (blockSize < 4 || offset + blockSize > buf.length) break;
    if (blockSize >= 788 && buf.readUInt32LE(offset + 4) === 0xa0000001) {
      envTargetPath = readNullTerminatedUtf16LE(buf, offset + 268, offset + 788)
        || readNullTerminatedAnsi(buf, offset + 8, offset + 268);
    }
    offset += blockSize;
  }

  return { targetPath, envTargetPath, workingDirectory, arguments: argumentsStr };
}

function readWindowsShortcutRoot(filePath, env) {
  let buf;
  try {
    const stat = fs.statSync(filePath);
    if (!stat.isFile() || stat.size === 0 || stat.size > 65536) return null;
    buf = fs.readFileSync(filePath);
  } catch {
    return null;
  }
  const parsed = parseWindowsShortcut(buf);
  if (!parsed) return null;

  const root = parsed.workingDirectory.trim();
  if (!/^[a-z]:\\/i.test(root)) return null;

  const systemRoot = (env.SystemRoot || (process.platform === 'win32' ? process.env.SystemRoot : '') || '').trim();
  if (!systemRoot) return null;
  const expectedPs = path.win32.normalize(
    path.win32.join(systemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
  ).toLowerCase();
  const expandedEnvTarget = parsed.envTargetPath
    ? parsed.envTargetPath.replace(/%(?:SystemRoot|WINDIR)%/gi, systemRoot)
    : '';
  const targets = [parsed.targetPath, expandedEnvTarget].filter(Boolean);
  if (!targets.length || !targets.every(target => path.win32.normalize(target).toLowerCase() === expectedPs)) {
    return null;
  }

  const launcher = path.win32.join(root, 'scripts', 'ses-windows.ps1');
  const pattern = new RegExp('-File "' + escapeRegex(launcher) + '" start(?:\\s|$)', 'i');
  return pattern.test(parsed.arguments) ? root : null;
}

function windowsRedirectedShortcutDirs(env) {
  const systemRoot = (env.SystemRoot || process.env.SystemRoot || '').trim();
  if (process.platform !== 'win32' || !systemRoot) return [];
  const powershell = path.join(systemRoot, 'System32/WindowsPowerShell/v1.0/powershell.exe');
  // Base64 UTF-8 keeps stdout pure ASCII so CREATE_NO_WINDOW never mangles Unicode paths.
  const script = [
    "foreach ($name in 'Programs', 'Desktop', 'Startup') {",
    '  $dir = [Environment]::GetFolderPath($name)',
    '  if ($dir) { [Console]::WriteLine([Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($dir))) }',
    '}',
  ].join('\n');
  const encoded = Buffer.from(script, 'utf16le').toString('base64');
  // Avoid inheriting PowerShell 7 modules in the Windows PowerShell 5.1 process.
  const childEnv = { ...env };
  delete childEnv.PSModulePath;
  const result = spawnSync(powershell, ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded], {
    encoding: 'utf8', env: childEnv, windowsHide: true, timeout: 3000,
  });
  if (result.status !== 0) return [];
  return result.stdout
    .split(/\r?\n/)
    .filter(Boolean)
    .map(line => Buffer.from(line.trim(), 'base64').toString('utf8'))
    .filter(Boolean);
}

// Only read shortcut metadata. Never launch a link or evaluate its arguments.
function* windowsShortcuts(env, homeDir) {
  const seen = new Set();
  const tryDir = (dir) => {
    if (typeof dir !== 'string' || !dir.trim()) return null;
    const key = dir.trim().replace(/[\\/]+$/, '').toLowerCase();
    if (seen.has(key)) return null;
    seen.add(key);
    return readWindowsShortcutRoot(path.join(dir.trim(), 'SES.lnk'), env);
  };

  const appData = env.APPDATA || path.join(homeDir, 'AppData', 'Roaming');
  const standardDirs = [
    env.SES_START_MENU_DIR || path.join(appData, 'Microsoft', 'Windows', 'Start Menu', 'Programs'),
    ...(env.SES_DESKTOP_DIR
      ? [env.SES_DESKTOP_DIR]
      : [
          path.join(homeDir, 'Desktop'),
          env.OneDrive ? path.join(env.OneDrive, 'Desktop') : '',
          env.OneDriveConsumer ? path.join(env.OneDriveConsumer, 'Desktop') : '',
          env.OneDriveCommercial ? path.join(env.OneDriveCommercial, 'Desktop') : '',
        ]),
    env.SES_STARTUP_DIR || path.join(appData, 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup'),
  ];
  for (const dir of standardDirs) {
    const root = tryDir(dir);
    if (root) yield root;
  }

  const allOverridden = Boolean(env.SES_START_MENU_DIR && env.SES_DESKTOP_DIR && env.SES_STARTUP_DIR);
  if (process.platform === 'win32' && !allOverridden && homeDir === os.homedir()) {
    for (const dir of windowsRedirectedShortcutDirs(env)) {
      const root = tryDir(dir);
      if (root) yield root;
    }
  }
}

function* shortcutRoots(platform, env, homeDir) {
  if (platform === 'win32') {
    yield* windowsShortcuts(env, homeDir);
  } else if (platform === 'darwin') {
    const dirs = [
      env.SES_APPLICATIONS_DIR || path.join(homeDir, 'Applications'),
      env.SES_DESKTOP_DIR || path.join(homeDir, 'Desktop'),
      '/Applications',
    ];
    for (const dir of dirs) {
      const file = path.join(dir, 'SES.app/Contents/Resources/ses-root.txt');
      try {
        const stat = fs.statSync(file);
        if (!stat.isFile() || stat.size > 16384) continue;
        yield fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '').replace(/[\r\n]+$/, '');
      } catch {
        // Shortcut may be missing, unreadable or left behind after a move.
      }
    }
  }
}

function isMarketplaceCache(root, env, homeDir) {
  const normalized = root.replace(/\\/g, '/').toLowerCase();
  if (/\/(?:\.codex|\.claude|\.codebuddy|\.workbuddy)\/(?:\.tmp|marketplaces|plugins)(?:\/|$)/.test(normalized)) return true;
  const codexHome = path.resolve(env.CODEX_HOME || path.join(homeDir, '.codex'));
  return /^(?:\.tmp|marketplaces|plugins)(?:[\\/]|$)/i.test(path.relative(codexHome, root));
}

// Lazy enumeration avoids starting PowerShell when the launch record is valid.
function* automaticCandidates({ platform = process.platform, env, homeDir, pluginRoot = PLUGIN_ROOT }) {
  const record = path.join(homeDir, '.ses', 'last-install.json');
  const lastHome = readJson(record)?.sesHome;
  if (typeof lastHome === 'string') yield { sesHome: lastHome, source: record };
  for (const sesHome of shortcutRoots(platform, env, homeDir)) {
    yield { sesHome, source: platform === 'win32' ? 'SES.lnk' : 'SES.app' };
  }

  // A marketplace clone contains the entire repository but no local runtime state.
  const repo = path.resolve(pluginRoot, '../..');
  if (path.basename(path.dirname(pluginRoot)) === 'plugins' &&
      fs.existsSync(path.join(repo, 'scripts/ses-mcp.cjs')) &&
      ['.ses-run/mcp-instance', 'packages/server/node_modules', '.ses-runtime'].some(
        rel => fs.existsSync(path.join(repo, rel)))) {
    yield { sesHome: repo, source: 'repository' };
  }
  if (platform === 'win32') {
    const localAppData = env.LOCALAPPDATA || path.win32.join(homeDir, 'AppData', 'Local');
    for (const dir of [localAppData, homeDir, env.ProgramFiles || 'C:\\Program Files']) {
      yield { sesHome: path.win32.join(dir, 'SES'), source: 'auto' };
    }
  } else {
    for (const dir of [path.join(homeDir, 'Applications'), '/Applications', homeDir]) {
      yield { sesHome: path.join(dir, 'SES'), source: 'auto' };
    }
  }
}

function* validCandidates(options) {
  for (const candidate of automaticCandidates(options)) {
    const root = candidate.sesHome;
    const paths = options.platform === 'win32' ? path.win32 : path;
    if (!paths.isAbsolute(root) || root.includes('\0')) continue;
    if (process.platform === 'win32' && !/^[a-z]:[\\/]/i.test(root)) continue;
    if (isMarketplaceCache(path.resolve(root), options.env, options.homeDir)) continue;
    yield candidate;
  }
}

function defaultCandidates({ env = process.env, homeDir = os.homedir(), ...options } = {}) {
  return Array.from(validCandidates({ env, homeDir, ...options }), entry => entry.sesHome);
}

function isFile(file) {
  try {
    return fs.statSync(file).isFile();
  } catch {
    return false;
  }
}

function resolveNodeForSes(sesHome, platform = process.platform) {
  const bundled = path.join(
    sesHome,
    '.ses-runtime',
    platform === 'win32' ? 'node.exe' : 'node',
  );
  if (isFile(bundled)) {
    return { nodePath: bundled, mode: 'portable' };
  }
  return { nodePath: process.execPath, mode: 'source' };
}

function inspectCandidate(sesHome, compat, platform, source) {
  const resolved = path.resolve(sesHome);
  if (!fs.existsSync(resolved)) {
    return { ok: false, status: 'missing', sesHome: resolved, source, message: `SES 目录不存在：${resolved}` };
  }
  const mcpScript = path.join(resolved, 'scripts', 'ses-mcp.cjs');
  if (!isFile(mcpScript)) {
    return {
      ok: false,
      status: 'invalid',
      sesHome: resolved,
      source,
      message: `目录缺少 scripts/ses-mcp.cjs，请指向完整的 SES 安装目录：${resolved}`,
    };
  }
  const sesVersion = readSesVersion(resolved);
  const { nodePath, mode } = resolveNodeForSes(resolved, platform);
  if (!isVersionCompatible(sesVersion, compat.compatibleSes)) {
    return {
      ok: false,
      status: 'incompatible',
      sesHome: resolved,
      nodePath,
      mcpScript,
      mode,
      source,
      sesVersion: sesVersion || 'unknown',
      compatibleSes: compat.compatibleSes,
      message:
        `本地 SES 版本（${sesVersion || '未知'}）与插件不兼容（要求 >= ${compat.compatibleSes.min} 且 < ${compat.compatibleSes.maxExclusive}）。请升级 SES 或匹配版本的插件。`,
    };
  }
  return {
    ok: true,
    status: 'ok',
    sesHome: resolved,
    nodePath,
    mcpScript,
    mode,
    source,
    sesVersion,
    compatibleSes: compat.compatibleSes,
  };
}

function locateSes(options = {}) {
  const env = options.env || process.env;
  const platform = options.platform || process.platform;
  const homeDir = options.homeDir || os.homedir();
  const pluginRoot = options.pluginRoot || PLUGIN_ROOT;
  const compat = options.compat || readJson(COMPAT_PATH) || {
    pluginVersion: '1.0.3',
    compatibleSes: { min: '0.4.2', maxExclusive: '0.6.0' },
  };

  // 1. 显式环境变量 SES_HOME 优先（缺失/不兼容立即返回，不静默回退到其他目录）
  const envHome = env.SES_HOME?.trim();
  if (envHome) {
    return inspectCandidate(envHome, compat, platform, 'SES_HOME');
  }

  // 2. 用户配置文件 ~/.ses/plugin-config.json 中的 sesHome
  const { configPath, config } = loadPluginConfig(env, homeDir);
  if (typeof config.sesHome === 'string' && config.sesHome.trim()) {
    return inspectCandidate(config.sesHome.trim(), compat, platform, configPath);
  }

  // 3. 自动探测候选目录
  const candidates = options.candidates
    ? options.candidates.map(sesHome => ({ sesHome, source: 'auto' }))
    : validCandidates({ platform, env, homeDir, pluginRoot });
  let firstProblem = null;
  for (const { sesHome, source } of candidates) {
    let real;
    try {
      real = fs.realpathSync(sesHome);
    } catch {
      continue;
    }
    if (isMarketplaceCache(real, env, homeDir)) continue;
    const result = inspectCandidate(sesHome, compat, platform, source);
    if (result.ok) return result;
    firstProblem ??= result;
  }

  if (firstProblem) return firstProblem;

  return {
    ok: false,
    status: 'missing',
    compatibleSes: compat.compatibleSes,
    configPath,
    message:
      `未找到本地 SES 安装目录。请设置环境变量 SES_HOME，或在 ${configPath} 中配置 {"sesHome": "<SES安装目录>"}。` +
      `兼容版本：>= ${compat.compatibleSes.min} 且 < ${compat.compatibleSes.maxExclusive}。`,
  };
}

// Only an explicit CLI action may change user settings. Never execute the chosen
// installation during setup or search arbitrary drive roots for executables.
function setSesHome(input) {
  if (!input?.trim()) throw new Error('用法：node scripts/ses-locate.cjs --set-home "<SES 安装目录>"');
  if (process.env.SES_HOME?.trim()) throw new Error('SES_HOME 已设置且优先级更高，请修改或取消该环境变量。');
  const result = locateSes({ env: { SES_HOME: input } });
  if (!result.ok) throw new Error(result.message);

  const file = getConfigPath();
  const config = fs.existsSync(file) ? readJson(file) : {};
  if (!config || typeof config !== 'object' || Array.isArray(config)) {
    throw new Error('配置文件不是有效的 JSON 对象，未覆盖：' + file);
  }
  config.sesHome = result.sesHome;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temp = file + '.' + process.pid + '.tmp';
  fs.writeFileSync(temp, JSON.stringify(config, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
  try {
    fs.renameSync(temp, file);
  } finally {
    fs.rmSync(temp, { force: true });
  }
}

module.exports = {
  PLUGIN_ROOT,
  getConfigPath,
  loadPluginConfig,
  parseVersion,
  compareVersions,
  isVersionCompatible,
  readSesVersion,
  defaultCandidates,
  locateSes,
};

if (require.main === module) {
  if (process.argv[2] === '--set-home') {
    try {
      setSesHome(process.argv[3]);
    } catch (error) {
      console.error(error.message);
      process.exit(1);
    }
  }
  const result = locateSes();
  if (process.argv.includes('--json')) {
    console.log(JSON.stringify(result, null, 2));
  } else if (result.ok) {
    console.log(`SES 已定位（${result.mode}, v${result.sesVersion}, 来源: ${result.source}）: ${result.sesHome}`);
  } else {
    console.error(`[${result.status}] ${result.message}`);
  }
  process.exitCode = result.ok ? 0 : 1;
}
