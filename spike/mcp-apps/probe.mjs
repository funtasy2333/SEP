// Read-only interoperability probe. No SES process, files or document APIs.
import { createRequire } from 'node:module'
import { createServer } from 'node:http'
import { setTimeout as wait } from 'node:timers/promises'
import { randomUUID } from 'node:crypto'
import { parseArgs } from 'node:util'
import { platform } from 'node:os'
import { readFileSync } from 'node:fs'

const require = createRequire(new URL('../../packages/server/package.json', import.meta.url))
const { Server } = require('@modelcontextprotocol/sdk/server/index.js')
const { StdioServerTransport } = require('@modelcontextprotocol/sdk/server/stdio.js')
const { StreamableHTTPServerTransport } = require('@modelcontextprotocol/sdk/server/streamableHttp.js')
const {
  ListToolsRequestSchema,
  CallToolRequestSchema,
  ListResourcesRequestSchema,
  ListResourceTemplatesRequestSchema,
  ReadResourceRequestSchema,
  McpError,
  ErrorCode,
  isInitializeRequest,
} = require('@modelcontextprotocol/sdk/types.js')

const { values } = parseArgs({
  options: {
    context: { type: 'boolean', default: false },
    transport: { type: 'string', default: 'stdio' },
    port: { type: 'string', default: '3100' },
  },
})
const mode = values.transport
const context = values.context
const uri = context ? 'ui://ses/quote-probe' : 'ui://ses/document-view'
const status = 'ses://probe/status'
const mimeType = 'text/html;profile=mcp-app'
const frameDomains = context ? [] : ['http://localhost:5173', 'http://127.0.0.1:5173']
const shell = readFileSync(new URL(context ? './context.html' : './probe.html', import.meta.url), 'utf8')
const resources = [
  { uri, name: 'SES probe', mimeType },
  ...(context ? [] : [{ uri: status, name: 'Synthetic status', mimeType: 'application/json' }]),
]
const tools = (context ? [{
  name: 'ses_quote_probe',
  description: 'Show the SES native quote test card. The user operates this synthetic probe manually.',
  _meta: { ui: { resourceUri: uri } },
}] : [
  {
    name: 'ses_probe',
    description: 'Show the read-only SES compatibility probe with synthetic data.',
    _meta: { ui: { resourceUri: uri } },
  },
  {
    name: 'ses_probe_app',
    description: 'UI-only echo, synthetic data.',
    _meta: { ui: { visibility: ['app'] } },
  },
]).map((t) => ({
  ...t,
  inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  annotations: { readOnlyHint: true, openWorldHint: false },
}))

async function createProbe(transport) {
  let calls = 0
  const server = new Server(
    { name: context ? 'ses-quote-probe' : 'ses-codex-probe', version: '1.0.0' },
    { capabilities: { tools: {}, resources: {} } },
  )
  const capabilities = () => server.getClientCapabilities()?.extensions?.['io.modelcontextprotocol/ui']
  function record(capability, evidence) {
    const info = server.getClientVersion()
    const safe = (s) => (/^[\w. -]{1,80}$/.test(s ?? '') ? s : 'unknown')
    console.error(
      JSON.stringify({
        os: platform(),
        host: safe(info?.name),
        version: safe(info?.version),
        transport: mode,
        capability,
        outcome: 'observed',
        evidence,
      }),
    )
  }
  server.oninitialized = () =>
    record('initialize', {
      ui: !!capabilities(),
      html: capabilities()?.mimeTypes?.includes(mimeType) ?? false,
    })
  // Deliberately advertise the fixture even without an extension declaration:
  // test whether Codex preserves metadata independently of UI negotiation.
  server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools }))
  server.setRequestHandler(ListResourcesRequestSchema, async () => ({ resources }))
  server.setRequestHandler(ListResourceTemplatesRequestSchema, async () => ({ resourceTemplates: [] }))
  server.setRequestHandler(ReadResourceRequestSchema, async ({ params }) => {
    if (params.uri === uri) {
      record('resources/read', 'html')
      return {
        contents: [
          {
            uri,
            mimeType,
            text: shell,
            _meta: { ui: { csp: { frameDomains, connectDomains: frameDomains } } },
          },
        ],
      }
    }
    if (!context && params.uri === status) {
      record('resources/read', 'json')
      return {
        contents: [
          {
            uri: status,
            mimeType: 'application/json',
            text: JSON.stringify({ demo: true, revision: 1 }),
          },
        ],
      }
    }
    throw new McpError(ErrorCode.InvalidParams, 'Unknown resource')
  })
  server.setRequestHandler(CallToolRequestSchema, async ({ params }, { signal }) => {
    if (!tools.some((t) => t.name === params.name) || Object.keys(params.arguments ?? {}).length)
      return { isError: true, content: [{ type: 'text', text: 'Unknown tool or unexpected arguments' }] }
    record('tools/call', params.name)
    if (context) return { content: [{ type: 'text', text: '请在 SES 引用测试卡片中手动操作。' }] }
    const delayed = params._meta?.['ses/probeDelay'] === true
    if (delayed) await wait(65000, undefined, { signal })
    const data = {
      delayed,
      demo: true,
      callsBeforeOpen: calls++,
      uiDeclared: !!capabilities(),
      htmlDeclared: capabilities()?.mimeTypes?.includes(mimeType) ?? false,
      requestMeta: params._meta?.['ses/probe'] === true,
    }
    return {
      content: [{ type: 'text', text: JSON.stringify(data) }],
      structuredContent: data,
      _meta: { 'ses/probe': true },
    }
  })
  await server.connect(transport)
  return server
}

function startHttp(port) {
  const sessions = new Map()
  const http = createServer(async (req, res) => {
    const fail = (code) => res.writeHead(code).end()
    if (req.headers.host !== '127.0.0.1:' + http.address().port || req.headers.origin !== undefined)
      return fail(403)
    if (req.url !== '/mcp') return fail(404)
    try {
      let body
      if (req.method === 'POST') {
        const parts = []
        let length = 0
        for await (const chunk of req) {
          length += chunk.length
          if (length > 65536) return fail(413)
          parts.push(chunk)
        }
        body = JSON.parse(Buffer.concat(parts).toString())
      }
      const id = req.headers['mcp-session-id']
      let transport = sessions.get(id)
      if (!transport) {
        if (id) return fail(404)
        if (!isInitializeRequest(body)) return fail(400)
        if (sessions.size >= 32) return fail(503)
        transport = new StreamableHTTPServerTransport({
          sessionIdGenerator: randomUUID,
          enableJsonResponse: true,
          onsessioninitialized: (key) => sessions.set(key, transport),
        })
        transport.onclose = () => sessions.delete(transport.sessionId)
        await createProbe(transport)
      }
      await transport.handleRequest(req, res, body)
    } catch {
      if (!res.headersSent) return fail(400)
      res.end()
    }
  })
  http.on('error', (e) => {
    console.error(e.code)
    process.exitCode = 1
  })
  http.listen(port, '127.0.0.1', () => console.error('http://127.0.0.1:' + http.address().port + '/mcp'))
}

if (mode === 'stdio') await createProbe(new StdioServerTransport())
else if (mode === 'http') startHttp(Number(values.port))
else throw new Error('Expected --transport stdio or http')
