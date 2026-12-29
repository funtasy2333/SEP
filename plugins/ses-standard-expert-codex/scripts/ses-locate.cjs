'use strict';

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

function defaultCandidates({ platform = process.platform, env = process.env, homeDir = os.homedir(), pluginRoot = PLUGIN_ROOT } = {}) {
  const candidates = [];
  // Windows 启动器在就绪后记录路径。搬迁或卸载留下的旧记录不阻断后续探测。
  if (platform === 'win32') {
    const lastHome = readJson(path.join(homeDir, '.ses', 'last-install.json'))?.sesHome;
    if (typeof lastHome === 'string' && path.isAbsolute(lastHome)) candidates.push(lastHome);
  }
  // 若插件位于 SEP 源码仓库内（plugins/ses-standard-expert），自动探测仓库根目录
  const repoCandidate = path.resolve(pluginRoot, '../..');
  if (fs.existsSync(path.join(repoCandidate, 'scripts', 'ses-mcp.cjs'))) {
    candidates.push(repoCandidate);
  }
  if (platform === 'win32') {
    const localAppData = env.LOCALAPPDATA || path.win32.join(homeDir, 'AppData', 'Local');
    const programFiles = env.ProgramFiles || 'C:\\Program Files';
    candidates.push(
      path.win32.join(localAppData, 'SES'),
      path.win32.join(homeDir, 'SES'),
      path.win32.join(programFiles, 'SES'),
    );
  } else {
    candidates.push(
      path.join(homeDir, 'Applications', 'SES'),
      '/Applications/SES',
      path.join(homeDir, 'SES'),
    );
  }
  return candidates;
}

function resolveNodeForSes(sesHome, platform = process.platform) {
  const bundled = path.join(
    sesHome,
    '.ses-runtime',
    platform === 'win32' ? 'node.exe' : 'node',
  );
  if (fs.existsSync(bundled)) {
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
  if (!fs.existsSync(mcpScript)) {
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
    pluginVersion: '1.0.1',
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
  const candidates = options.candidates || defaultCandidates({ platform, env, homeDir, pluginRoot });
  let firstProblem = null;
  for (const candidate of candidates) {
    if (!fs.existsSync(candidate)) continue;
    const result = inspectCandidate(candidate, compat, platform, 'auto');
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
