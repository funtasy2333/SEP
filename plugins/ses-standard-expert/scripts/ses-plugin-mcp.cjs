#!/usr/bin/env node
'use strict';

/**
 * SES 插件 MCP stdio 桥接入口。
 *
 * 1. 若本地 SES 已定位且版本兼容，直接以参数数组委托给 `<SES_HOME>/scripts/ses-mcp.cjs`
 *    （完整保留 #163 离线发现、按需启动、MCP Apps 卡片、升级锁校验与信号转发）。
 * 2. 若本地 SES 缺失或版本不兼容，绝不崩溃：使用插件随包 `scripts/snapshot.json`
 *    正常完成工具/资源离线发现（绝不启动 SES）。
 * 3. 仅当宿主发起业务 `tools/call` 时，再次动态尝试 `locateSes()`；若仍不可用，
 *    返回结构化 `isError: true` JSON（503 `ses-not-found` / `ses-version-mismatch`）。
 */

const { spawn } = require('node:child_process');
const { createInterface } = require('node:readline');
const { locateSes } = require('./ses-locate.cjs');
const { discoveryReply, errorReply, isObject } = require('./discovery-lite.cjs');
const snapshot = require('./snapshot.json');

const initial = locateSes();

if (initial.ok) {
  const child = spawn(initial.nodePath, [initial.mcpScript], {
    cwd: initial.sesHome,
    stdio: 'inherit',
    shell: false,
    windowsHide: true,
    env: process.env,
  });
  const forward = (sig) => {
    if (!child.killed) child.kill(sig);
  };
  process.on('SIGINT', () => forward('SIGINT'));
  process.on('SIGTERM', () => forward('SIGTERM'));
  child.once('error', (err) => {
    console.error(`无法启动 SES MCP 桥接进程：${err.message}`);
    process.exit(1);
  });
  child.once('exit', (code, signal) => {
    if (signal) process.kill(process.pid, signal);
    process.exit(code ?? 0);
  });
} else {
  runFallbackMode(initial);
}

function runFallbackMode(lastDiagnosis) {
  let clientCaps;
  let initialized = false;
  let pendingInit;
  let delegatedChild;
  let delegatedReady = false;
  let hostClosed = false;
  const queuedLines = [];

  const write = (reply) => {
    process.stdout.write(JSON.stringify(reply) + '\n');
  };

  function unavailableResult(id, diag) {
    const code = diag.status === 'incompatible' ? 'ses-version-mismatch' : 'ses-not-found';
    const text = JSON.stringify({
      status: 503,
      code,
      sesStatus: diag.status,
      ...(diag.sesHome ? { sesHome: diag.sesHome } : {}),
      ...(diag.sesVersion ? { sesVersion: diag.sesVersion } : {}),
      ...(diag.compatibleSes ? { compatibleSes: diag.compatibleSes } : {}),
      message: diag.message,
    });
    return {
      jsonrpc: '2.0',
      id,
      result: { isError: true, content: [{ type: 'text', text }] },
    };
  }

  function promoteToChild(diag, line) {
    delegatedChild = spawn(diag.nodePath, [diag.mcpScript], {
      cwd: diag.sesHome,
      stdio: ['pipe', 'pipe', 'inherit'],
      shell: false,
      windowsHide: true,
      env: process.env,
    });
    delegatedChild.stdin.on('error', () => {
      /* Child may exit before queued writes flush. */
    });
    delegatedChild.once('error', (err) => {
      console.error(`无法启动 SES MCP 桥接进程：${err.message}`);
      process.exit(1);
    });
    let initHandled = false;
    const childRl = createInterface({ input: delegatedChild.stdout, crlfDelay: Infinity });
    childRl.on('line', (childLine) => {
      if (!initHandled) {
        initHandled = true;
        delegatedReady = true;
        delegatedChild.stdin.write(
          JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n',
        );
        delegatedChild.stdin.write(line + '\n');
        while (queuedLines.length > 0) {
          delegatedChild.stdin.write(queuedLines.shift() + '\n');
        }
        if (hostClosed) {
          delegatedChild.stdin.end();
        }
        return;
      }
      process.stdout.write(childLine + '\n');
    });
    delegatedChild.once('exit', (code, signal) => {
      if (signal) process.kill(process.pid, signal);
      process.exit(code ?? 0);
    });
    delegatedChild.stdin.write(JSON.stringify(pendingInit) + '\n');
  }

  const input = createInterface({
    input: process.stdin,
    crlfDelay: Infinity,
    terminal: false,
  });

  const forwardSignal = (sig) => {
    if (delegatedChild && !delegatedChild.killed) {
      delegatedChild.kill(sig);
    } else {
      input.close();
      process.exit(0);
    }
  };
  process.on('SIGINT', () => forwardSignal('SIGINT'));
  process.on('SIGTERM', () => forwardSignal('SIGTERM'));

  input.on('close', () => {
    hostClosed = true;
    if (delegatedChild && delegatedReady) {
      delegatedChild.stdin.end();
    }
  });

  input.on('line', (line) => {
    if (delegatedChild) {
      if (delegatedReady) delegatedChild.stdin.write(line + '\n');
      else queuedLines.push(line);
      return;
    }

    let message;
    try {
      message = JSON.parse(line);
    } catch {
      write(errorReply(null, -32700, 'Parse error'));
      return;
    }
    if (!isObject(message) || message.jsonrpc !== '2.0' || typeof message.method !== 'string') {
      write(errorReply(null, -32600, 'Invalid Request'));
      return;
    }
    const { id, method, params } = message;
    if (id === undefined) {
      if (method === 'notifications/initialized' && clientCaps) initialized = true;
      return;
    }
    if (method === 'initialize') {
      if (clientCaps) {
        write(errorReply(id, -32600, 'Already initialized'));
        return;
      }
      const reply = discoveryReply(message, params?.capabilities, snapshot);
      if (reply.result) {
        clientCaps = params.capabilities;
        pendingInit = message;
      }
      write(reply);
      return;
    }
    if (!initialized && method !== 'ping') {
      write(errorReply(id, -32002, 'Server not initialized'));
      return;
    }
    const reply = discoveryReply(message, clientCaps, snapshot);
    if (reply) {
      write(reply);
      return;
    }
    if (method === 'tools/call') {
      const diag = locateSes();
      if (diag.ok && pendingInit) {
        promoteToChild(diag, line);
        return;
      }
      write(unavailableResult(id, diag || lastDiagnosis));
      return;
    }
    write(errorReply(id, -32601, 'Method not found'));
  });
}
