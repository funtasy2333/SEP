'use strict';
const fs = require('node:fs');
const { join, resolve, win32 } = require('node:path');
const { randomUUID } = require('node:crypto');
const { spawn } = require('node:child_process');
const { setTimeout: delay } = require('node:timers/promises');
const { checkUpgrade, probeInstance } = require('./upstream.cjs');

const base = resolve(__dirname, '../..');
const mode = fs.existsSync(
  join(
    base,
    '.ses-runtime',
    process.platform === 'win32' ? 'node.exe' : 'node',
  ),
)
  ? 'portable'
  : 'source';

function command(platform) {
  // Use a constant relative path with a fixed cwd. No shell interpolation of paths or RPC arguments.
  return platform === 'win32'
    ? [
        win32.join(
          process.env.SystemRoot || 'C:\\Windows',
          'System32',
          'WindowsPowerShell',
          'v1.0',
          'powershell.exe',
        ),
        [
          '-NoLogo',
          '-NoProfile',
          '-NonInteractive',
          '-ExecutionPolicy',
          'Bypass',
          '-File',
          'scripts\\ses-windows.ps1',
          'start',
        ],
      ]
    : ['/bin/bash', ['scripts/ses-local.sh', 'start']];
}
function launch(root) {
  const [file, args] = command(process.platform);
  const log = fs.openSync(join(root, '.ses-run/mcp-start.log'), 'a');
  try {
    checkUpgrade(root);
    const child = spawn(file, args, {
      cwd: root,
      detached: process.platform !== 'win32',
      windowsHide: true,
      stdio: ['ignore', log, log],
      env: {
        ...process.env,
        SES_NO_PAUSE: '1',
        SES_NO_OPEN: '1',
        SES_NO_SHORTCUT: '1',
      },
    });
    child.unref();
    return new Promise((resolve) => {
      child.once('error', () => resolve(1));
      child.once('exit', (code) => resolve(code ?? 1));
    });
  } finally {
    fs.closeSync(log);
  }
}

function manualStart(run) {
  if (fs.existsSync(join(run, 'start.lock'))) return true;
  if (process.platform !== 'win32') return false;
  // PowerShell retains launcher.lock after closing its FileShare.None handle.
  try {
    fs.closeSync(fs.openSync(join(run, 'launcher.lock'), 'r+'));
    return false;
  } catch (e) {
    if (e.code === 'ENOENT') return false;
    if (e.code === 'EBUSY' || e.code === 'EACCES') return true;
    throw e;
  }
}

// Only the winner of unlink(unique owner) may remove the now-empty directory.
// A delayed reaper can never unlink a replacement owner's marker.
function release(lock, owner) {
  try {
    fs.unlinkSync(join(lock, owner));
    fs.rmdirSync(lock);
  } catch (e) {
    if (e.code !== 'ENOENT') throw e;
  }
}
// A peer may have removed its lock while Windows still has a directory
// handle open. Keep waiting within the existing deadline, never assume ownership.
function lockBusy(error) {
  return ['EPERM', 'EACCES', 'EBUSY'].includes(error.code);
}
function peerLock(lock) {
  try {
    fs.lstatSync(lock);
    return true;
  } catch (error) {
    if (error.code === 'ENOENT') return false;
    if (lockBusy(error)) return true;
    throw error;
  }
}
function reap(lock) {
  let files;
  try {
    files = fs.readdirSync(lock);
  } catch (err) {
    if (err.code === 'ENOENT' || lockBusy(err)) return;
    throw err;
  }
  const match =
    files.length === 1 && /^([1-9]\d*)-\d+-[a-f0-9-]{36}$/.exec(files[0]);
  if (match) {
    try {
      process.kill(Number(match[1]), 0);
    } catch (err) {
      if (err.code === 'ESRCH') release(lock, files[0]);
    }
  }
}
function acquire(lock) {
  const owner = process.pid + '-' + Date.now() + '-' + randomUUID();
  try {
    fs.mkdirSync(lock);
  } catch (e) {
    if (lockBusy(e)) return;
    if (e.code !== 'EEXIST') throw e;
    reap(lock);
    return;
  }
  try {
    fs.writeFileSync(join(lock, owner), '', { flag: 'wx' });
  } catch (error) {
    // Only undo our mkdir. Never remove a marker we failed to publish.
    try {
      fs.rmdirSync(lock);
    } catch {
      // A nonempty or inaccessible lock must be inspected manually.
    }
    throw error;
  }
  return () => release(lock, owner);
}

function createStarter({
  root = base,
  probe = probeInstance,
  launch: spawnStart = launch,
  now = () => performance.now(),
  sleep = delay,
} = {}) {
  const run = join(root, '.ses-run'),
    lock = join(run, 'mcp-start.lock');
  let pending;
  function fail(code) {
    throw Object.assign(Error(code), { code });
  }
  async function runStart(mode, job) {
    const signal = job.controller.signal;
    const budget = mode === 'portable' ? 60000 : 300000;
    const end = now() + budget;
    const timer = AbortSignal.timeout(budget);
    const active = AbortSignal.any([signal, timer]);
    let unlock,
      started = false,
      exit;
    try {
      while (true) {
        signal.throwIfAborted();
        if (now() >= end || timer.aborted) fail('ses-timeout');
        checkUpgrade(root);
        const state = await probe(active);
        checkUpgrade(root);
        signal.throwIfAborted();
        if (now() >= end || timer.aborted) fail('ses-timeout');
        if (state === 'incompatible') fail('ses-incompatible');
        const manual = manualStart(run);
        const peer = !unlock && peerLock(lock);
        if (peer) reap(lock);
        // A launcher may still roll back both servers after the ports become ready.
        if (!manual && !peer) {
          if (exit !== undefined && exit !== 0) fail('ses-start-failed');
          if (state === 'ready' && (!started || exit === 0)) return { started };
          if (!started) {
            if (state === 'foreign') {
              fail('ses-foreign');
            } else if (state === 'offline') {
              if (!unlock) {
                fs.mkdirSync(run, { recursive: true });
                unlock = acquire(lock);
                if (unlock) continue; // Re-probe after election, including the manual launcher.
              } else {
                started = job.launched = true;
                spawnStart(root).then((code) => {
                  exit = code;
                });
              }
            } else fail('ses-unavailable');
          }
        }
        await sleep(Math.min(250, end - now()), undefined, { signal: active });
      }
    } catch (e) {
      if (timer.aborted) fail('ses-timeout');
      throw e;
    } finally {
      unlock?.();
    }
  }
  return async function ensureReady(mode, signal) {
    signal.throwIfAborted();
    checkUpgrade(root);
    if (!pending || pending.controller.signal.aborted) {
      const controller = new AbortController();
      const job = { controller, waiters: 0, claimed: false };
      pending = job;
      job.promise = runStart(mode, job).finally(() => {
        if (pending === job) pending = undefined;
      });
    }
    const job = pending;
    job.waiters++;
    const leave = () => {
      if (--job.waiters === 0 && !job.launched) job.controller.abort();
    };
    let abort;
    const cancelled = new Promise((_, reject) => {
      abort = () => reject(signal.reason);
      signal.addEventListener('abort', abort, { once: true });
    });
    try {
      const result = await Promise.race([job.promise, cancelled]);
      signal.throwIfAborted();
      const started = result.started && !job.claimed;
      if (started) job.claimed = true;
      return { started };
    } finally {
      signal.removeEventListener('abort', abort);
      leave();
    }
  };
}
module.exports = { mode, command, createStarter, ensureReady: createStarter() };
