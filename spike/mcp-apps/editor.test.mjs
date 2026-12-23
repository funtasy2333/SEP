// Opt-in smoke test: real SES under Chromium sandbox, with a disposable SQLite database.
import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { createRequire } from 'node:module'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../../', import.meta.url))
const require = createRequire(join(root, 'packages/server/package.json'))
const { chromium } = require('playwright-chromium')

test(
  'isolated SES editor saves, reloads and receives SSE in nested Chromium frames',
  { timeout: 60000 },
  async (t) => {
    const dir = await mkdtemp(join(tmpdir(), 'ses-demo-'))
    const server = spawn(process.execPath, [join(root, 'packages/server/dist/main.js')], {
      cwd: dir,
      env: {
        PATH: process.env.PATH,
        HOME: dir,
        SES_CLIENT_DIST: join(root, 'packages/client/dist'),
        PORT: '0',
        SES_LISTEN_HOST: '127.0.0.1',
      },
    })
    t.after(async () => {
      if (server.exitCode === null && !server.signalCode) {
        const closed = once(server, 'exit')
        server.kill()
        await closed
      }
      await rm(dir, { force: true, recursive: true, maxRetries: 3 })
    })
    server.stderr.pipe(process.stderr)
    // Only issue writes after this process has successfully bound 5173.
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('SES startup timeout')), 15000)
      server.once('exit', () => {
        clearTimeout(timer)
        reject(new Error('Isolated SES did not start'))
      })
      server.stdout.on('data', (chunk) => {
        if (String(chunk).includes('SES Server running')) {
          clearTimeout(timer)
          resolve()
        }
      })
    })
    const browser = await chromium.launch({
      executablePath: process.env.CHROMIUM_PATH,
      args: ['--host-resolver-rules=MAP localhost 127.0.0.1'],
    })
    t.after(() => browser.close())
    for (const hostname of ['127.0.0.1', 'localhost']) {
      const origin = 'http://' + hostname + ':5173'
      const api = 'http://127.0.0.1:5173/api/documents'
      const page = await browser.newPage()
      page.setDefaultTimeout(10000)
      await page.addInitScript(() => {
        window.probeEvents = []
        window.EventSource = class extends EventSource {
          constructor(...args) {
            super(...args)
            this.addEventListener('document-changed', (event) =>
              window.probeEvents.push(JSON.parse(event.data)),
            )
          }
        }
      })
      const send = async (url, method, data) => {
        assert.equal(server.exitCode, null)
        const res = await fetch(url, {
          method,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(data),
        })
        assert.ok(res.ok, String(res.status))
        return res.json()
      }
      const body = (text) => ({
        type: 'doc',
        content: [{ type: 'stdParagraph', attrs: { nodeId: 'p0' }, content: [{ type: 'text', text }] }],
      })
      const doc = await send(api, 'POST', {
        title: 'SES probe',
        stage: 'working_draft',
        meta: { titleCn: '测试稿', standardType: 'national' },
        content: body('设备宜定期检查。'),
      })
      const url = api + '/' + doc.id
      const editorUrl = origin + '/editor/' + doc.id + '?embed=mcp-app'
      const mount = async () => {
        const loaded = page.waitForResponse(
          (r) => r.url() === origin + '/api/documents/' + doc.id && r.request().method() === 'GET',
        )
        await page.setContent(
          '<iframe width="950" height="660" sandbox="allow-scripts allow-same-origin"></iframe>',
        )
        await page.locator('iframe').evaluate((f, url) => {
          f.srcdoc = '<iframe width="900" height="620" src="' + url + '"></iframe>'
        }, editorUrl)
        assert.ok(doc.uid)
        assert.equal((await (await loaded).json()).uid, doc.uid)
        return page.frameLocator('iframe').frameLocator('iframe').locator('.ProseMirror').first()
      }
      const editor = await mount()
      await editor.getByText('设备宜定期检查。').first().click()
      await page.keyboard.press('End')
      await page.keyboard.insertText('已改')
      await page.keyboard.press('Control+z')
      await editor.getByText('设备宜定期检查。', { exact: true }).first().waitFor()
      const saved = page.waitForResponse(
        (r) =>
          r.url() === origin + '/api/documents/' + doc.id && r.request().method() === 'PUT' && r.ok(),
      )
      await page.keyboard.insertText('已保存')
      const result = await (await saved).json()
      assert.ok(JSON.stringify(result.content).includes('已保存'))
      const subscribed = page.waitForResponse(
        (r) => r.url() === origin + '/api/documents/' + doc.id + '/events' && r.ok(),
      )
      const reopened = await mount()
      await reopened.getByText('已保存').first().waitFor()
      await subscribed
      const updated = await send(url, 'PUT', {
        baseRevision: result.revision,
        content: body('设备应定期检查。'),
      })
      await reopened.getByText('设备应定期检查。').first().waitFor()
      const observed = await reopened.evaluate(() => window.probeEvents)
      assert.ok(
        observed.some(
          (e) => e.documentId === doc.id && e.revision === updated.revision && e.source === 'human',
        ),
      )
      console.log(hostname, 'undo, save, reload, external update OK')
      await page.close()
    }
  },
)
