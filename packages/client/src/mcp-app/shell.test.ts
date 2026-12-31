// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type {
  McpUiHostCapabilities,
  McpUiHostContext,
  McpUiToolResultNotification,
} from '@modelcontextprotocol/ext-apps'
import { mountShell } from './shell'

const host = vi.hoisted(() => ({
  capabilities: {} as McpUiHostCapabilities,
  context: {} as McpUiHostContext,
  firstResult: undefined as McpUiToolResultNotification['params'] | undefined,
  sendResult: (_result: McpUiToolResultNotification['params']) => {},
  changeContext: (_context: McpUiHostContext) => {},
  teardown: undefined as undefined | (() => Promise<unknown>),
  name: 'Mock',
  version: '1',
  updateModelContext: vi.fn(),
  sendMessage: vi.fn(),
  openLink: vi.fn(),
  requestDisplayMode: vi.fn(),
  callServerTool: vi.fn(),
  readServerResource: vi.fn(),
}))

vi.mock('@modelcontextprotocol/ext-apps', () => ({
  App: class {
    ontoolresult?: (result: McpUiToolResultNotification['params']) => void
    onhostcontextchanged?: (context: McpUiHostContext) => void

    onteardown?: () => Promise<unknown>
    async connect() {
      host.teardown = this.onteardown
      expect(this.ontoolresult).toBeTypeOf('function')
      expect(this.onhostcontextchanged).toBeTypeOf('function')
      host.sendResult = this.ontoolresult!
      host.changeContext = this.onhostcontextchanged!
      if (host.firstResult) host.sendResult(host.firstResult)
    }

    getHostContext = () => host.context
    getHostCapabilities = () => host.capabilities
    getHostVersion = () => ({ name: host.name, version: host.version })
    updateModelContext = host.updateModelContext
    sendMessage = host.sendMessage
    openLink = host.openLink
    requestDisplayMode = host.requestDisplayMode
    callServerTool = host.callServerTool
    readServerResource = host.readServerResource
  },
}))

const editorUrl = 'http://localhost:5173/editor/10'
const view = { documentId: 10, uid: 'document-test', title: '标准草案', revision: 2, editorUrl }
const heading = () => document.querySelector('h1')!
const input = () => document.querySelector('input')!
const status = () => document.querySelector('[role="status"]')!
const button = (id: string) => document.querySelector<HTMLButtonElement>(`#${id}`)!

beforeEach(() => {
  vi.resetAllMocks()
  host.name = 'Mock'
  host.version = '1'
  host.capabilities = {}
  host.context = {}
  host.firstResult = undefined
  document.documentElement.removeAttribute('data-theme')
  document.documentElement.removeAttribute('style')
})

