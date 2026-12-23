import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createRequire } from 'node:module'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { once } from 'node:events'
import { createServer } from 'node:net'

const require = createRequire(new URL('../../packages/server/package.json', import.meta.url))
const { Client } = require('@modelcontextprotocol/sdk/client/index.js')
const { StdioClientTransport } = require('@modelcontextprotocol/sdk/client/stdio.js')
const { StreamableHTTPClientTransport } = require('@modelcontextprotocol/sdk/client/streamableHttp.js')
const entry = fileURLToPath(new URL('./probe.mjs', import.meta.url))

for (const mode of ['stdio', 'http']) {
  test('probe never starts SES on discovery / ' + mode, { timeout: 12000 }, async (t) => {
    const client = new Client({ name: 'ses-test', version: '1' })
    const guard = fileURLToPath(new URL('./no-spawn.cjs', import.meta.url))
    const args = ['--require', guard, entry, '--transport', mode]
    let transport
    if (mode === 'stdio') {
      transport = new StdioClientTransport({ command: process.execPath, args })
    } else {
      const child = spawn(process.execPath, [...args, '--port', '0'])
      t.after(() => child.kill())
      const data = await Promise.race([
        once(child.stderr, 'data').then(([buf]) => String(buf)),
        once(child, 'exit').then(() => ''),
      ])
      const [, url] = data.match(/(http:\/\/127\.0\.0\.1:\d+\/mcp)/) || []
      assert.ok(url, data)
      transport = new StreamableHTTPClientTransport(new URL(url))
      const response = await fetch(url, { headers: { origin: 'https://example.org' } })
      assert.equal(response.status, 403)
    }
    t.after(() => client.close())
    await client.connect(transport)
    const { tools } = await client.listTools()
    const uri = tools.find((t) => t.name === 'ses_probe')._meta.ui.resourceUri
    assert.equal(uri, 'ui://ses/document-view')
    assert.deepEqual(tools.find((t) => t.name === 'ses_probe_app')._meta.ui.visibility, ['app'])
    assert.ok((await client.listResources()).resources.some((r) => r.uri === uri))
    const shell = (await client.readResource({ uri })).contents[0]
    assert.equal(shell.mimeType, 'text/html;profile=mcp-app')
    assert.ok(Buffer.byteLength(shell.text) < 256000)
    assert.deepEqual(shell._meta.ui.csp.frameDomains, ['http://localhost:5173', 'http://127.0.0.1:5173'])
    const result = await client.callTool({ name: 'ses_probe', arguments: {} })
    assert.equal(result.structuredContent.demo, true)
    assert.equal(result.structuredContent.callsBeforeOpen, 0)
    assert.equal(
      JSON.parse((await client.readResource({ uri: 'ses://probe/status' })).contents[0].text).demo,
      true,
    )
    await assert.rejects(client.readResource({ uri: 'ses://probe/unknown' }))
    assert.equal((await client.callTool({ name: 'unlisted', arguments: {} })).isError, true)
  })
}

test('probe does not silently reuse a busy port', async (t) => {
  const busy = createServer()
  await new Promise((resolve) => busy.listen(0, '127.0.0.1', resolve))
  t.after(() => busy.close())
  const child = spawn(process.execPath, [
    entry,
    '--transport',
    'http',
    '--port',
    String(busy.address().port),
  ])
  t.after(() => child.kill())
  let error = ''
  child.stderr.on('data', (b) => {
    error += b
  })
  assert.notEqual((await once(child, 'close'))[0], 0)
  assert.match(error, /EADDRINUSE/)
})
