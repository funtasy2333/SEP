import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

const require = createRequire(new URL('../../packages/server/package.json', import.meta.url))
const { chromium } = require('playwright-chromium')
const { Client } = require('@modelcontextprotocol/sdk/client/index.js')
const { StreamableHTTPClientTransport } = require('@modelcontextprotocol/sdk/client/streamableHttp.js')

async function getCard(t) {
  const child = spawn(process.execPath, [
    fileURLToPath(new URL('./probe.mjs', import.meta.url)), '--context', '--transport', 'http', '--port', '0',
  ])
  t.after(() => child.kill())
  const [line] = await once(child.stderr, 'data')
  assert.match(String(line), /^http:\/\/127\.0\.0\.1:\d+\/mcp/)
  const client = new Client({ name: 'test-context', version: '1' })
  t.after(() => client.close())
  await client.connect(new StreamableHTTPClientTransport(new URL(String(line).trim())))
  const { tools } = await client.listTools()
  assert.deepEqual(tools.map(tool => tool.name), ['ses_quote_probe'])
  const result = await client.callTool({ name: 'ses_quote_probe', arguments: {} })
  assert.ok(!result.isError)
  const uri = tools[0]._meta.ui.resourceUri
  assert.equal(uri, 'ui://ses/quote-probe')
  assert.deepEqual((await client.listResources()).resources.map(r => r.uri), [uri])
  await assert.rejects(client.readResource({ uri: 'ses://probe/status' }))
  const { contents: [card] } = await client.readResource({ uri })
  assert.ok(!JSON.stringify(result).includes('核验码'))
  assert.ok(!card.text.includes('ui/message'))
  return card.text
}

test('context probe only offers an isolated synthetic card', async t => {
  assert.match(await getCard(t), /ui\/update-model-context/)
})

test('context changes require a click, replace previous data and can be cleared', async t => {
  const html = await getCard(t)
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH })
  t.after(() => browser.close())
  for (const mode of ['supported', 'absent', 'denied']) {
    const page = await browser.newPage({ viewport: { width: 400, height: 680 } })
    page.setDefaultTimeout(3500)
    await page.evaluate(({ html, mode }) => {
      window.calls = []
      const frame = document.createElement('iframe')
      frame.style.cssText = 'width:100%;height:600px;border:0'
      frame.srcdoc = html
      window.addEventListener('message', e => {
        if (e.source !== frame.contentWindow || !e.data.method) return
        const { id, method, params } = e.data
        window.calls.push({ method, params })
        if (!id) return
        const result = method === 'ui/initialize' ? {
          hostInfo: { name: 'Mock', version: '1' }, protocolVersion: '2026-01-26',
          hostCapabilities: mode === 'absent' ? {} : { updateModelContext: { text: {} } },
        } : { isError: mode === 'denied' }
        e.source.postMessage({ jsonrpc: '2.0', id, result }, '*')
      })
      document.body.append(frame)
    }, { html, mode })
    const card = page.frameLocator('iframe')
    await page.waitForFunction(() => window.calls.length === 2)
    const changes = () => page.evaluate(() => window.calls.slice(2))
    assert.deepEqual(await changes(), [])
    if (mode === 'absent') {
      assert.ok(await card.locator('#a').isDisabled())
      continue
    }
    await card.locator('#a').click()
    if (mode === 'denied') {
      await card.locator('#status').filter({ hasText: '拒绝' }).waitFor()
      assert.equal((await changes()).length, 1)
      continue
    }
    await card.locator('#b').click()
    await card.locator('#clear').click()
    await page.waitForFunction(() => window.calls.length === 5)
    const requests = await changes()
    assert.ok(requests.every(call => call.method === 'ui/update-model-context'))
    const [a, b, clear] = requests.map(call => call.params)
    assert.match(a.content[0].text, /设备宜/)
    assert.match(b.content[0].text, /设备应/)
    assert.ok(!JSON.stringify(b).includes('设备宜'))
    for (const value of [a, b]) {
      const node = value.structuredContent.anchor.nodeId
      assert.match(node, /^p-\d{6}$/)
      assert.match(value.content[0].text, /核验码 \d{6}/)
      if (value === a) assert.ok(!value.content[0].text.includes(node))
      else {
        assert.equal(JSON.parse(value.content[0].text.split('\n').at(-1)).anchor.nodeId, node)
        assert.match(value.structuredContent.structuredCheck, /^s-\d{6}$/)
        assert.ok(!value.content[0].text.includes(value.structuredContent.structuredCheck))
      }
    }
    assert.deepEqual(clear, { content: [] })
    assert.ok(await card.locator('body').evaluate(el => el.scrollWidth <= innerWidth))
  }
})
