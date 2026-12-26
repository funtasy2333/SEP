'use strict';

const { once } = require('node:events');
const { createInterface } = require('node:readline');
const {
  discoveryReply,
  profileFor,
  errorReply,
  isObject,
} = require('./mcp/discovery.cjs');
const snapshot = require('./mcp/snapshot.json');

const { createUpstream, permitted } = require('./mcp/upstream.cjs');
const pending = new Map();
let upstream;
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
      upstream = createUpstream(message);
    }
    return reply;
  }
  if (!initialized && method !== 'ping')
    return errorReply(id, -32002, 'Server not initialized');
  if (pending.has(id)) return errorReply(id, -32600, 'Duplicate request id');
  const reply = discoveryReply(message, clientCaps, snapshot);
  if (reply) return reply;
  if (!permitted(message, profileFor(clientCaps, snapshot)))
    return errorReply(id, -32601, 'Method not found');
  const controller = new AbortController();
  pending.set(id, controller);
  upstream
    .forward(message, controller.signal)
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
