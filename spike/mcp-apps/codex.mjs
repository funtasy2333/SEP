// Real Codex app-server, no inference or changes to existing Codex profiles.
import { createServer } from 'node:http'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { createInterface } from 'node:readline'
import { mkdtemp, writeFile, rm } from 'node:fs/promises'
import { tmpdir, platform } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'

const measureTimeout = process.argv.includes('--measure-timeout')
const entry = fileURLToPath(new URL('./probe.mjs', import.meta.url))
const mime = 'text/html;profile=mcp-app'
const uri = 'ui://ses/document-view'
const safeEnv = Object.fromEntries(
  ['PATH', 'TEMP', 'TMP', 'TMPDIR', 'SystemRoot', 'WINDIR', 'PATHEXT', 'LANG']
    .filter((k) => process.env[k])
    .map((k) => [k, process.env[k]]),
)
async function stop(child) {
  if (!child.pid || child.exitCode !== null || child.signalCode) return
  const closed = once(child, 'exit')
  child.stdin.end()
  if (child.spawnfile === process.execPath) child.kill()
  const timer = setTimeout(() => child.kill(), 2000)
  await closed
  clearTimeout(timer)
}
function rpc(child) {
  let seq = 0
  const pending = new Map()
  const lines = createInterface({ input: child.stdout })
  lines.on('line', (line) => {
    const message = JSON.parse(line)
    if (message.method) return
    pending.get(message.id)?.(message)
  })
  child.on('close', () => {
    for (const cb of pending.values()) cb({ error: { code: 'exit' } })
  })
  return (method, params, notify = false) => {
    const id = ++seq
    if (notify) return child.stdin.write(JSON.stringify({ method, params }) + '\n')
    return new Promise((resolve, reject) => {
      const timer = setTimeout(
        () => {
          pending.delete(id)
          reject(new Error(method + ' timeout'))
        },
        method === 'mcpServer/tool/call' && measureTimeout ? 78000 : 20000,
      )
      pending.set(id, (msg) => {
        clearTimeout(timer)
        pending.delete(id)
        if (msg.error)
          reject(
            new Error(
              method +
                ' failed: ' +
                msg.error.code +
                (/timed? ?out|deadline/i.test(msg.error.message) ? ' timeout' : ''),
            ),
          )
        else resolve(msg.result)
      })
      child.stdin.write(JSON.stringify({ id, method, params }) + '\n')
    })
  }
}

// Inspect only the names of our own tools on a loopback Responses request.
// Never log headers, prompts, tool arguments, user configuration, or the request body.
async function localProvider() {
  let observed
  const seen = new Promise((resolve) => {
    observed = resolve
  })
  const http = createServer(async (req, res) => {
    if (req.method !== 'POST' || req.url !== '/v1/responses') return res.writeHead(404).end()
    try {
      const chunks = []
      for await (const chunk of req) chunks.push(chunk)
      const { tools } = JSON.parse(Buffer.concat(chunks).toString())
      const observations = {}
      for (const name of ['ses_stdio', 'ses_http']) {
        const group = tools.find((t) => t.name === 'mcp__' + name)
        const has = (target) =>
          group?.tools?.some((t) => t.name === target) ||
          tools.some((t) => t.name === 'mcp__' + name + '__' + target)
        observations[name] = { modelHasProbe: has('ses_probe'), modelHasAppOnly: has('ses_probe_app') }
      }
      res.writeHead(200, { 'Content-Type': 'text/event-stream' })
      for (const event of [
        { type: 'response.created', response: { id: 'resp_test' } },
        {
          type: 'response.output_item.done',
          item: {
            id: 'msg_test',
            type: 'message',
            role: 'assistant',
            content: [{ type: 'output_text', text: 'OK' }],
          },
        },
        { type: 'response.completed', response: { id: 'resp_test', status: 'completed' } },
      ])
        res.write('data: ' + JSON.stringify(event) + '\n\n')
      res.end()
      observed(observations)
    } catch {
      res.writeHead(400).end()
    }
  })
  http.listen(0, '127.0.0.1')
  await once(http, 'listening')
  return { http, seen, port: http.address().port }
}

