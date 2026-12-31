// The host is simulated. The shell, editor, Streamable HTTP, REST, SQLite and SSE are real.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'

const require = createRequire(new URL('../../server/package.json', import.meta.url))
const { chromium } = require('playwright-chromium')
const main = fileURLToPath(new URL('../../server/dist/main.js', import.meta.url))
const dist = fileURLToPath(new URL('../dist/', import.meta.url))
const root = await mkdtemp(join(tmpdir(), 'ses-mcp-app-'))
const api = 'http://127.0.0.1:13183'
const editor = 'http://127.0.0.1:5173'
const clientInfo = { name: 'ses-browser-test', version: '1.0' }
let child, client, browser, html, host, app

// Chromium uses the response's network address space for local-network access.
// Serve both origins on actual loopback sockets, keeping the iframe sandbox and CSP.
const hostServer = createServer((_req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
  res.end('<body style="margin:0">')
})
const appServer = createServer((req, res) => {
  const frameSrc = req.url === '/blocked' ? "'none'" : editor
  res.writeHead(200, {
    'Content-Type': 'text/html; charset=utf-8',
    'Content-Security-Policy': "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; frame-src " + frameSrc,
  })
  res.end(html)
})
async function listen(server) {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  return 'http://127.0.0.1:' + server.address().port
}

async function stop() {
  const running = child
  child = undefined
  try {
    await client?.close()
  } finally {
    client = undefined
    if (running && running.exitCode === null && running.signalCode === null) {
      const exit = once(running, 'exit')
      running.kill()
      await exit
    }
  }
}

