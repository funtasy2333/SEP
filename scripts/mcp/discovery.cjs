'use strict';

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
function discoveryReply(request, clientCaps, snapshot) {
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
      return result({ tools: profile.tools });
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
      if (params.uri === profile.shell.contents[0].uri)
        return result(profile.shell);
  }
}

module.exports = { discoveryReply, profileFor, errorReply, isObject };