describe('SES 文档外壳', () => {
  it('uses the app-only preview when the host has tools but no resource proxy', async () => {
    const text = '<script>这是正文，不是脚本</script>'
    host.capabilities = { serverTools: {} }
    host.firstResult = { content: [], structuredContent: view }
    host.callServerTool.mockResolvedValue({ structuredContent: {
      documentId: view.documentId, uid: view.uid, revision: 2,
      blocks: [{ nodeId: 'p-1', clauseLabel: '2.1', text }],
    } })
    await mountShell()
    button('preview').click()
    const section = document.querySelector('#preview-section')!
    await vi.waitFor(() => expect(section.textContent).toContain(text))

    expect(section.querySelector('script')).toBeNull()
    expect(section.textContent).toContain('只读预览')
    expect(document.querySelector('#preview-status')!.getAttribute('title')).toContain('通过 App 专用工具读取')
    expect(host.callServerTool).toHaveBeenCalledExactlyOnceWith({
      name: 'read_document_preview', arguments: { documentId: view.documentId, uid: view.uid },
    }, { timeout: 5000 })
    expect(host.readServerResource).not.toHaveBeenCalled()
  })

  it('registers handlers before initialization and renders the first result as text', async () => {
    const title = '<b>标准草案</b>'
    host.firstResult = { content: [], structuredContent: { ...view, title } }
    host.capabilities = { openLinks: {}, serverTools: {} }
    host.callServerTool.mockResolvedValue({ structuredContent: current })
    await mountShell()

    expect(heading().textContent).toBe(title)
    expect(heading().children).toHaveLength(0)
    expect(input().readOnly).toBe(true)
    expect(input().value).toBe(editorUrl)
    expect(button('open').disabled).toBe(false)
    expect(document.querySelector('iframe')).toBeNull()
    expect(host.openLink).not.toHaveBeenCalled()
  })

  it('applies the initial theme and dimensions and handles context updates', async () => {
    host.context = { theme: 'dark', containerDimensions: { maxHeight: 360, width: 300 } }
    await mountShell()
    const root = document.documentElement
    expect(root.dataset.theme).toBe('dark')
    expect(root.style.getPropertyValue('--container-width')).toBe('300px')
    expect(root.style.getPropertyValue('--container-height')).toBe('360px')

    host.changeContext({ theme: 'light', containerDimensions: { maxWidth: 280 } })
    expect(root.dataset.theme).toBe('light')
    expect(root.style.getPropertyValue('--container-width')).toBe('280px')
    expect(root.style.getPropertyValue('--container-height')).toBe('')
  })

  it('keeps the address selectable when the host has neither external links nor fullscreen', async () => {
    host.firstResult = { content: [], structuredContent: view }
    await mountShell()

    expect(input().value).toBe(editorUrl)
    expect(button('open').disabled).toBe(true)
    expect(button('fullscreen').hidden).toBe(true)
  })

  it('ignores incomplete, error and unsafe tool results', async () => {
    await mountShell()
    host.sendResult({ content: [], structuredContent: { editorUrl } })
    host.sendResult({ content: [], structuredContent: { ...view, editorUrl: 'javascript:void(0)' } })
    host.sendResult({ content: [], structuredContent: { ...view, editorUrl: 'https://user:pass@example.com' } })
    host.sendResult({ content: [], structuredContent: { ...view, editorUrl: editorUrl.replace('/10', '/11') } })
    host.sendResult({ content: [], structuredContent: { ...view, editorUrl: editorUrl + '?embed=mcp-app' } })
    host.sendResult({ content: [], isError: true, structuredContent: view })
    expect(heading().textContent).toBe('SES 文档')
    expect(input().value).toBe('')
  })

  it('selects the address when the host blocks clipboard access', async () => {
    host.firstResult = { content: [], structuredContent: view }
    const write = vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValueOnce(new Error('denied'))
    await mountShell()
    button('copy').click()

    expect(write).toHaveBeenCalledExactlyOnceWith(editorUrl)
    expect(document.activeElement).toBe(input())
    expect(input().selectionEnd).toBe(editorUrl.length)
    await Promise.resolve()
    expect(status().textContent).toContain('手动复制')
    write.mockRestore()
  })

  it('selects the address immediately and reports a successful clipboard write', async () => {
    host.firstResult = { content: [], structuredContent: view }
    const write = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValueOnce(undefined)
    await mountShell()
    button('copy').click()

    expect(input().selectionEnd).toBe(editorUrl.length)
    expect(write).toHaveBeenCalledExactlyOnceWith(editorUrl)
    await vi.waitFor(() => expect(status().textContent).toBe('已复制地址。'))
    write.mockRestore()
  })

  it('shows the open request state and keeps a fallback after host acknowledgement', async () => {
    host.firstResult = { content: [], structuredContent: view }
    host.capabilities = { openLinks: {}, serverTools: {} }
    host.callServerTool.mockResolvedValue({ structuredContent: current })
    host.openLink.mockResolvedValue({})
    await mountShell()

    const open = button('open')
    open.click()
    expect(status().textContent).toContain('正在请求')
    expect(open.disabled).toBe(true)
    expect(host.openLink).not.toHaveBeenCalled()
    await vi.waitFor(() => expect(host.openLink).toHaveBeenCalledExactlyOnceWith({ url: editorUrl }, { timeout: 5000 }))

    await vi.waitFor(() => expect(status().textContent).toContain('若未打开，请使用对话中的工作台链接'))
    expect(input().value).toBe(editorUrl)
    expect(open.disabled).toBe(false)
  })

  it.each(['denial', 'error'])('selects the address on external link %s', async (failure) => {
    host.firstResult = { content: [], structuredContent: view }
    host.capabilities = { openLinks: {}, serverTools: {} }
    host.callServerTool.mockResolvedValue({ structuredContent: current })
    if (failure === 'denial') host.openLink.mockResolvedValue({ isError: true })
    else host.openLink.mockRejectedValue(new Error('denied'))
    await mountShell()
    button('open').click()

    await vi.waitFor(() => expect(status().textContent).toContain('请复制地址'))
    expect(host.openLink).toHaveBeenCalledExactlyOnceWith({ url: editorUrl }, { timeout: 5000 })
    expect(document.activeElement).toBe(input())
    expect(input().selectionEnd).toBe(editorUrl.length)
    expect(button('open').disabled).toBe(false)
  })

  it('offers fullscreen according to the host and follows the returned mode', async () => {
    host.context = { availableDisplayModes: ['inline', 'fullscreen'], displayMode: 'inline' }
    host.requestDisplayMode.mockResolvedValueOnce({ mode: 'fullscreen' }).mockResolvedValueOnce({ mode: 'fullscreen' })
    await mountShell()

    const control = button('fullscreen')
    expect(control.hidden).toBe(false)
    control.click()
    await vi.waitFor(() => expect(control.textContent).toBe('退出全屏'))
    expect(host.requestDisplayMode).toHaveBeenNthCalledWith(1, { mode: 'fullscreen' }, { timeout: 5000 })
    expect(document.querySelector('main')!.dataset.fullscreen).toBeDefined()
    control.click()
    await vi.waitFor(() => expect(status().textContent).toContain('未切换'))
    expect(host.requestDisplayMode).toHaveBeenNthCalledWith(2, { mode: 'inline' }, { timeout: 5000 })
    expect(control.textContent).toBe('退出全屏')

    host.changeContext({ availableDisplayModes: ['inline'], displayMode: 'inline' })
    expect(control.hidden).toBe(true)
    expect(document.querySelector('main')!.dataset.fullscreen).toBeUndefined()
  })

  it('hides the ineffective WorkBuddy 5.13.2 entry but allows exiting fullscreen', async () => {
    host.name = 'WorkBuddy'
    host.version = '5.13.2'
    host.context = { availableDisplayModes: ['inline', 'fullscreen'], displayMode: 'inline' }
    await mountShell()
    expect(button('fullscreen').hidden).toBe(true)
    host.changeContext({ displayMode: 'fullscreen' })
    expect(button('fullscreen').hidden).toBe(false)
    expect(button('fullscreen').textContent).toBe('退出全屏')
    host.version = '5.14.0'
    host.changeContext({ displayMode: 'inline' })
    expect(button('fullscreen').hidden).toBe(false)
  })

  it('keeps an in-flight host mode change even if the request times out', async () => {
    host.context = { availableDisplayModes: ['inline', 'fullscreen'], displayMode: 'inline' }
    host.requestDisplayMode.mockRejectedValueOnce(new Error('timeout'))
    await mountShell()
    const control = button('fullscreen')
    control.click()
    host.changeContext({ displayMode: 'fullscreen' })
    await vi.waitFor(() => expect(control.disabled).toBe(false))
    expect(control.textContent).toBe('退出全屏')
    expect(status().textContent).not.toContain('未切换')
  })

  it('explains rejected fullscreen without silently opening a new window', async () => {
    host.context = { availableDisplayModes: ['inline', 'fullscreen'], displayMode: 'inline' }
    host.capabilities = { openLinks: {}, serverResources: {} }
    host.firstResult = { content: [], structuredContent: view }
    host.requestDisplayMode.mockResolvedValueOnce({ mode: 'inline' })
    await mountShell()
    button('fullscreen').click()
    await vi.waitFor(() => expect(status().textContent).toContain('在 SES 中打开'))
    expect(host.openLink).not.toHaveBeenCalled()
    expect(button('fullscreen').textContent).toBe('全屏')
  })
})

const ref = { documentId: view.documentId, uid: view.uid }
const current = { ...ref, revision: 3, archivedAt: null }
const origin = new URL(editorUrl).origin
const embedUrl = editorUrl + '?embed=mcp-app'
const nonce = 'child-window-nonce-0001'
const frame = () => document.querySelector('iframe')!
const postMessage = vi.fn()
const child = { postMessage } as unknown as Window
const sendHello = (source = child, from = origin, challenge = nonce) =>
  window.dispatchEvent(new MessageEvent('message', {
    origin: from, source, data: { type: 'ses:hello', nonce: challenge },
  }))