async function start(database) {
  // main reads ../../.env. Keep it AND data/ses.db within the temporary directory.
  const cwd = join(root, database, 'server')
  await mkdir(cwd, { recursive: true })
  child = spawn(process.execPath, [main], {
    cwd,
    env: { PATH: process.env.PATH, HOME: root, SystemRoot: process.env.SystemRoot,
      SES_CLIENT_DIST: dist, SES_LISTEN_HOST: '127.0.0.1', SES_EDITOR_BASE_URL: editor,
      SES_MCP_APPS: '1', PORT: '13183' },
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  // Only our child can signal that BOTH listeners were acquired. Never probe or seed an existing SES.
  const lines = createInterface({ input: child.stdout })
  const timeout = setTimeout(() => child.kill(), 30000)
  try {
    for await (const line of lines) {
      if (line !== 'SES Server running on ' + api) continue
      client = new Client(clientInfo, { capabilities: {
        extensions: { 'io.modelcontextprotocol/ui': { mimeTypes: ['text/html;profile=mcp-app'] } },
      } })
      await client.connect(new StreamableHTTPClientTransport(new URL(api + '/mcp')))
      const { contents } = await client.readResource({ uri: 'ui://ses/document-view' })
      html = contents[0].text
      return
    }
    throw new Error('SES failed to bind 13183 and 5173 or build missing')
  } finally {
    clearTimeout(timeout)
    child.stdout.resume()
  }
}

async function rest(path, method = 'GET', body) {
  const response = await fetch(api + '/api/' + path, {
    redirect: 'error', method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  })
  assert.ok(response.ok, method + ' ' + path + ' ' + response.status)
  const text = await response.text()
  if (text) return JSON.parse(text)
}

async function call(name, args) {
  const result = await client.callTool({ name, arguments: args })
  assert.ok(!result.isError, name)
  return result
}

async function seed() {
  const title = '隔离测试稿'
  const { id } = await rest('documents', 'POST', {
    title, stage: 'working_draft', meta: { titleCn: title, standardType: 'group' },
    content: { type: 'doc', content: [
      { type: 'chapter', attrs: { nodeId: 'ch1', secType: 'scope' }, content: [
        { type: 'chapterTitle', content: [{ type: 'text', text: '范围' }] },
        { type: 'stdParagraph', attrs: { nodeId: 'p1' }, content: [{ type: 'text', text: '设备宜在室内使用。' }] },
      ] },
    ] },
  })
  return call('open_document_view', { documentId: id, nodeId: 'p1' })
}

async function mount(view, { context = browser, width = 600, blocked = false, offlineOnce = false, channel = 'serverResources', reject = false } = {}) {
  const page = await context.newPage({ viewport: { width, height: 850 } })
  page.setDefaultTimeout(10000)
  const messages = []
  const appUrl = app + (blocked ? '/blocked' : '/')
  await page.route('**/*', route => {
    const url = route.request().url()
    if (offlineOnce && url.startsWith(editor + '/editor/')) {
      offlineOnce = false
      return route.abort('blockedbyclient')
    }
    return url === host + '/' || url === appUrl || url.startsWith(editor + '/') ? route.continue() : route.abort()
  })
  await page.exposeFunction('proxyRequest', async (method, params) => {
    try {
      if (method === 'resources/read') return { result: await client.readResource(params) }
      if (method === 'tools/call' && ['read_view_session', 'read_document_preview'].includes(params.name))
        return { result: await client.callTool(params) }
      if (method === 'ui/message') {
        messages.push(params.content[0].text)
        return { result: { isError: reject } }
      }
      return { error: { code: -32601, message: 'unsupported' } }
    } catch (e) {
      return { error: { code: e.code, message: e.message, data: e.data } }
    }
  })
  await page.goto(host)
  await page.evaluate(({ view, app, appUrl, channel }) => {
    const frame = document.createElement('iframe')
    frame.sandbox = 'allow-scripts allow-same-origin'
    frame.style.cssText = 'width:100%;height:680px;border:none'
    frame.src = appUrl
    window.addEventListener('message', async e => {
      if (e.source !== frame.contentWindow || e.origin !== app || !e.data.method) return
      const { id, method, params } = e.data
      const post = data => e.source.postMessage({ jsonrpc: '2.0', ...data }, app)
      if (method === 'ui/initialize') {
        post({ id, result: {
          protocolVersion: '2026-01-26', hostInfo: { name: 'test', version: '1' },
          hostCapabilities: { ...(channel && { [channel]: {} }), message: { text: {} } },
          hostContext: { theme: 'dark', availableDisplayModes: ['inline', 'fullscreen'], displayMode: 'inline' },
        } })
      } else if (method === 'ui/notifications/initialized') {
        post({ method: 'ui/notifications/tool-result', params: view })
      } else if (method === 'ui/request-display-mode') {
        frame.style.height = params.mode === 'fullscreen' ? '850px' : '680px'
        post({ id, result: { mode: params.mode } })
      } else if (id != null) post({ id, ...await window.proxyRequest(method, params) })
    })
    document.body.append(frame)
  }, { view, app, appUrl, channel })
  const card = page.frameLocator('iframe')
  await card.locator('main').waitFor()
  return { page, card, inner: card.frameLocator('iframe'), messages }
}

async function workflow(width) {
  const view = await seed()
  const { documentId, revision, uid } = view.structuredContent
  const path = 'documents/' + documentId
  const { page, card, inner, messages } = await mount(view, { width, channel: width === 600 ? 'serverTools' : 'serverResources' })
  await inner.locator('html[data-ses-theme=dark] .ProseMirror').waitFor()
  await card.locator('#fullscreen').click()
  await card.getByText('退出全屏').waitFor()
  await card.locator('#fullscreen').click()
  await card.locator('main:not([data-fullscreen])').waitFor()
  const paragraph = inner.getByText('设备宜在室内使用。', { exact: true })
  await paragraph.click()
  await paragraph.evaluate(el => getSelection().setBaseAndExtent(el.firstChild, 2, el.firstChild, 3))
  await inner.locator('[data-quote]').waitFor()
  await page.keyboard.insertText('应')
  await page.keyboard.press('Shift+ArrowLeft')
  await inner.locator('[data-quote]').click()
  await card.locator('#quote-panel strong').filter({ hasText: '版本 ' + (revision + 1) }).waitFor()
  assert.equal(await card.locator('#quote-panel blockquote').textContent(), '应')
  const human = await rest(path)
  const chapter = human.content.content.find(node => node.attrs?.nodeId === 'ch1')
  const p1 = chapter.content.find(node => node.attrs?.nodeId === 'p1')
  assert.ok(p1, 'missing saved paragraph p1')
  assert.equal(human.uid, uid)
  assert.equal(human.revision, revision + 1)
  assert.equal(p1.content.map(node => node.text).join(''), '设备应在室内使用。')
  await card.locator('#cancel-quote').click()
  assert.deepEqual(messages, [])
  const saved = inner.getByText('设备应在室内使用。', { exact: true })
  await saved.click()
  await saved.evaluate(el => getSelection().selectAllChildren(el))
  await inner.locator('[data-quote]').click()
  await card.locator('#quote-instruction').fill('补充安全要求')
  await card.locator('#send-quote').click()
  await card.getByText('引用已交给宿主，请在对话中核对。').waitFor()
  assert.equal(messages.length, 1)
  const quote = JSON.parse(messages[0].split('\n').at(-1))
  assert.deepEqual([quote.documentId, quote.uid, quote.revision, quote.anchor.nodeId, quote.selectedText],
    [documentId, uid, revision + 1, 'p1', '设备应在室内使用。'])
  const sentence = '设备应在室内安全使用。'
  await call('apply_operations', { documentId, baseRevision: quote.revision,
    operations: [{ op: 'replace', nodeId: quote.anchor.nodeId, content: [sentence] }] })
  await inner.locator('.ses-ai-change').filter({ hasText: sentence }).waitFor()
  const versions = await rest('versions/document/' + documentId)
  assert.deepEqual(versions.map(v => [v.source, v.client]), [['ai', clientInfo.name]])
  await page.close()
  const again = await mount(view, { width })
  const reopened = again.inner.locator('.ProseMirror')
  await reopened.getByText(sentence, { exact: true }).waitFor()
  assert.ok((await reopened.textContent()).includes('应'))
  await again.card.getByText('最初版本 0 · 当前版本 2').waitFor()
  assert.equal((await rest(path)).revision, revision + 2)
  await conflict(again, path, revision + 2)
  await again.page.close()
  console.log(width, 'saved quote, single AI edit, SSE highlight, reopen and conflict resolution OK')
}

async function conflict({ page, inner, messages }, path, revision) {
  // Hold the editor's PUT until a second writer has committed to the same revision.
  await page.route(editor + '/api/' + path, async route => {
    if (route.request().method() === 'PUT') {
      await rest(path, 'PUT', { baseRevision: revision, title: '远端更新' })
    }
    await route.continue()
  })
  await inner.locator('.ProseMirror').click()
  await page.keyboard.insertText('本地修改')
  await inner.getByRole('button', { name: '稍后处理' }).click()
  await inner.getByRole('button', { name: '处理冲突' }).click()
  await inner.getByRole('button', { name: '重新加载' }).click()
  await inner.getByRole('button', { name: '放弃修改并重新加载' }).click()
  await inner.locator('.conflict-banner').waitFor({ state: 'hidden' })
  assert.ok(!(await inner.locator('.ProseMirror').textContent()).includes('本地修改'))
  assert.equal((await rest(path)).revision, revision + 1)
  assert.deepEqual(messages, [])
}

async function recoverDraft() {
  const view = await seed()
  const { documentId, revision } = view.structuredContent
  const path = 'documents/' + documentId
  const context = await browser.newContext()
  try {
    const first = await mount(view, { context })
    const url = editor + '/api/' + path
    // Only the original card loses its PUT. Subsequent cards can really overwrite the server.
    await first.page.route(url, route => route.request().method() === 'PUT'
      ? route.abort('internetdisconnected') : route.continue())
    const failed = first.page.waitForEvent('requestfailed', request =>
      request.url() === url && request.method() === 'PUT')
    await first.inner.getByText('设备宜在室内使用。', { exact: true }).click()
    await first.page.keyboard.insertText('本地草稿')
    await failed
    await first.page.locator('iframe').evaluate(frame => frame.remove())
    await first.page.close()

    const writes = []
    context.on('request', request => {
      if (request.method() === 'PUT' && request.url() === url) writes.push(request.method())
    })
    const second = await mount(view, { context })
    const restore = second.inner.locator('[data-draft-kind=body] [data-restore]')
    await restore.waitFor()
    const body = second.inner.locator('.ProseMirror')
    assert.equal((await body.textContent()).includes('本地草稿'), false)
    await restore.click()
    await body.filter({ hasText: '本地草稿' }).waitFor()
    await restore.waitFor({ state: 'hidden' })
    // Observe a complete 3 s autosave window after the user explicitly restores to the editor.
    await second.page.waitForTimeout(3500)
    assert.equal((await rest(path)).revision, revision)
    await second.page.locator('iframe').evaluate(frame => frame.remove())
    await second.page.close()

    const remote = await rest(path, 'PUT', { baseRevision: revision, title: '另一窗口的修改' })
    const third = await mount(view, { context })
    await third.inner.locator('[data-draft-kind=body]').getByText('版本不一致').waitFor()
    assert.equal(await third.inner.locator('[data-restore]').count(), 0)
    await third.inner.getByText('设备宜在室内使用。', { exact: true }).waitFor()
    assert.deepEqual(writes, [])
    assert.equal((await rest(path)).revision, remote.revision)
    console.log('same-context forced iframe removal, explicit draft restore and stale draft isolation OK')
  } finally {
    await context.close()
  }
}

async function fallback(view) {
  const offline = await mount(view, { offlineOnce: true })
  await offline.card.getByText('宿主允许访问本机').waitFor()
  await offline.card.getByText('设备宜在室内使用。', { exact: true }).waitFor()
  assert.equal(await offline.card.locator('iframe').count(), 0)
  await offline.card.locator('#retry-editor').click()
  await offline.inner.locator('.ProseMirror').waitFor()
  assert.equal((await rest('documents/' + view.structuredContent.documentId)).revision, view.structuredContent.revision)
  await offline.page.close()
  console.log('local access unavailable, read-only fallback and retry without write OK')

  const { card, page, messages } = await mount(view, { blocked: true, reject: true })
  await card.getByText('宿主策略阻止嵌入编辑器').waitFor()
  const paragraph = card.getByText('设备宜在室内使用。', { exact: true })
  await paragraph.evaluate(el => getSelection().selectAllChildren(el))
  await card.locator('#quote-preview').click()
  await card.locator('#quote-instruction').fill('请修改')
  await card.locator('#send-quote').click()
  await card.getByText('宿主拒绝了发送请求').waitFor()
  assert.equal(messages.length, 1)
  assert.equal(await card.locator('#quote-copy').inputValue(), messages[0])
  await page.close()

  const link = await mount(view, { channel: null })
  await link.card.locator('#more').click()
  assert.equal(await link.card.locator('#doc-address').inputValue(), view.structuredContent.editorUrl)
  assert.equal(await link.card.locator('iframe').count(), 0)
  await link.page.close()
  console.log('CSP preview, rejected message, copy and link OK')
}

async function lifecycle() {
  const view = await seed()
  const { documentId } = view.structuredContent
  const path = 'documents/' + documentId
  await fallback(view)
  const live = await mount(view)
  await live.inner.locator('.ProseMirror').waitFor()
  await stop()
  await start('one')
  await call('apply_operations', { documentId, baseRevision: 0,
    operations: [{ op: 'replace', nodeId: 'p1', content: ['断流后已恢复。'] }] })
  await live.inner.getByText('断流后已恢复。', { exact: true }).waitFor({ timeout: 20000 })
  await live.page.close()
  await rest(path + '/archive', 'POST')
  const archived = await mount(view)
  await archived.card.getByText('文档已归档，仅支持只读预览。').waitFor()
  await archived.card.getByText('断流后已恢复。', { exact: true }).waitFor()
  assert.equal(await archived.card.locator('iframe').count(), 0)
  await archived.page.close()
  await rest(path + '/unarchive', 'POST')
  await rest(path, 'DELETE')
  const deleted = await mount(view)
  await deleted.card.getByText('文档不存在或已删除').waitFor()
  await deleted.page.close()
  console.log('restart, SSE recovery, archive and deletion OK')
}

async function switchDatabase(original) {
  await stop()
  await start('two')
  const next = await seed()
  assert.equal(next.structuredContent.documentId, original.structuredContent.documentId)
  assert.equal(next.structuredContent.revision, original.structuredContent.revision)
  assert.notEqual(next.structuredContent.uid, original.structuredContent.uid)
  const stale = await mount(original)
  await stale.card.getByText('无法核实文档身份，请重新打开文档。').waitFor()
  assert.equal(await stale.card.locator('iframe').count(), 0)
  assert.equal((await rest('documents/1')).revision, 0)
  await stale.page.close()
  console.log('old card refused on a different database OK')
}

try {
  host = await listen(hostServer)
  app = await listen(appServer)
  await start('one')
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH })
  const original = await seed()
  for (const width of [400, 600, 800]) await workflow(width)
  await recoverDraft()
  await lifecycle()
  await switchDatabase(original)
} finally {
  try {
    await browser?.close()
  } finally {
    try {
      await stop()
    } finally {
      hostServer.close()
      appServer.close()
      await rm(root, { recursive: true, force: true, maxRetries: 3 })
    }
  }
}