async function run(url, declare) {
  const home = await mkdtemp(join(tmpdir(), 'ses-codex-'))
  const names = ['ses_stdio', 'ses_http']
  const env = { ...safeEnv, HOME: home, USERPROFILE: home, CODEX_HOME: home }
  const { http, seen, port } = await localProvider()
  const conf = [
    'model_provider = "probe_local"',
    'model = "gpt-5.4"',
    '[model_providers.probe_local]',
    'name = "Probe local"',
    'wire_api = "responses"',
    'base_url = "http://127.0.0.1:' + port + '/v1"',
    '[mcp_servers.ses_stdio]',
    'command = ' + JSON.stringify(process.execPath),
    'args = ' + JSON.stringify([entry, '--transport', 'stdio']),
    '[mcp_servers.ses_http]',
    'url = ' + JSON.stringify(url),
  ]
  await writeFile(join(home, 'config.toml'), conf.join('\n'))
  const child = spawn('codex', ['app-server', '--stdio'], { env, cwd: home })
  child.stderr.resume()
  try {
    await once(child, 'spawn')
    const call = rpc(child)
    const extensions = declare ? { 'io.modelcontextprotocol/ui': { mimeTypes: [mime] } } : {}
    const { userAgent } = await call('initialize', {
      clientInfo: { name: 'ses_probe_runner', version: '1.0.0' },
      capabilities: { experimentalApi: true, extensions },
    })
    await call('initialized', {}, true)
    const { thread } = await call('thread/start', {
      cwd: home,
      ephemeral: true,
      modelProvider: 'probe_local',
      sandbox: 'read-only',
    })
    const threadId = thread.id
    for (const serverName of names)
      await call('mcpServerStatus/list', { serverName, threadId, detail: 'full' })
    await call('turn/start', { threadId, input: [{ type: 'text', text: 'Reply OK only.' }] })
    const visibility = await Promise.race([
      seen,
      new Promise((_, reject) => {
        setTimeout(() => reject(new Error('No local provider request')), 20000).unref()
      }),
    ])
    for (const server of names) {
      const { data } = await call('mcpServerStatus/list', {
        serverName: server,
        threadId,
        detail: 'full',
      })
      const item = data.find((x) => x.name === server)
      const report = {
        os: platform(),
        host: 'codex app-server',
        version: userAgent?.match(/\d+\.\d+\.\d+/)?.[0],
        transport: server.slice(4),
        clientRequestedUI: declare,
        listed: !!item?.tools?.ses_probe,
        uiMetadata: item?.tools?.ses_probe?._meta?.ui?.resourceUri === uri,
        appOnlyListed: !!item?.tools?.ses_probe_app,
        appVisibility: item?.tools?.ses_probe_app?._meta?.ui?.visibility,
        resources: item?.resources?.length,
      }
      const base = { threadId, server }
      const result = await call('mcpServer/tool/call', {
        ...base,
        tool: 'ses_probe',
        arguments: {},
        _meta: { 'ses/probe': true },
      })
      const read = async (uri) => (await call('mcpServer/resource/read', { ...base, uri })).contents[0]
      const shell = await read(uri)
      const status = await read('ses://probe/status')
      Object.assign(report, visibility[server], result.structuredContent, {
        textMatches: result.content[0].text === JSON.stringify(result.structuredContent),
        resultMeta: result._meta?.['ses/probe'] === true,
        html: shell.mimeType === mime && shell.text.startsWith('<!doctype html>'),
        csp: shell._meta?.ui?.csp?.frameDomains,
        json: JSON.parse(status.text).demo === true,
      })
      console.log(JSON.stringify(report))
      assert.equal(report.uiDeclared, declare)
      assert.equal(report.htmlDeclared, declare)
      assert.equal(report.modelHasProbe, true)
      assert.equal(report.modelHasAppOnly, false)
      assert.equal(report.callsBeforeOpen, 0)
      assert.ok(report.uiMetadata && report.resultMeta && report.requestMeta && report.textMatches)
      assert.deepEqual(report.csp, ['http://localhost:5173', 'http://127.0.0.1:5173'])
      assert.ok(report.listed && report.demo && report.html && report.json)
    }
    if (measureTimeout && declare) {
      await Promise.all(
        names.map(async (server) => {
          const start = Date.now()
          let outcome
          try {
            const result = await call('mcpServer/tool/call', {
              server,
              threadId,
              tool: 'ses_probe',
              arguments: {},
              _meta: { 'ses/probeDelay': true },
            })
            outcome = result.isError
              ? 'tool error'
              : result.structuredContent?.delayed
                ? 'returned'
                : 'delay not acknowledged'
          } catch (e) {
            outcome = e.message
          }
          console.log(
            JSON.stringify({
              os: platform(),
              host: 'codex app-server',
              transport: server.slice(4),
              capability: '65s tool',
              outcome,
              elapsedMs: Date.now() - start,
            }),
          )
        }),
      )
    }
  } finally {
    http.close()
    await stop(child)
    await rm(home, { recursive: true, force: true, maxRetries: 3 })
  }
}

const server = spawn(process.execPath, [entry, '--transport', 'http', '--port', '0'], { env: safeEnv })
try {
  const [line] = await once(server.stderr, 'data')
  const url = String(line).trim()
  assert.match(url, /^http:\/\/127\.0\.0\.1:\d+\/mcp$/)
  server.stderr.pipe(process.stderr)
  await run(url, false)
  await run(url, true)
} finally {
  await stop(server)
}