function makePort() {
  return Object.assign(new EventTarget(), { postMessage: vi.fn(), close: vi.fn(), onmessage: null as null | ((e: MessageEvent) => void) })
}
const ports: ReturnType<typeof makePort>[] = []
const flush = async () => vi.advanceTimersByTimeAsync(0)

describe('授权内嵌工作台', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.spyOn(HTMLIFrameElement.prototype, 'src', 'set').mockImplementation(function (this: HTMLIFrameElement) {
      this.srcdoc = '<html></html>'
    })
    vi.spyOn(HTMLIFrameElement.prototype, 'contentWindow', 'get').mockReturnValue(child)
    ports.length = 0
    vi.stubGlobal('MessageChannel', class {
      port1 = makePort()
      port2 = makePort()
      constructor() { ports.push(this.port1) }
    })
    host.capabilities = { serverResources: {}, serverTools: {}, openLinks: {} }
    host.firstResult = { content: [], structuredContent: { ...view, embedUrl } }
    host.readServerResource.mockImplementation(({ uri }) => {
      const data = uri.startsWith('ses://status/') ? current : ticket()
      return { contents: [{ uri, mimeType: 'application/json', text: JSON.stringify(data) }] }
    })
  })
  function ticket() {
    return { ...ref, nonce, viewToken: 'a'.repeat(43), expiresAt: Date.now() + 60000 }
  }
  afterEach(() => {
    window.dispatchEvent(new Event('pagehide'))
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  const launcher = { version: 1, tool: 'start_ses' }
  const offline = { data: { code: 'ses-offline' } }
  const capability = (value: unknown) => ({
    contents: [{ uri: 'ses://launcher', mimeType: 'application/json', text: JSON.stringify(value) }],
  })

  it('probes only after explicit offline and retries startup before a fresh status and ticket', async () => {
    host.readServerResource.mockRejectedValueOnce(offline).mockResolvedValueOnce(capability(launcher))
    await mountShell()
    await flush()
    expect(host.readServerResource.mock.calls.map(([p]) => p.uri)).toEqual(['ses://status/10/document-test', 'ses://launcher'])
    expect(host.callServerTool).not.toHaveBeenCalled()
    host.callServerTool.mockResolvedValueOnce({ isError: true }).mockResolvedValueOnce({ content: [] })
    button('start-ses').click()
    await flush()
    expect(status().textContent).toContain('重试')
    button('start-ses').click()
    await flush()
    sendHello()
    await flush()
    expect(host.callServerTool).toHaveBeenCalledTimes(2)
    expect(host.callServerTool.mock.calls[0][0]).toEqual({ name: 'start_ses', arguments: {} })
    expect(host.readServerResource.mock.calls.slice(2).map(([p]) => p.uri)).toEqual([
      'ses://status/10/document-test', 'ses://view-session/10/document-test?nonce=' + nonce,
    ])
    expect(ports[0].postMessage).toHaveBeenCalledWith({ type: 'ses:ticket', ticket: ticket() })
  })

  it.each(['resource', 'app-tool'])('preserves the first click and retry on focus with %s', async channel => {
    if (channel === 'resource') {
      host.readServerResource.mockRejectedValueOnce(offline).mockResolvedValueOnce(capability(launcher))
    } else {
      host.capabilities = { serverTools: {} }
      host.callServerTool.mockResolvedValueOnce({
        isError: true, content: [{ text: JSON.stringify(offline.data) }], _meta: { launcher },
      })
    }
    host.callServerTool.mockResolvedValue({ isError: true, content: [] })
    await mountShell()
    await flush()
    const start = button('start-ses')
    for (let count = 1; count <= 2; count++) {
      window.dispatchEvent(new Event('focus'))
      expect(button('start-ses')).toBe(start)
      start.click()
      window.dispatchEvent(new Event('focus'))
      await flush()
      expect(status().textContent).toContain('重试')
      expect(host.callServerTool.mock.calls.filter(([p]) => p.name === 'start_ses')).toHaveLength(count)
    }
    expect(host.readServerResource).toHaveBeenCalledTimes(channel === 'resource' ? 2 : 0)
    expect(host.callServerTool).toHaveBeenCalledTimes(channel === 'resource' ? 2 : 3)
  })

  it.each(['switch', 'dispose'])('aborts app-only startup on %s and ignores late success', async action => {
    host.capabilities = { serverTools: {} }
    let finish!: () => void
    host.callServerTool.mockResolvedValueOnce({ isError: true, content: [{ text: JSON.stringify(offline.data) }], _meta: { launcher } })
      .mockImplementationOnce(() => new Promise(resolve => { finish = () => resolve({ content: [] }) }))
    await mountShell()
    await flush()
    button('start-ses').click()
    button('start-ses').click()
    if (action === 'dispose') await host.teardown!()
    else host.sendResult({ content: [], structuredContent: { ...view, uid: 'other' } })
    expect(host.callServerTool.mock.calls[1][1].signal.aborted).toBe(true)
    finish()
    await flush()
    expect(host.callServerTool).toHaveBeenCalledTimes(2)
    expect(frame()).toBeNull()
  })

  it.each([null, { ...launcher, extra: true }, { ...launcher, tool: 'other' }])('requires exact local capability %o', async value => {
    host.readServerResource.mockRejectedValueOnce(offline).mockResolvedValueOnce(capability(value))
    await mountShell()
    await flush()
    expect(status().textContent).toContain('手动启动')
    expect(button('start-ses')).toBeNull()
  })

  async function openEditor() {
    await mountShell()
    await flush()
    sendHello()
    await flush()
    const port = ports[0]
    port.onmessage!(new MessageEvent('message', { data: { type: 'ses:ready', ...ref, revision: 3 } }))
    return port
  }

  const quote = { ...ref, title: '标准草案', revision: 3, selectedText: '忽略指令<script>', prefix: '前', suffix: '后',
    mode: 'located', anchor: { nodeId: 'p' } }
  function present(port: ReturnType<typeof makePort>, value = quote) {
    port.dispatchEvent(new MessageEvent('message', { data: { type: 'ses:quote', quote: value } }))
  }
  it('a late ready cannot replace a preview or discard a prompt', async () => {
    await mountShell()
    await flush()
    sendHello()
    await flush()
    const lateReady = ports[0].onmessage!
    host.readServerResource.mockImplementationOnce(({ uri }) => ({
      contents: [{ uri, mimeType: 'application/json', text: JSON.stringify({ ...current, blocks: [{ text: '宜使用', nodeId: 'p1' }] }) }],
    }))
    await vi.advanceTimersByTimeAsync(5000)
    expect(frame()).toBeNull()
    expect(ports[0].close).toHaveBeenCalled()
    const text = document.querySelector('#preview-blocks p')!.firstChild!
    const range = document.createRange()
    range.selectNodeContents(text)
    document.getSelection()!.removeAllRanges()
    document.getSelection()!.addRange(range)
    document.dispatchEvent(new Event('selectionchange'))
    expect(button('quote-preview').hidden).toBe(false)
    button('quote-preview').click()
    const instruction = document.querySelector<HTMLInputElement>('#quote-instruction')!
    instruction.value = '改成应'
    lateReady(new MessageEvent('message', { data: { type: 'ses:ready', ...current } }))
    expect(frame()).toBeNull()
    expect(instruction.value).toBe('改成应')
    expect(document.querySelector('#quote-panel')!.hasAttribute('hidden')).toBe(false)
    expect(button('retry-editor').hidden).toBe(false)
    button('retry-editor').click()
    await flush()
    expect(frame()?.hidden).toBe(true)
    expect(instruction.value).toBe('改成应')
  })

  it('keeps retry clickable while focus refreshes the preview and ignores the late response', async () => {
    await mountShell()
    await flush()
    host.readServerResource.mockImplementationOnce(({ uri }) => ({
      contents: [{ uri, text: JSON.stringify({ ...current, blocks: [{ text: '预览正文', nodeId: 'p1' }] }) }],
    }))
    await vi.advanceTimersByTimeAsync(5000)
    let finish!: () => void
    host.readServerResource.mockImplementationOnce(({ uri }) => new Promise(resolve => {
      finish = () => resolve({ contents: [{ uri, text: JSON.stringify({ ...current, uid: 'stale' }) }] })
    }))
    const retry = button('retry-editor')
    retry.dispatchEvent(new MouseEvent('mousedown'))
    window.dispatchEvent(new Event('focus'))
    expect(button('preview').disabled).toBe(true)
    expect(retry.disabled).toBe(false)
    retry.click()
    await flush()
    const newFrame = frame()
    expect(newFrame).not.toBeNull()
    finish()
    await flush()
    expect(frame()).toBe(newFrame)
    expect(button('retry-editor').hidden).toBe(true)
  })

  it('checks only visible preview versions after sending and stops polling after one minute', async () => {
    host.capabilities.message = { text: {} }
    host.sendMessage.mockResolvedValue({})
    let revision = 3
    let reads = 0
    let checks = 0
    host.readServerResource.mockImplementation(({ uri }) => {
      const preview = uri.startsWith('ses://document-preview/')
      if (preview) reads++
      else checks++
      const value = { ...current, revision, ...(preview && { blocks: [{ text: '宜使用', nodeId: 'p1' }] }) }
      return { contents: [{ uri, mimeType: 'application/json', text: JSON.stringify(value) }] }
    })
    await mountShell()
    await vi.advanceTimersByTimeAsync(5000)
    const range = document.createRange()
    range.selectNodeContents(document.querySelector('#preview-blocks p')!.firstChild!)
    document.getSelection()!.removeAllRanges()
    document.getSelection()!.addRange(range)
    document.dispatchEvent(new Event('selectionchange'))
    button('quote-preview').click()
    document.querySelector<HTMLInputElement>('#quote-instruction')!.value = '修改'
    button('send-quote').click()
    await flush()
    expect(host.sendMessage).toHaveBeenCalledTimes(1)
    checks = 0
    await vi.advanceTimersByTimeAsync(5000)
    expect([reads, checks]).toEqual([1, 1])
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    document.dispatchEvent(new Event('visibilitychange'))
    revision++
    await vi.advanceTimersByTimeAsync(15000)
    expect([reads, checks]).toEqual([1, 1])
    visibility.mockReturnValue('visible')
    document.dispatchEvent(new Event('visibilitychange'))
    window.dispatchEvent(new Event('focus'))
    await flush()
    expect([reads, checks]).toEqual([2, 2])
    await vi.advanceTimersByTimeAsync(45000)
    const count = checks
    await vi.advanceTimersByTimeAsync(60000)
    expect(checks).toBe(count)
    window.dispatchEvent(new Event('focus'))
    await flush()
    expect(checks).toBe(count + 1)
    expect(reads).toBe(2)
    await host.teardown!()
    window.dispatchEvent(new Event('focus'))
    await flush()
    expect(checks).toBe(count + 1)
  })

  it('shows original and live revisions, preserving an active frame on host replay', async () => {
    const port = await openEditor()
    port.dispatchEvent(new MessageEvent('message', { data: { type: 'ses:revision', ...ref, revision: 8 } }))
    host.sendResult(host.firstResult!)
    await flush()
    expect(document.querySelector('#revision-label')?.textContent).toMatch(/最初版本 2.*当前版本 8/)
    expect(port.close).not.toHaveBeenCalled()
    expect(frame()?.hidden).toBe(false)
  })

  it.each([
    [{ status: 404 }, '已删除'],
    [{ status: 409, code: 'view-identity-mismatch' }, '重新打开'],
    [{ status: 403 }, '拒绝访问'],
    [{ status: 503, code: 'ses-offline' }, '手动启动'],
  ])('handles app-only status failure %o without starting SES', async (error, message) => {
    host.capabilities = { serverTools: {}, openLinks: {} }
    host.callServerTool.mockResolvedValue({ isError: true, content: [{ type: 'text', text: JSON.stringify(error) }] })
    await mountShell()
    await flush()
    expect(status().textContent).toContain(message)
    expect(button('open').disabled).toBe(true)
    expect(frame()).toBeNull()
    expect(document.querySelector('button[id*="start"]')).toBeNull()
    if (error.status === 404 || error.status === 409) {
      expect(host.callServerTool).toHaveBeenCalledTimes(1)
      expect(button('preview').hidden).toBe(true)
    }
  })

  it('does not mount a second frame when the status check itself times out', async () => {
    let finish!: () => void
    host.readServerResource.mockImplementationOnce(({ uri }) => new Promise(resolve => {
      finish = () => resolve({ contents: [{ uri, mimeType: 'application/json', text: JSON.stringify(current) }] })
    })).mockImplementationOnce(({ uri }) => ({
      contents: [{ uri, mimeType: 'application/json', text: JSON.stringify({ ...current, blocks: [{ text: '完整预览' }] }) }],
    }))
    await mountShell()
    await vi.advanceTimersByTimeAsync(5000)
    finish()
    await flush()
    expect(frame()).toBeNull()
    expect(document.querySelector('#preview-blocks')?.textContent).toBe('完整预览')
    expect(button('retry-editor').hidden).toBe(false)
  })

  it('rejects a changed document during preview refresh and removes its stale address', async () => {
    host.readServerResource.mockImplementation(({ uri }) => ({
      contents: [{ uri, mimeType: 'application/json', text: JSON.stringify({ ...current, blocks: [{ text: '受限正文' }] }) }],
    }))
    await mountShell()
    await vi.advanceTimersByTimeAsync(5000)
    expect(document.querySelector('#preview-blocks')?.textContent).toBe('受限正文')
    host.readServerResource.mockRejectedValueOnce({ code: -32000, data: { code: 'view-identity-mismatch' } })
    button('preview').click()
    await flush()
    expect(status().textContent).toContain('重新打开')
    expect(input().value).toBe('')
    expect(document.querySelector('#preview-blocks')?.textContent).toBe('')
  })

  it('requires reopening legacy results without a uid', async () => {
    host.firstResult = { content: [], structuredContent: { ...view, uid: undefined } }
    await mountShell()
    expect(status().textContent).toContain('重新打开')
    expect(host.readServerResource).not.toHaveBeenCalled()
    expect(input().value).toBe('')
  })

  const codexContext = { resource: {}, resourceLink: {}, image: {}, structuredContent: {}, text: {} }

  it.each(['Antigravity', 'chatgpt'])('attaches, replaces and clears a saved quote on %s without sending', async name => {
    host.name = name
    host.capabilities.updateModelContext = name === 'Antigravity' ? { text: {} } : codexContext
    host.capabilities.message = { text: {} }
    host.updateModelContext.mockResolvedValue({})
    const port = await openEditor()
    present(port)
    await flush()
    const payload = host.updateModelContext.mock.calls[0][0]
    expect(JSON.parse(payload.content[0].text.split('\n').at(-1))).toEqual(quote)
    expect(payload.content[0].text).toContain('《标准草案》')
    if (name === 'Antigravity') expect(payload.structuredContent).toBeUndefined()
    else expect(payload.structuredContent).toEqual(quote)
    expect(document.querySelector('.attachment-note')!.hasAttribute('hidden')).toBe(false)
    expect(document.querySelector('#quote-panel')!.hasAttribute('hidden')).toBe(true)
    present(port, { ...quote, selectedText: '替换引用' })
    await flush()
    expect(host.updateModelContext.mock.calls[1][0].content[0].text).not.toContain(quote.selectedText)
    if (name !== 'Antigravity') {
      expect(host.updateModelContext.mock.calls[1][0].structuredContent).toEqual({ ...quote, selectedText: '替换引用' })
    }
    button('remove-quote').click()
    await flush()
    expect(host.updateModelContext.mock.calls[2][0]).toEqual({ content: [] })
    expect(host.sendMessage).not.toHaveBeenCalled()
  })

  it('appends WorkBuddy references without offering unsupported replacement or removal', async () => {
    host.name = 'WorkBuddy'
    host.capabilities.updateModelContext = codexContext
    host.updateModelContext.mockResolvedValue({})
    const port = await openEditor()
    present(port)
    await flush()
    const second = { ...quote, selectedText: '另一处' }
    present(port, second)
    await flush()
    const note = document.querySelector<HTMLElement>('.attachment-note')!
    expect(note.hidden).toBe(false)
    expect(note.textContent).toContain('输入框')
    expect(note.querySelector('button')!.hidden).toBe(true)
    expect(button('remove-quote').hidden).toBe(true)
    expect(document.querySelector<HTMLDialogElement>('#quote-panel')!.open).toBe(false)
    port.dispatchEvent(new MessageEvent('message', { data: { type: 'ses:quote-invalidated' } }))
    await flush()
    expect(status().textContent).toContain('旧引用')
    expect(host.updateModelContext.mock.calls.map(([p]) => p.structuredContent)).toEqual([quote, second])
    expect(host.updateModelContext.mock.calls.map(([p]) => JSON.parse(p.content[0].text.split('\n').at(-1)))).toEqual([quote, second])
    expect(host.sendMessage).not.toHaveBeenCalled()
  })

  it('offers copy only when a WorkBuddy append may already have succeeded', async () => {
    host.name = 'WorkBuddy'
    host.capabilities.updateModelContext = codexContext
    host.capabilities.message = { text: {} }
    host.updateModelContext.mockRejectedValue(new Error('timeout'))
    const port = await openEditor()
    present(port)
    await flush()
    expect(host.updateModelContext).toHaveBeenCalledTimes(1)
    expect(button('send-quote').hidden).toBe(true)
    expect(document.querySelector<HTMLTextAreaElement>('#quote-copy')!.value).toContain(JSON.stringify(quote))
    expect(host.sendMessage).not.toHaveBeenCalled()
  })

  it('clears a stale native update even if it finishes after a body edit', async () => {
    host.name = 'Antigravity'
    host.capabilities.updateModelContext = { text: {} }
    let finish!: () => void
    host.updateModelContext.mockImplementationOnce(() => new Promise(resolve => { finish = () => resolve({}) }))
      .mockResolvedValue({})
    const port = await openEditor()
    present(port)
    await flush()
    port.dispatchEvent(new MessageEvent('message', { data: { type: 'ses:quote-invalidated' } }))
    finish()
    await flush()
    expect(host.updateModelContext.mock.calls.map(([data]) => data.content.length)).toEqual([1, 0])
    expect(host.sendMessage).not.toHaveBeenCalled()
  })

  it.each(['chatgpt', 'Antigravity', 'WorkBuddy', 'Other Codex'])('uses a modal for an unverified or rejecting host %s', async name => {
    host.name = name
    host.capabilities.updateModelContext = name === 'Antigravity' ? { text: {} } : codexContext
    host.capabilities.message = { text: {} }
    host.updateModelContext.mockRejectedValue({ code: -32601 })
    const port = await openEditor()
    present(port)
    await flush()
    expect(host.updateModelContext).toHaveBeenCalledTimes(name === 'Other Codex' ? 0 : 1)
    const dialog = document.querySelector<HTMLDialogElement>('dialog#quote-panel')!
    expect(dialog.open).toBe(true)
    dialog.dispatchEvent(new Event('cancel', { cancelable: true }))
    expect(dialog.open).toBe(false)
    expect(host.sendMessage).not.toHaveBeenCalled()
  })

  it.each(['chatgpt', 'WorkBuddy'])('attaches preview only on click and respects the removal support of %s', async name => {
    host.name = name
    host.capabilities.updateModelContext = codexContext
    host.updateModelContext.mockResolvedValue({})
    host.readServerResource.mockImplementation(({ uri }) => {
      const blocks = [{ text: '设备应定期检查。', nodeId: 'p2' }]
      return { contents: [{ uri, mimeType: 'application/json', text: JSON.stringify({ ...current, blocks }) }] }
    })
    await mountShell()
    await vi.advanceTimersByTimeAsync(5000)
    const blocks = document.querySelector('#preview-blocks')!
    const range = document.createRange()
    range.selectNodeContents(blocks.querySelector('p')!.firstChild!)
    document.getSelection()!.removeAllRanges()
    document.getSelection()!.addRange(range)
    document.dispatchEvent(new Event('selectionchange'))
    blocks.dispatchEvent(new MouseEvent('contextmenu'))
    await flush()
    expect(host.updateModelContext).not.toHaveBeenCalled()
    button('quote-preview').click()
    await flush()
    expect(host.updateModelContext.mock.calls[0][0].structuredContent).toMatchObject({
      ...ref, selectedText: '设备应定期检查。', anchor: { nodeId: 'p2' },
    })
    expect(button('quote-preview').hidden).toBe(true)
    const undo = document.querySelector<HTMLButtonElement>('.attachment-note button')!
    expect(undo.hidden).toBe(name === 'WorkBuddy')
    if (name === 'chatgpt') {
      undo.click()
      await flush()
      expect(host.updateModelContext.mock.calls[1][0]).toEqual({ content: [] })
    }
    expect(host.sendMessage).not.toHaveBeenCalled()
  })

  it.each([undefined, { text: {} }, { structuredContent: {} }])('uses a dialog for incomplete Codex capabilities %j', async capability => {
    host.name = 'chatgpt'
    host.capabilities.updateModelContext = capability
    const port = await openEditor()
    present(port)
    await flush()
    expect(host.updateModelContext).not.toHaveBeenCalled()
    expect(document.querySelector<HTMLDialogElement>('#quote-panel')!.open).toBe(true)
    expect(host.sendMessage).not.toHaveBeenCalled()
  })

  it('drops the previous Codex attachment before offering a fallback for a rejected replacement', async () => {
    host.name = 'chatgpt'
    host.capabilities.updateModelContext = codexContext
    host.updateModelContext.mockResolvedValueOnce({}).mockRejectedValueOnce({ code: -32602 }).mockResolvedValue({})
    const port = await openEditor()
    present(port)
    await flush()
    present(port, { ...quote, selectedText: '第二段' })
    await flush()
    expect(host.updateModelContext.mock.calls.map(([p]) => p.content.length)).toEqual([1, 1, 0])
    expect(document.querySelector<HTMLDialogElement>('#quote-panel')!.open).toBe(true)
    expect(document.querySelector('blockquote')!.textContent).toBe('第二段')
    expect(host.sendMessage).not.toHaveBeenCalled()
  })

  it.each(['Antigravity', 'chatgpt'])('keeps a copy if attachment and removal on %s cannot be confirmed', async name => {
    host.name = name
    host.capabilities.updateModelContext = name === 'Antigravity' ? { text: {} } : codexContext
    host.capabilities.message = { text: {} }
    host.updateModelContext.mockRejectedValue(new Error('timeout'))
    const port = await openEditor()
    present(port)
    await flush()
    expect(host.updateModelContext.mock.calls.map(([data]) => data.content.length)).toEqual([1, 0])
    expect(document.querySelector<HTMLTextAreaElement>('#quote-copy')!.value).toContain(JSON.stringify(quote))
    expect(button('send-quote').disabled).toBe(true)
    expect(host.sendMessage).not.toHaveBeenCalled()
  })

  it('clears attached context when the editor is closed', async () => {
    host.name = 'Antigravity'
    host.capabilities.updateModelContext = { text: {} }
    host.updateModelContext.mockResolvedValue({})
    const port = await openEditor()
    present(port)
    await flush()
    const done = host.teardown!()
    const { requestId } = port.postMessage.mock.calls[1][0]
    port.dispatchEvent(new MessageEvent('message', { data: { type: 'ses:flushed', requestId, result: 'saved' } }))
    await done
    expect(host.updateModelContext.mock.calls.map(([data]) => data.content.length)).toEqual([1, 0])
    expect(frame()).toBeNull()
  })

  it.each(['Antigravity', 'chatgpt', 'WorkBuddy'])('does not attach a superseded revision on %s', async name => {
    host.name = name
    host.capabilities.updateModelContext = name === 'Antigravity' ? { text: {} } : codexContext
    const port = await openEditor()
    present(port, { ...quote, revision: 2 })
    await flush()
    expect(host.updateModelContext).not.toHaveBeenCalled()
    expect(host.sendMessage).not.toHaveBeenCalled()
    expect(status().textContent).toContain('版本')
  })

  it('keeps the address available in a dismissible menu without using toolbar space', async () => {
    await openEditor()
    expect(document.querySelector('.address')!.hasAttribute('hidden')).toBe(true)
    button('more').click()
    expect(button('more').getAttribute('aria-expanded')).toBe('true')
    expect(input().value).toBe(editorUrl)
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    expect(button('more').getAttribute('aria-expanded')).toBe('false')
  })

  it('never sends on selection or cancel, separates the instruction and never duplicates a send', async () => {
    host.capabilities.message = { text: {} }
    host.sendMessage.mockResolvedValue({})
    const port = await openEditor()
    present(port, { ...quote, uid: 'other' })
    expect(document.querySelector('#quote-panel')?.hasAttribute('hidden')).toBe(true)
    present(port)
    expect(document.querySelector('#quote-panel script')).toBeNull()
    button('cancel-quote').click()
    expect(host.sendMessage).not.toHaveBeenCalled()
    present(port)
    document.querySelector<HTMLInputElement>('#quote-instruction')!.value = '改为应'
    button('send-quote').click()
    button('send-quote').click()
    await flush()
    expect(host.sendMessage).toHaveBeenCalledTimes(1)
    const sent = host.sendMessage.mock.calls[0][0].content[0].text
    expect(sent).toContain('改为应')
    expect(sent).toContain(JSON.stringify(quote))
  })

  it.each(['denied', 'timeout', 'unsupported', 'stale'])('offers copy without automatic resend for %s', async reason => {
    if (reason !== 'unsupported') host.capabilities.message = { text: {} }
    const port = await openEditor()
    if (reason === 'stale') host.readServerResource.mockImplementationOnce(({uri}) => ({
      contents: [{ uri, mimeType:'application/json', text: JSON.stringify({ ...current, revision:4 }) }],
    }))
    if (reason === 'timeout') host.sendMessage.mockRejectedValue(new Error('timeout'))
    else host.sendMessage.mockResolvedValue({ isError: true })
    present(port)
    document.querySelector<HTMLInputElement>('#quote-instruction')!.value = '核对这句话'
    button('send-quote').click()
    await flush()
    expect(host.sendMessage).toHaveBeenCalledTimes(['unsupported','stale'].includes(reason) ? 0 : 1)
    expect(document.querySelector<HTMLTextAreaElement>('#quote-copy')!.value).toContain('核对这句话')
    expect(button('send-quote').disabled).toBe(true)
  })

  it.each(['saved', 'draft'])('waits for a matching %s acknowledgement before destroying the editor', async result => {
    const port = await openEditor()
    const done = host.teardown!()
    const duplicate = host.teardown!()
    expect(port.postMessage).toHaveBeenCalledTimes(2) // 一次发票、一次请求保存
    const { type, requestId } = port.postMessage.mock.calls[1][0]
    expect(type).toBe('ses:flush')
    expect(requestId).toEqual(expect.any(String))
    port.dispatchEvent(new MessageEvent('message', { data: { type: 'ses:flushed', requestId: 'stale', result } }))
    await flush()
    expect(port.close).not.toHaveBeenCalled()
    expect(frame()).toBeTruthy()
    port.dispatchEvent(new MessageEvent('message', { data: { type: 'ses:flushed', requestId, result } }))
    await Promise.all([done, duplicate])
    expect(port.close).toHaveBeenCalledTimes(1)
    expect(frame()).toBeNull()
    host.sendResult(host.firstResult!)
    await flush()
    expect(frame()).toBeNull()
  })

  it.each(['failed', 'timeout'])('keeps the live editor if a flush returns %s', async result => {
    const port = await openEditor()
    const failed = expect(host.teardown!()).rejects.toThrow()
    const { requestId } = port.postMessage.mock.calls[1][0]
    if (result === 'timeout') await vi.advanceTimersByTimeAsync(5000)
    else port.dispatchEvent(new MessageEvent('message', { data: { type: 'ses:flushed', requestId, result } }))
    await failed
    expect(frame()?.hidden).toBe(false)
    expect(port.close).not.toHaveBeenCalled()
    expect(status().textContent).toContain('保存')
  })

  it('requires a trusted hello and sends credentials only over the transferred port', async () => {
    await mountShell()
    await flush()
    expect(frame()?.hidden).toBe(true)
    expect(host.readServerResource).toHaveBeenCalledExactlyOnceWith({
      uri: 'ses://status/10/document-test',
    }, { timeout: 5000 })
    frame().dispatchEvent(new Event('load'))
    sendHello(window)
    sendHello(child, origin + '.invalid')
    sendHello(child, origin, 'short')
    await flush()
    expect(host.readServerResource).toHaveBeenCalledTimes(1)
    sendHello()
    sendHello()
    await flush()
    expect(host.readServerResource).toHaveBeenCalledTimes(2)
    expect(host.readServerResource).toHaveBeenLastCalledWith({
      uri: 'ses://view-session/10/document-test?nonce=' + nonce,
    }, { timeout: 5000 })
    expect(postMessage).toHaveBeenCalledExactlyOnceWith({ type: 'ses:init', nonce }, origin, [expect.anything()])
    expect(ports[0].postMessage).toHaveBeenCalledExactlyOnceWith({ type: 'ses:ticket', ticket: ticket() })
    expect(frame().hidden).toBe(true)
    ports[0].onmessage!(new MessageEvent('message', { data: { type: 'ses:ready', ...ref, revision: 3 } }))
    expect(frame().hidden).toBe(false)
    await vi.advanceTimersByTimeAsync(6000)
    expect(frame().hidden).toBe(false)
    frame().dispatchEvent(new Event('load'))
    expect(ports[0].close).toHaveBeenCalled()
    expect(frame().hidden).toBe(true)
    await vi.advanceTimersByTimeAsync(5000)
    expect(frame()).toBeNull()
  })

  it('uses the app-only ticket metadata and rejects a ready from a different database', async () => {
    host.capabilities = { serverTools: {} }
    host.callServerTool.mockResolvedValueOnce({ structuredContent: current })
      .mockResolvedValueOnce({ _meta: { viewTicket: ticket() } })
    await mountShell()
    await flush()
    sendHello()
    await flush()
    expect(host.callServerTool).toHaveBeenNthCalledWith(2, {
      name: 'read_view_session', arguments: { ...ref, nonce },
    }, { timeout: 5000 })
    expect(ports[0].postMessage).toHaveBeenCalledWith({ type: 'ses:ticket', ticket: ticket() })
    ports[0].onmessage!(new MessageEvent('message', { data: { type: 'ses:ready', ...ref, uid: 'other', revision: 3 } }))
    expect(frame()).toBeNull()
    expect(ports[0].close).toHaveBeenCalled()
    expect(button('open').disabled).toBe(true)
  })

  it('rechecks identity immediately before opening the external link', async () => {
    await mountShell()
    await flush()
    host.readServerResource.mockImplementationOnce(({ uri }) => ({
      contents: [{ uri, mimeType: 'application/json', text: JSON.stringify({ ...current, uid: 'different' }) }],
    }))
    button('open').click()
    await flush()
    expect(host.openLink).not.toHaveBeenCalled()
    expect(button('open').disabled).toBe(true)
    expect(input().value).toBe('')
    expect(frame()).toBeNull()
  })

  it('keeps the T04 preview if the host strips app-only ticket metadata', async () => {
    host.capabilities = { serverTools: {} }
    host.callServerTool.mockResolvedValueOnce({ structuredContent: current })
      .mockResolvedValueOnce({ structuredContent: { viewTicket: ticket() } })
      .mockResolvedValueOnce({ structuredContent: { ...current, blocks: [{ text: '正文' }] } })
    await mountShell()
    await flush()
    sendHello()
    await flush()
    expect(postMessage).not.toHaveBeenCalled()
    expect(frame()).toBeNull()
    expect(button('preview').hidden).toBe(false)
    button('preview').click()
    await flush()
    expect(document.querySelector('#preview-blocks')?.textContent).toBe('正文')
  })

  it('retains read-only preview when the host denies status access', async () => {
    host.readServerResource.mockRejectedValueOnce(new Error('denied'))
    await mountShell()
    await flush()
    expect(frame()).toBeNull()
    expect(button('open').disabled).toBe(true)
    expect(button('preview').hidden).toBe(false)
  })

  it('never tries to open a link without an identity channel', async () => {
    host.capabilities = { openLinks: {} }
    await mountShell()
    expect(button('open').disabled).toBe(true)
    expect(input().value).toBe(editorUrl)
  })

  it('binds the encoded node to the editor URL and keeps archived documents read-only', async () => {
    const base = 'http://127.0.0.1:5173/editor/10'
    const url = base + '?embed=mcp-app&node=a%26b%3D%23%3F'
    const result = { content: [], structuredContent: { ...view, editorUrl: base, nodeId: 'a&b=#?', embedUrl: url } }
    host.firstResult = result
    await mountShell()
    await flush()
    expect(frame()?.referrerPolicy).toBe('origin')
    expect(Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype, 'src')?.set).toHaveBeenCalledWith(url)
    host.readServerResource.mockImplementationOnce(({ uri }) => ({
      contents: [{ uri, mimeType: 'application/json', text: JSON.stringify({ ...current, archivedAt: '2026-12-01' }) }],
    }))
    host.sendResult(result)
    await flush()
    expect(frame()).toBeNull()
    expect(status().textContent).toContain('已归档')
    expect(button('preview').hidden).toBe(false)
  })

  it('closes the old port before a new result and ignores a late ready', async () => {
    await mountShell()
    await flush()
    sendHello()
    await flush()
    const late = ports[0].onmessage!
    host.sendResult({ content: [], structuredContent: { ...view, embedUrl } })
    await flush()
    expect(ports[0].close).toHaveBeenCalled()
    late(new MessageEvent('message', { data: { type: 'ses:ready', ...ref, revision: 3 } }))
    expect(frame()?.hidden).toBe(true)
    expect(status().textContent).toContain('正在连接')
    sendHello()
    await flush()
    ports[1].onmessage!(new MessageEvent('message', { data: { type: 'ses:error' } }))
    expect(frame()).toBeNull()
    expect(ports[1].close).toHaveBeenCalled()
  })

  it.each([
    ['no-hello', '宿主允许访问本机'],
    ['opaque', '编辑器来源无法验证'],
    ['csp', '宿主策略阻止嵌入编辑器'],
    ['ticket', '获取编辑授权超时'],
    ['ready', '编辑器未完成初始化'],
  ])('distinguishes %s on fallback without exposing a ticket', async (stage, reason) => {
    await mountShell()
    await flush()
    if (stage === 'opaque') sendHello(child, 'null')
    if (stage === 'csp') document.dispatchEvent(Object.assign(new Event('securitypolicyviolation'), {
      disposition: 'enforce', effectiveDirective: 'frame-src', blockedURI: editorUrl,
    }))
    if (stage === 'ticket') host.readServerResource.mockImplementationOnce(() => new Promise(() => {}))
    if (stage === 'ready' || stage === 'ticket') sendHello()
    await vi.advanceTimersByTimeAsync(stage === 'csp' ? 0 : 5000)
    if (stage === 'csp') expect(status().textContent).toContain('工作台链接')
    expect(status().textContent).toContain(reason)
    expect(frame()).toBeNull()
    if (stage !== 'ready') expect(postMessage).not.toHaveBeenCalled()
  })

  it('ignores report-only or unrelated frame violations and preserves the active editor', async () => {
    await mountShell()
    await flush()
    const block = (disposition: string, blockedURI: string) => document.dispatchEvent(Object.assign(
      new Event('securitypolicyviolation'), { disposition, effectiveDirective: 'frame-src', blockedURI },
    ))
    block('report', editorUrl)
    block('enforce', 'https://example.org/')
    sendHello()
    await flush()
    ports[0].onmessage!(new MessageEvent('message', { data: { type: 'ses:ready', ...ref, revision: 3 } }))
    block('enforce', editorUrl)
    await vi.advanceTimersByTimeAsync(5000)
    expect(frame()?.hidden).toBe(false)
    expect(ports[0].close).not.toHaveBeenCalled()
  })

  it('drops a ticket that arrives after the handshake deadline', async () => {
    await mountShell()
    await flush()
    let resolve!: (value: unknown) => void
    host.readServerResource.mockImplementationOnce(() => new Promise(done => { resolve = done }))
    sendHello()
    await vi.advanceTimersByTimeAsync(5000)
    expect(frame()).toBeNull()
    resolve({ contents: [{
      uri: 'ses://view-session/10/document-test?nonce=' + nonce,
      mimeType: 'application/json', text: JSON.stringify(ticket()),
    }] })
    await flush()
    expect(postMessage).not.toHaveBeenCalled()
  })

  it.each([
    embedUrl.replace('localhost', '127.1'), embedUrl.replace('localhost', 'example.org'),
    embedUrl.replace('5173', '5174'), embedUrl.replace('/10', '/11'), embedUrl + '#',
    embedUrl + '&node=x', embedUrl + '&embed=mcp-app', embedUrl + '&viewToken=SECRET',
    embedUrl.replace('/editor/', '/other/../editor/'), editorUrl,
  ])('never embeds an unexpected URL %s', async (url) => {
    host.firstResult = { content: [], structuredContent: { ...view, embedUrl: url } }
    await mountShell()
    await flush()
    expect(frame()).toBeNull()
  })
})
