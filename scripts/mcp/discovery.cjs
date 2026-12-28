'use strict';

const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');

// Match loadEnv() in packages/server/src/main.ts without inheriting unrelated settings.
function loadAppsFlag() {
  if (process.env.SES_MCP_APPS) return;
  let content;
  try {
    content = readFileSync(resolve(__dirname, '../../.env'), 'utf8');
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

function profileFor(caps, snapshot) {
  if (process.env.SES_MCP_APPS?.trim() === '0') return snapshot.disabled;
  const mimeTypes = caps?.extensions?.['io.modelcontextprotocol/ui']?.mimeTypes;
  return Array.isArray(mimeTypes) &&
    mimeTypes.includes('text/html;profile=mcp-app')
    ? snapshot.ui
    : snapshot.text;
}

function errorReply(id, code, message) {
  return { jsonrpc: '2.0', id, error: { code, message } };
}

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

// Undefined leaves the request for the live session. Never contact it here.
function discoveryReply(request, clientCaps, snapshot, local = false) {
  const { id, method, params } = request;
  const result = (value) => ({ jsonrpc: '2.0', id, result: value });
  const invalid = () => errorReply(id, -32602, 'Invalid params');
  if (params !== undefined && !isObject(params)) return invalid();
  const profile = profileFor(clientCaps, snapshot);
  switch (method) {
    case 'initialize': {
      if (!snapshot.protocolVersions.includes(params?.protocolVersion))
        return errorReply(id, -32602, 'Unsupported protocol version');
      if (
        !isObject(params.capabilities) ||
        typeof params.clientInfo?.name !== 'string' ||
        typeof params.clientInfo?.version !== 'string'
      )
        return invalid();
      return result({
        protocolVersion: params.protocolVersion,
        serverInfo: snapshot.serverInfo,
        instructions: snapshot.instructions,
        capabilities: profile.capabilities,
      });
    }
    case 'ping':
      return result({});
    case 'tools/list':
      return result({
        tools: local ? [...profile.tools, startTool] : profile.tools,
      });
    case 'resources/list':
    case 'resources/templates/list':
    case 'resources/read':
      if (!profile.capabilities.resources)
        return errorReply(id, -32601, 'Method not found');
      if (method === 'resources/list')
        return result({ resources: profile.resources });
      if (method === 'resources/templates/list')
        return result({ resourceTemplates: profile.resourceTemplates });
      if (typeof params?.uri !== 'string') return invalid();
      if (local && params.uri === 'ses://launcher')
        return result({
          contents: [
            {
              uri: params.uri,
              mimeType: 'application/json',
              text: JSON.stringify(launcher),
            },
          ],
        });
      if (params.uri === profile.shell.contents[0].uri)
        return result(profile.shell);
  }
}

const launcher = { version: 1, tool: 'start_ses' };
const startTool = {
  name: launcher.tool,
  description: '用户点击启动按钮后，在后台启动本目录的 SES。',
  inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  _meta: { ui: { visibility: ['app'] } },
};
function supportsLauncher(profile, snapshot, name) {
  return (
    profile === snapshot.ui &&
    ['antigravity-client', 'codex-mcp-client'].includes(name)
  );
}

// The offline launcher ships without npm dependencies. Validate the schema
// vocabulary used by the bundled tools before doing any work on their behalf.
function matches(value, s) {
  if (s.enum && !s.enum.includes(value)) return false;
  if (
    s.oneOf &&
    s.oneOf.filter((option) => matches(value, option)).length !== 1
  )
    return false;
  if (s.anyOf && !s.anyOf.some((option) => matches(value, option)))
    return false;
  if (
    s.required &&
    (!isObject(value) || !s.required.every((k) => Object.hasOwn(value, k)))
  )
    return false;
  const type =
    s.type ?? (s.properties || s.minProperties ? 'object' : undefined);
  switch (type) {
    case undefined:
      return true;
    case 'integer':
      return (
        Number.isSafeInteger(value) &&
        value >= (s.minimum ?? -Infinity) &&
        value <= (s.maximum ?? Infinity)
      );
    case 'number':
      return (
        Number.isFinite(value) &&
        value >= (s.minimum ?? -Infinity) &&
        value <= (s.maximum ?? Infinity)
      );
    case 'boolean':
      return typeof value === 'boolean';
    case 'null':
      return value === null;
    case 'string':
      return (
        typeof value === 'string' &&
        (!s.minLength || [...value].length >= s.minLength) &&
        (!s.maxLength || [...value].length <= s.maxLength) &&
        (!s.pattern || new RegExp(s.pattern).test(value))
      );
    case 'array':
      return (
        Array.isArray(value) &&
        value.length >= (s.minItems ?? 0) &&
        value.length <= (s.maxItems ?? Infinity) &&
        (!s.items || value.every((item) => matches(item, s.items)))
      );
    case 'object':
      return (
        isObject(value) &&
        Object.keys(value).length >= (s.minProperties ?? 0) &&
        Object.entries(value).every(([key, v]) =>
          Object.hasOwn(s.properties ?? {}, key)
            ? matches(v, s.properties[key])
            : s.additionalProperties !== false,
        )
      );
    default:
      return false;
  }
}

function validCall(m, tool) {
  const p = m.params;
  if (
    'result' in m ||
    'error' in m ||
    Object.keys(p).some((k) => !['name', 'arguments', '_meta'].includes(k))
  )
    return false;
  if (p._meta !== undefined && !isObject(p._meta)) return false;
  const token = p._meta?.progressToken;
  if (
    token !== undefined &&
    typeof token !== 'string' &&
    !Number.isFinite(token)
  )
    return false;
  const args = p.arguments === undefined ? {} : p.arguments;
  if (!matches(args, tool.inputSchema)) return false;
  if (
    tool.name === 'create_document' &&
    (!args.titleCn.trim() || (!args.templateId && !args.standardType))
  )
    return false;
  // These template fields allow strings in the snapshot but require nonblank values.
  for (const id of [args.templateId, args.fromTemplateId]) {
    if (typeof id === 'string' && !id.trim()) return false;
  }
  if (tool.name === 'get_template' && args.nodeId && args.container)
    return false;
  if (
    tool.name === 'get_authoring_reference' &&
    args.topic !== undefined &&
    args.topics !== undefined
  )
    return false;
  if (
    ['create_template', 'update_template'].includes(tool.name) &&
    args.name !== undefined &&
    !args.name.trim()
  )
    return false;
  if (
    tool.name === 'create_template' &&
    !args.baseType &&
    !args.fromDocumentId &&
    !args.fromTemplateId
  )
    return false;
  if (args.nodeId !== undefined && !args.nodeId.trim()) return false;
  if (
    tool.name === 'get_node' &&
    Boolean(args.nodeId) === Boolean(args.container)
  )
    return false;
  if (args.operations !== undefined) {
    // The published operation schema describes these conditional fields in prose.
    return args.operations.every((op) => {
      if (op.op !== 'insert' && !op.nodeId?.trim()) return false;
      if (
        ['insert', 'move'].includes(op.op) &&
        (!op.parent?.trim() || !op.position)
      )
        return false;
      if (['insert', 'replace'].includes(op.op) && !op.content) return false;
      return op.op !== 'patch_table' || !!op.patches;
    });
  }
  return true;
}

module.exports = {
  loadAppsFlag,
  discoveryReply,
  profileFor,
  errorReply,
  isObject,
  launcher,
  startTool,
  supportsLauncher,
  validCall,
};
