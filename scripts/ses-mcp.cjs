'use strict';

const { createInterface } = require('node:readline');
const { discoveryReply, errorReply, isObject } = require('./mcp/discovery.cjs');
const snapshot = require('./mcp/snapshot.json');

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
    // Synchronous discovery has no outstanding work to cancel.
    return;
  }
  if (method === 'initialize') {
    if (clientCaps) return errorReply(id, -32600, 'Already initialized');
    const reply = discoveryReply(message, params?.capabilities, snapshot);
    if (reply.result) clientCaps = params.capabilities;
    return reply;
  }
  if (!initialized && method !== 'ping')
    return errorReply(id, -32002, 'Server not initialized');
  return (
    discoveryReply(message, clientCaps, snapshot) ??
    errorReply(id, -32601, 'Method not found')
  );
}

const input = createInterface({
  input: process.stdin,
  crlfDelay: Infinity,
  terminal: false,
});
input.on('line', (line) => {
  const reply = handleLine(line);
  if (reply) process.stdout.write(JSON.stringify(reply) + '\n');
});
