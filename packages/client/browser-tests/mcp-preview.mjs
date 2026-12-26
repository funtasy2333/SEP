// Run against the generated shell with a synthetic MCP host. No SES instance or network needed.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'

const require = createRequire(new URL('../../server/package.json', import.meta.url))
const { chromium } = require('playwright-chromium')
const source = await readFile(new URL('../../server/src/mcp/generated/view-shell.ts', import.meta.url), 'utf8')
const html = JSON.parse(source.split('VIEW_SHELL_HTML = ')[1].trim().slice(0, -1))
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH })
try {
  for (const [width, height] of [[735, 680], [400, 680], [750, 294], [320, 240]]) {
    const dialog = height < 400
    const page = await browser.newPage({ viewport: { width, height: 750 } })
    page.setDefaultTimeout(7000)
    await page.route('**/*', route => route.abort())
    await page.evaluate(({ html, width, height, dialog }) => {
      const frame = document.createElement('iframe')
      frame.style.cssText = `width:100%;height:${height}px;border:0`
      frame.srcdoc = html.replace('<head>', `<head><meta http-equiv="Content-Security-Policy" content="frame-src 'none'">`)
      const view = { title: '隔离测试稿', documentId: 1, revision: 0, uid: 'test',
        editorUrl: 'http://127.0.0.1:5173/editor/1',
        embedUrl: 'http://127.0.0.1:5173/editor/1?embed=mcp-app' }
      const blocks = [{ text: '范围', nodeId: 'ch1', clauseLabel: '1' },
        { text: '设备宜在室内使用。', nodeId: 'p1', clauseLabel: '1' }]
      if (width === 400) {
        for (let i = 2; i <= 50; i++) blocks.push({ text: '后续段落' + i, nodeId: 'p' + i })
      }
      window.addEventListener('message', e => {
        if (e.source !== frame.contentWindow || !e.data.method) return
        const { id, method, params } = e.data
        const post = data => e.source.postMessage({ jsonrpc: '2.0', ...data }, '*')
        if (method === 'ui/notifications/initialized') {
          post({ method: 'ui/notifications/tool-result', params: { content: [], structuredContent: view } })
        } else if (method === 'ui/initialize') {
          post({ id, result: {
            protocolVersion: '2026-01-26', hostInfo: { name: 'chatgpt', version: 'test' },
            hostCapabilities: dialog ? { serverResources: {}, message: { text: {} } }
              : { serverResources: {}, updateModelContext: { text: {}, structuredContent: {} } },
            hostContext: { theme: width === 400 ? 'dark' : 'light', containerDimensions: { maxHeight: 540 },
              availableDisplayModes: ['inline', 'fullscreen'], displayMode: 'inline' },
          } })
        } else if (method === 'ui/request-display-mode') {
          frame.style.height = params.mode === 'fullscreen' ? '750px' : height + 'px'
          post({ id, result: { mode: params.mode } })
        } else if (method === 'resources/read') {
          const uri = params.uri
          const data = uri.startsWith('ses://document-preview/') ? { ...view, blocks } : { ...view, archivedAt: null }
          post({ id, result: { contents: [{ uri, mimeType: 'application/json', text: JSON.stringify(data) }] } })
        } else if (id != null) post({ id, result: {} })
      })
      document.body.style.margin = '0'
      document.body.append(frame)
    }, { html, width, height, dialog })
    const card = page.frameLocator('iframe')
    await card.getByText('宿主策略阻止嵌入编辑器').waitFor({ timeout: 3000 })
    const paragraph = card.getByText(width === 400 ? '后续段落40' : '设备宜在室内使用。', { exact: true })
    await paragraph.waitFor()
    await paragraph.scrollIntoViewIfNeeded()
    const layout = () => paragraph.evaluate(el => {
      const shell = document.querySelector('.shell')
      const blocks = document.querySelector('#preview-blocks')
      return [shell.offsetHeight, shell.scrollHeight, blocks.scrollTop, el.getBoundingClientRect().top]
    })
    const before = await layout()
    if (width === 400) assert.ok(before[2] > 0)
    const add = card.locator('#quote-preview')
    for (const end of [3, 0, 5]) {
      await paragraph.evaluate((el, end) => {
        const text = el.firstChild
        window.getSelection().setBaseAndExtent(text, 0, text, end)
      }, end)
      await add.waitFor({ state: end ? 'visible' : 'hidden' })
      assert.deepEqual(await layout(), before, 'selection changed preview geometry')
    }
    await add.click()
    if (dialog) {
      const panel = card.locator('#quote-panel')
      await panel.waitFor()
      const actionsVisible = () => panel.evaluate(el => {
        const rect = el.querySelector('.actions').getBoundingClientRect()
        return rect.top >= 0 && rect.bottom <= innerHeight && rect.right <= innerWidth &&
          [...el.querySelectorAll('button:not([hidden])')].every(button => {
            const r = button.getBoundingClientRect()
            return r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight &&
              document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) === button
          })
      })
      assert.ok(await actionsVisible(), 'short card must show both actions before scrolling')
      await card.locator('#send-quote').click()
      await card.getByText('请先填写修改要求。').waitFor()
      assert.ok(await actionsVisible(), 'validation must not push actions out of view')
      await panel.locator('blockquote').evaluate(el => { el.textContent = '长段落。'.repeat(100) })
      await panel.locator('textarea').first().evaluate(el => { el.style.height = '300px' })
      assert.ok(await actionsVisible(), 'resizing the form must not cover actions')
      await card.locator('#cancel-quote').click()
      await panel.waitFor({ state: 'hidden' })
      await card.locator('#fullscreen').click()
      await card.getByText('退出全屏').waitFor()
      assert.equal((await layout())[0], 750, 'fullscreen should ignore the previous inline height limit')
      await card.locator('#fullscreen').click()
      await card.locator('main:not([data-fullscreen])').waitFor()
      assert.equal((await layout())[0], before[0])
      console.log('Visible dialog actions at', width, height)
      await page.close()
      continue
    }
    const undo = card.locator('.attachment-note button')
    await undo.waitFor()
    assert.deepEqual(await layout(), before, 'confirmation changed preview geometry')
    await undo.click()
    await undo.waitFor({ state: 'hidden' })
    assert.deepEqual(await layout(), before, 'undo changed preview geometry')
    console.log('Stable preview at', width, before)
    await page.close()
  }
} finally {
  await browser.close()
}
