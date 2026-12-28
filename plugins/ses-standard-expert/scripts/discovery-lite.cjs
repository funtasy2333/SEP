'use strict';

/**
 * 精简离线发现器：当本地 SES 缺失或版本不兼容时，基于随包 `snapshot.json`
 * 正常响应 initialize / ping / tools/list / resources/list / resources/read(shell)，
 * 确保插件在无 SES 环境下依然可用且不启动任何子进程。
 */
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

function discoveryReply(request, clientCaps, snapshot) {
  const { id, method, params } = request;
  const result = (value) => ({ jsonrpc: '2.0', id, result: value });
  const invalid = () => errorReply(id, -32602, 'Invalid params');
  if (params !== undefined && !isObject(params)) return invalid();
  const profile = profileFor(clientCaps, snapshot);
  switch (method) {
    case 'initialize': {
      if (!snapshot.protocolVersions.includes(params?.protocolVersion)) {
        return errorReply(id, -32602, 'Unsupported protocol version');
      }
      if (
        !isObject(params.capabilities) ||
        typeof params.clientInfo?.name !== 'string' ||
        typeof params.clientInfo?.version !== 'string'
      ) {
        return invalid();
      }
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
      if (!profile.capabilities.resources) {
        return errorReply(id, -32601, 'Method not found');
      }
      return result({ resources: profile.resources });
    case 'resources/templates/list':
      if (!profile.capabilities.resources) {
        return errorReply(id, -32601, 'Method not found');
      }
      return result({ resourceTemplates: profile.resourceTemplates });
    case 'resources/read':
      if (!profile.capabilities.resources) {
        return errorReply(id, -32601, 'Method not found');
      }
      if (typeof params?.uri !== 'string') return invalid();
      if (profile.shell?.contents?.[0]?.uri === params.uri) {
        return result(profile.shell);
      }
      return errorReply(id, -32002, 'Resource unavailable while SES is not connected');
    default:
      return undefined;
  }
}

module.exports = { profileFor, errorReply, isObject, discoveryReply };
