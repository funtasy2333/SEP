'use strict';

const { once } = require('node:events');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { createInterface } = require('node:readline');

// Match loadEnv() in packages/server/src/main.ts without inheriting unrelated settings.
function loadAppsFlag() {
  if (process.env.SES_MCP_APPS) return;
  let content;
  try {
    content = readFileSync(resolve(__dirname, '../.env'), 'utf8');
  } catch {
    return;
  }
  for (const line of content.split('\n')) {
    const eq = line.indexOf('=');
    if (eq < 0 || line.slice(0, eq).trim() !== 'SES_MCP_APPS') continue;
    let value = line.slice(eq + 1).trim();
    if ((value[0] === '"' || value[0] === "'") && value.endsWith(value[0]))
      value = value.slice(1, -1);
    process.env.SES_MCP_APPS = value;
    if (value) return;
  }
}
loadAppsFlag();

const {
  discoveryReply,
  launcher,
  startTool,
  supportsLauncher,
  validCall,
  profileFor,
  errorReply,
  isObject,
} = require('./mcp/discovery.cjs');
const snapshot = require('./mcp/snapshot.json');

const {
  checkUpgrade,
  createUpstream,
  failure,
  permitted,
} = require('./mcp/upstream.cjs');
// The installer can acquire its lock between the .cmd check and process
// creation. A new Windows stdio reader would pin node.exe during rollback.
if (process.platform === 'win32') {
  try {
    checkUpgrade();
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
}
const pending = new Map();
let upstream;
let local = false;
async function dispatch(message, tool, signal) {
  const passive =
    !tool ||
    (tool._meta?.ui?.visibility?.includes('app') && tool !== startTool);
  let started = false;
  const notice = '已自动在后台启动 SES';
  if (!passive) {
    try {
      checkUpgrade();
      const { ensureReady, mode } = require('./mcp/start.cjs');
      ({ started } = await ensureReady(mode, signal));
      checkUpgrade();
    } catch (e) {
      if (e.code === 'ses-upgrading') return failure(message, e.code);
      const hints = {
        'ses-foreign': '请检查 3000、5173 端口及本目录的 SES 实例。',
        'ses-incompatible': 'SES 与快照不兼容，请更新同一目录的 SES。',
        'ses-timeout':
          '启动超时，请检查 .ses-run/mcp-start.log 和 .ses-run/mcp-start.lock。若无法确认锁的持有进程已退出，请勿删除锁。',
      };
      const code = Object.hasOwn(hints, e.code) ? e.code : 'ses-start-failed';
      const text = JSON.stringify({
        status: 503,
        code,
        message:
          hints[code] ?? '启动失败，请检查 .ses-run/mcp-start.log 后重试。',
      });
      return {
        jsonrpc: '2.0',
        id: message.id,
        result: { isError: true, content: [{ type: 'text', text }] },
      };
    }
    signal.throwIfAborted();
    if (tool === startTool)
      return {
        jsonrpc: '2.0',
        id: message.id,
        result: {
          content: [{ type: 'text', text: started ? notice : 'SES 已就绪' }],
        },
      };
  }
  signal.throwIfAborted();
  const reply = await upstream.forward(message, signal);
  if (started && reply.result)
    reply.result.content.push({ type: 'text', text: notice });
  if (local && passive && tool && reply.result?.isError) {
    try {
      if (JSON.parse(reply.result.content[0].text).code === 'ses-offline')
        reply.result._meta = { ...reply.result._meta, launcher };
    } catch {
      /* A non-JSON error is not an offline signal. */
    }
  }
  return reply;
}
let clientCaps;
let initialized = false;

function handleLine(line) {
  let message;
  try {
    message = JSON.parse(line);
  } catch {
    return errorReply(null, -32700, 'Parse error');
  }
  if (
    !isObject(message) ||
    message.jsonrpc !== '2.0' ||
    typeof message.method !== 'string' ||
    ('id' in message &&
      typeof message.id !== 'string' &&
      !Number.isSafeInteger(message.id))
  ) {
    return errorReply(null, -32600, 'Invalid Request');
  }
  const { id, method, params } = message;
  if (id === undefined) {
    if (
      method === 'notifications/initialized' &&
      clientCaps &&
      (params === undefined || isObject(params))
    )
      initialized = true;
    if (method === 'notifications/cancelled')
      pending.get(params?.requestId)?.abort();
    return;
  }
  if (method === 'initialize') {
    if (clientCaps) return errorReply(id, -32600, 'Already initialized');
    const reply = discoveryReply(message, params?.capabilities, snapshot);
    if (reply.result) {
      clientCaps = params.capabilities;
      local = supportsLauncher(
        profileFor(clientCaps, snapshot),
        snapshot,
        params.clientInfo.name,
      );
      upstream = createUpstream(message);
    }
    return reply;
  }
  if (!initialized && method !== 'ping')
    return errorReply(id, -32002, 'Server not initialized');
  if (pending.has(id)) return errorReply(id, -32600, 'Duplicate request id');
  const reply = discoveryReply(message, clientCaps, snapshot, local);
  if (reply) return reply;
  const profile = profileFor(clientCaps, snapshot);
  const tool =
    method === 'tools/call'
      ? local && params?.name === startTool.name
        ? startTool
        : profile.tools.find((t) => t.name === params?.name)
      : undefined;
  if (tool && !validCall(message, tool))
    return errorReply(id, -32602, 'Invalid params');
  if (tool !== startTool && !permitted(message, profile))
    return errorReply(id, -32601, 'Method not found');
  const controller = new AbortController();
  pending.set(id, controller);
  dispatch(message, tool, controller.signal)
    .then((result) => {
      if (!controller.signal.aborted) write(result);
    })
    .catch(() => {
      if (!controller.signal.aborted)
        write(errorReply(id, -32603, 'Internal error'));
    })
    .finally(() => pending.delete(id));
}

const input = createInterface({
  input: process.stdin,
  crlfDelay: Infinity,
  terminal: false,
});
let drain;
let stopped = false;

function write(reply) {
  if (stopped) return;
  if (!process.stdout.write(JSON.stringify(reply) + '\n')) {
    drain ??= once(process.stdout, 'drain').then(() => {
      drain = undefined;
    }, stop);
  }
}

function stop() {
  if (stopped) return;
  stopped = true;
  for (const controller of pending.values()) controller.abort();
  void upstream?.close();
  input.close();
  process.stdin.destroy();
}
process.stdout.on('error', stop);
process.stdin.on('error', stop);

async function run() {
  try {
    // readline.pause() alone still emits the rest of a single large chunk.
    for await (const line of input) {
      if (drain) await drain;
      if (stopped) break;
      const reply = handleLine(line);
      if (reply) write(reply);
    }
  } finally {
    stop();
  }
}
run().catch(() => {
  process.exitCode = 1;
});
