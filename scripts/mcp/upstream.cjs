'use strict';

const { lstatSync, readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { isDeepStrictEqual } = require('node:util');
const { profileFor, errorReply, isObject } = require('./discovery.cjs');
const snapshot = require('./snapshot.json');
const endpoint = 'http://127.0.0.1:3000/mcp';
const marker = resolve(__dirname, '../../.ses-run/mcp-instance');
const editors = ['http://127.0.0.1:5173', 'http://[::1]:5173'];

// Never wait for the installer: even a successful rollback may change the
// document a queued call would target. An unreadable lock is not a free lock.
function checkUpgrade(root = resolve(__dirname, '../..')) {
  try {
    lstatSync(resolve(root, '.ses-update/lock'));
  } catch (error) {
    if (error.code === 'ENOENT') return;
  }
  throw Object.assign(Error(hints['ses-upgrading']), { code: 'ses-upgrading' });
}

function matchesFile(file, id) {
  try {
    return (
      typeof id === 'string' &&
      /^[a-f0-9-]{36}$/.test(id) &&
      readFileSync(file, 'utf8') === id
    );
  } catch {
    return false;
  }
}

async function inspect(signal, http = fetch, file = marker) {
  const timeout = AbortSignal.timeout(3000);
  const options = {
    redirect: 'error',
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  };
  async function get(url, html = false) {
    try {
      const r = await http(url, {
        ...options,
        headers: { Accept: html ? 'text/html' : 'application/json' },
      });
      if (
        !r.ok ||
        (html &&
          !/^text\/html(?:;|$)/i.test(r.headers.get('content-type') ?? ''))
      ) {
        await r.body?.cancel();
        throw Error('probe failed');
      }
      if (html)
        return /<title>SES标准化文件编辑系统<\/title>/.test(await r.text());
      return {
        info: JSON.parse(await r.text()),
        local: r.headers.get('x-ses-editor-instance'),
      };
    } catch (e) {
      if (
        e.cause?.code === 'ECONNREFUSED' ||
        (url.startsWith(editors[1]) &&
          ['EAFNOSUPPORT', 'EADDRNOTAVAIL', 'ENETUNREACH'].includes(
            e.cause?.code,
          ))
      )
        return null;
      throw e;
    }
  }
  try {
    const [server, ...pages] = await Promise.all([
      get(endpoint + '/instance'),
      ...editors.map((url) => get(url + '/editor/1', true)),
    ]);
    if (!server && pages.every((p) => p === null)) return { state: 'offline' };
    const info = server?.info;
    if (
      info?.name !== snapshot.serverInfo.name ||
      !matchesFile(file, info.runId)
    )
      return { state: 'foreign' };
    if (
      info.snapshotVersion !== 1 ||
      info.version !== snapshot.serverInfo.version ||
      info.appsEnabled !== (process.env.SES_MCP_APPS?.trim() !== '0')
    )
      return { state: 'incompatible' };
    if (
      !pages.includes(true) ||
      pages.includes(false) ||
      (info.editorFamily === 4 && !pages[0]) ||
      (info.editorFamily === 6 && !pages[1]) ||
      typeof info.portable !== 'boolean'
    )
      return { state: 'foreign' };
    for (const [i, present] of pages.entries()) {
      if (!present) continue;
      const front = await get(
        editors[i] +
          (info.portable ? '/mcp/instance' : '/api/mcp-view/instance'),
      );
      if (
        !isDeepStrictEqual(front?.info, info) ||
        (!info.portable && front.local !== info.runId)
      )
        return { state: 'foreign' };
    }
    return { state: 'ready', runId: info.runId };
  } catch {
    return { state: 'foreign' };
  }
}

const hints = {
  'ses-upgrading':
    'SES 正在升级或回滚，本次请求未执行。请退出 MCP 客户端，等待升级结束后重新连接并核对文档。',
  'ses-offline': 'SES 未运行，请手动启动本目录的 SES。',
  'ses-foreign':
    '无法核实本目录的 SES 服务和编辑器，请检查 3000、5173 端口并手动启动，或配置 HTTP 连接。',
  'ses-incompatible':
    'SES 与工具快照或功能开关不一致，请更新同一目录的 SES 并重启客户端。',
  'ses-unavailable': 'SES 连接失败，请检查服务并重新打开文档。',
  'outcome-unknown': '无法确认操作结果，请先核对目标状态，切勿直接重复操作。',
  cancelled: '请求已取消。',
};
function failure(m, code) {
  const message = hints[code];
  if (m.method === 'tools/call') {
    const text = JSON.stringify({ status: 503, code, message });
    return {
      jsonrpc: '2.0',
      id: m.id,
      result: { isError: true, content: [{ type: 'text', text }] },
    };
  }
  return {
    jsonrpc: '2.0',
    id: m.id,
    error: { code: -32000, message, data: { code } },
  };
}

function permitted(m, profile) {
  if (m.method === 'tools/call')
    return (
      profile.tools.some((t) => t.name === m.params?.name) &&
      (m.params.arguments === undefined || isObject(m.params.arguments))
    );
  if (
    m.method !== 'resources/read' ||
    !profile.capabilities.resources ||
    typeof m.params?.uri !== 'string'
  )
    return false;
  const match =
    /^ses:\/\/(status|view-session|document-preview)\/([1-9][0-9]{0,15})\/[A-Za-z0-9_-]{1,128}(?:\?([^\n]*))?$/.exec(
      m.params.uri,
    );
  if (
    !match ||
    match[0] !== m.params.uri ||
    !Number.isSafeInteger(Number(match[2]))
  )
    return false;
  const [, kind, , query] = match;
  if (kind === 'view-session')
    return /^nonce=[A-Za-z0-9_-]{16,128}$/.test(query);
  return (
    query === undefined ||
    (kind === 'document-preview' && /^cursor=[A-Za-z0-9_-]{1,512}$/.test(query))
  );
}

function createUpstream(hello, { http = fetch, file = marker, root } = {}) {
  const profile = profileFor(hello.params.capabilities, snapshot);
  const version = hello.params.protocolVersion;
  const lifetime = new AbortController();
  let session, opening;

  function send(body, target, signal, ms = 60000) {
    const headers = {
      Accept: 'application/json, text/event-stream',
      'Content-Type': 'application/json',
      'MCP-Protocol-Version': version,
      'X-SES-Instance': target.runId,
    };
    if (target.id) headers['Mcp-Session-Id'] = target.id;
    return http(endpoint, {
      method: body ? 'POST' : 'DELETE',
      body: JSON.stringify(body),
      headers,
      redirect: 'error',
      signal: AbortSignal.any([signal, AbortSignal.timeout(ms)]),
    });
  }

  async function connect(runId) {
    checkUpgrade(root);
    const r = await send(hello, { runId }, lifetime.signal, 10000);
    const id = r.headers.get('mcp-session-id');
    const reply = JSON.parse(await r.text());
    if (
      !r.ok ||
      !id ||
      reply.jsonrpc !== '2.0' ||
      reply.id !== hello.id ||
      reply.result?.protocolVersion !== version ||
      !isDeepStrictEqual(reply.result.serverInfo, snapshot.serverInfo) ||
      !isDeepStrictEqual(reply.result.capabilities, profile.capabilities)
    )
      throw Error('handshake');
    const target = { id, runId };
    checkUpgrade(root);
    const ack = await send(
      { jsonrpc: '2.0', method: 'notifications/initialized' },
      target,
      lifetime.signal,
      10000,
    );
    await ack.body?.cancel();
    if (ack.status !== 202) throw Error('initialized');
    session = target;
  }
  async function current(runId, signal) {
    while (session?.runId !== runId) {
      signal.throwIfAborted();
      if (!matchesFile(file, runId)) throw Error('instance changed');
      // Cancellation belongs to an individual caller, not the shared handshake.
      opening ??= connect(runId).finally(() => {
        opening = undefined;
      });
      await opening;
    }
    return session;
  }

  async function forward(m, signal = lifetime.signal) {
    if (!permitted(m, profile))
      return errorReply(m.id, -32601, 'Method not found');
    let submitted = false;
    try {
      for (let attempt = 0; attempt < 2; attempt++) {
        signal.throwIfAborted();
        checkUpgrade(root);
        const { state, runId } = await inspect(signal, http, file);
        signal.throwIfAborted();
        checkUpgrade(root);
        if (state !== 'ready') return failure(m, 'ses-' + state);
        const target = await current(runId, signal);
        signal.throwIfAborted();
        if (!matchesFile(file, runId)) return failure(m, 'ses-foreign');
        checkUpgrade(root);
        submitted = true;
        const r = await send(m, target, signal);
        const reply = JSON.parse(await r.text());
        if (reply?.jsonrpc !== '2.0') throw Error('invalid response');
        // Only this exact pre-dispatch rejection proves no handler ran.
        if (
          r.status === 404 &&
          (reply.id === null || reply.id === m.id) &&
          !('result' in reply) &&
          reply.error?.code === -32001 &&
          typeof reply.error.message === 'string'
        ) {
          submitted = false;
          if (session === target) session = undefined;
          continue;
        }
        if (!r.ok || reply.id !== m.id) throw Error('invalid response');
        if (
          isObject(reply.error) &&
          Number.isInteger(reply.error.code) &&
          typeof reply.error.message === 'string' &&
          !('result' in reply)
        )
          return reply;
        if (
          !('error' in reply) &&
          Array.isArray(
            reply.result?.[m.method === 'tools/call' ? 'content' : 'contents'],
          )
        )
          return reply;
        throw Error('invalid response');
      }
    } catch (error) {
      if (submitted && m.method === 'tools/call')
        return failure(m, 'outcome-unknown');
      if (error?.code === 'ses-upgrading') return failure(m, error.code);
      if (signal.aborted) return failure(m, 'cancelled');
    }
    return failure(m, 'ses-unavailable');
  }

  async function close() {
    lifetime.abort();
    const target = session;
    session = undefined;
    if (!target || !matchesFile(file, target.runId)) return;
    try {
      const r = await send(undefined, target, AbortSignal.timeout(1500));
      await r.body?.cancel();
    } catch {
      /* Session cleanup is best effort. */
    }
  }
  return {
    forward,
    close,
    probeInstance: async (signal) => (await inspect(signal, http, file)).state,
  };
}
module.exports = {
  checkUpgrade,
  failure,
  permitted,
  createUpstream,
  probeInstance: async (signal) => (await inspect(signal)).state,
};
