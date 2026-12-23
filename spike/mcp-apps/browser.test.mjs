// Chromium is a synthetic host. This test makes no claims about Codex Desktop.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { readFile } from 'node:fs/promises'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { fileURLToPath } from 'node:url'

const require = createRequire(new URL('../../packages/server/package.json', import.meta.url))
const { chromium } = require('playwright-chromium')

test('shell checks parent, uses explicit actions and receives both loopback acknowledgements', async (t) => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH,
    args: ['--host-resolver-rules=MAP localhost 127.0.0.1'],
  })
  t.after(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 1000, height: 1000 } })
  page.setDefaultTimeout(3500)
  const html = await readFile(new URL('./probe.html', import.meta.url), 'utf8')
  assert.match(html, /ui\/initialize/)
  const fixture = spawn(process.execPath, [fileURLToPath(new URL('./fixture.mjs', import.meta.url))])
  t.after(() => fixture.kill())
  assert.match(String(await once(fixture.stderr, 'data')), /ready/)
  await page.evaluate((html) => {
    window.calls = []
    const frame = document.createElement('iframe')
    frame.width = '800'
    frame.height = '900'
    frame.sandbox = 'allow-scripts allow-same-origin'
    frame.srcdoc = html
    window.addEventListener('message', (e) => {
      if (e.source !== frame.contentWindow || !e.data.method) return
      const { id, method } = e.data
      window.calls.push(method)
      if (!id) return
      const result =
        method === 'ui/initialize'
          ? {
              protocolVersion: '2026-01-26',
              hostInfo: { name: 'Mock', version: '1' },
              hostCapabilities: {},
            }
          : method === 'resources/read'
            ? { contents: [{ text: '{"demo":true}' }] }
            : {}
      e.source.postMessage({ id, jsonrpc: '2.0', result }, '*')
    })
    document.body.append(frame)
  }, html)
  const frame = page.frameLocator('iframe')
  await frame
    .getByText(/Mock 1/)
    .first()
    .waitFor()
  assert.deepEqual(await page.evaluate(() => window.calls), [
    'ui/initialize',
    'ui/notifications/initialized',
  ])
  await frame.locator('#read').click()
  await frame
    .getByText(/JSON ✓/)
    .first()
    .waitFor()
  for (const host of ['localhost', '127.0.0.1']) {
    await frame.getByRole('button', { name: host, exact: true }).click()
    await frame
      .getByText(host + ' ✓', { exact: false })
      .first()
      .waitFor()
    await frame.locator('#log').evaluate((el) => {
      el.textContent = ''
    })
    const para = frame.frameLocator('iframe').locator('p')
    await para.evaluate((el) =>
      window.parent.postMessage({ jsonrpc: '2.0', method: 'ui/resource-teardown', id: 313 }, '*'),
    )
    await para.click({ clickCount: 3 })
    await frame
      .getByText(/选区 ✓/)
      .first()
      .waitFor()
    await para.click({ button: 'right' })
    await frame
      .getByText(/右键 ✓/)
      .first()
      .waitFor()
  }
  await frame.locator('#message').click()
  assert.ok(!(await page.evaluate(() => window.calls)).includes('ui/message'))
  await frame.locator('#cancel').click()
  assert.ok(!(await page.evaluate(() => window.calls)).includes('ui/message'))
  await frame.locator('#message').click()
  await frame.locator('#confirm').click()
  await frame
    .getByText(/消息 ✓/)
    .first()
    .waitFor()
  assert.equal((await page.evaluate(() => window.calls)).filter((x) => x === 'ui/message').length, 1)
})
