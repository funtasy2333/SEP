import { App, type McpUiDisplayMode, type McpUiHostContext } from '@modelcontextprotocol/ext-apps'
import { VIEW_PREVIEW_TOOL, VIEW_SESSION_TOOL, type Preview, type ViewResult } from '@ses/shared'
import { embedTarget, sameDocument, startFrame, validRevision } from './frame'
import { createQuotePanel } from './quote-panel'
import './shell.css'

function documentLink(value: unknown): URL | undefined {
  if (!value || typeof value !== 'object') return
  const view = value as Partial<ViewResult>
  if (
    typeof view.documentId !== 'number' || !Number.isSafeInteger(view.documentId) || view.documentId < 1 ||
    !validRevision(view.revision) ||
    typeof view.uid !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(view.uid) ||
    typeof view.title !== 'string' ||
    typeof view.editorUrl !== 'string' || !/^https?:\/\/[^/]/i.test(view.editorUrl) ||
    /[\\\r\n\t]/.test(view.editorUrl) || !URL.canParse(view.editorUrl)
  ) return

  const url = new URL(view.editorUrl)
  if (!url.username && !url.password && !/[?#]/.test(url.href) &&
      url.pathname.endsWith(`/editor/${view.documentId}`)) return url
}

function requestFlush(port: MessagePort, signal: AbortSignal): Promise<boolean> {
  const requestId = crypto.randomUUID()
  return new Promise(resolve => {
    const timeout = window.setTimeout(cancel, 5000)
    function finish(ok: boolean) {
      window.clearTimeout(timeout)
      port.removeEventListener('message', reply)
      signal.removeEventListener('abort', cancel)
      resolve(ok)
    }
    function cancel() { finish(false) }
    function reply({ data }: MessageEvent) {
      if (data?.type !== 'ses:flushed' || data.requestId !== requestId) return
      finish(data.result === 'saved' || data.result === 'draft')
    }
    signal.addEventListener('abort', cancel, { once: true })
    port.addEventListener('message', reply)
    try { port.postMessage({ type: 'ses:flush', requestId }) } catch { cancel() }
  })
}

export async function mountShell(): Promise<void> {
  document.body.innerHTML = `
    <main class="shell">
      <header>
        <h1>SES 文档</h1>
        <div class="actions">
          <button type="button" id="fullscreen" hidden>全屏</button>
          <button type="button" id="preview" hidden>查看只读预览</button>
          <button type="button" id="open" disabled>在 SES 中打开</button>
        </div>
      </header>
      <div class="address" hidden>
        <input type="text" aria-label="SES 文档地址" readonly spellcheck="false">
        <button type="button" id="copy">复制地址</button>
      </div>
      <p role="status">正在等待文档信息…</p>
      <section id="preview-section" aria-label="只读预览" hidden>
        <p id="preview-status" aria-live="polite"></p>
        <div id="preview-blocks"></div>
        <button type="button" id="next-preview" hidden>下一页</button>
      </section>
    </main>`

  const root = document.documentElement
  const heading = document.querySelector('h1')!
  const address = document.querySelector<HTMLElement>('.address')!
  const urlInput = document.querySelector('input')!
  const status = document.querySelector<HTMLElement>('[role="status"]')!
  const copy = document.querySelector<HTMLButtonElement>('#copy')!
  const open = document.querySelector<HTMLButtonElement>('#open')!
  const fullscreen = document.querySelector<HTMLButtonElement>('#fullscreen')!
  const previewButton = document.querySelector<HTMLButtonElement>('#preview')!
  const previewSection = document.querySelector<HTMLElement>('#preview-section')!
  const previewStatus = document.querySelector<HTMLElement>('#preview-status')!
  const previewBlocks = document.querySelector<HTMLElement>('#preview-blocks')!
  const nextButton = document.querySelector<HTMLButtonElement>('#next-preview')!

  const app = new App({ name: 'SES 文档视图', version: '1.0.0' })
  let mode: McpUiDisplayMode = 'inline'
  let availableModes: McpUiDisplayMode[] = []
  let currentView: ViewResult | undefined
  let nextCursor: string | undefined
  let disposeFrame: (() => void) | undefined

  let editorPort: MessagePort | undefined
  let teardown: Promise<Record<string, never>> | undefined
  const lifetime = new AbortController()

  const quotes = createQuotePanel(app, status, () => currentView, session, () => {})

  function bindEditor(port: MessagePort, revision: number) {
    editorPort = port
    status.textContent = `当前版本 ${revision}`
    port.addEventListener('message', ({ data }) => {
      if (port !== editorPort || teardown) return
      if (data?.type === 'ses:quote') quotes.present(data.quote)
      if (data?.type === 'ses:quote-invalidated') quotes.invalidate()
    })
  }

  function clearView() {
    quotes.clear()
    editorPort = undefined
    disposeFrame?.()
    disposeFrame = undefined
    currentView = undefined
    urlInput.value = ''
    address.hidden = true
    previewSection.hidden = true
    previewBlocks.replaceChildren()
    updateActions()
  }

  function invalidateView() {
    clearView()
    status.textContent = '无法核实文档身份，请重新打开文档。'
  }

  async function readResource(uri: string): Promise<unknown> {
    const { contents } = await app.readServerResource({ uri }, { timeout: 5000 })
    const item = contents.find(item => item.uri === uri && item.mimeType === 'application/json')
    if (!item || !('text' in item)) throw new Error('Invalid resource')
    return JSON.parse(item.text)
  }

  async function session(view: ViewResult, nonce?: string): Promise<unknown> {
    const { documentId, uid } = view
    if (serverChannel() === 'resource') {
      const path = documentId + '/' + encodeURIComponent(uid)
      return readResource(nonce ? `ses://view-session/${path}?nonce=${nonce}` : `ses://status/${path}`)
    }
    const result = await app.callServerTool({
      name: VIEW_SESSION_TOOL, arguments: { documentId, uid, ...(nonce && { nonce }) },
    }, { timeout: 5000 })
    if (result.isError) throw new Error('Session unavailable')
    return nonce ? result._meta?.viewTicket : result.structuredContent
  }

  async function checkIdentity(view: ViewResult) {
    try {
      const data = await session(view) as Partial<ViewResult> & { archivedAt?: unknown }
      if (view !== currentView) return
      if (data && !sameDocument(view, data)) return invalidateView()
      if (data && validRevision(data.revision) &&
          (data.archivedAt === null || typeof data.archivedAt === 'string')) return data
    } catch {
      // 资源代理可能将换库与删除统一转换为读取失败，不能继续使用旧地址。
    }
    if (view === currentView) {
      urlInput.value = ''
      address.hidden = true
      updateActions()
      status.textContent = '无法核实文档身份，可尝试只读预览。'
    }
  }

  async function embed(view: ViewResult, url: URL) {
    status.textContent = '正在核对文档身份…'
    const data = await checkIdentity(view)
    if (!data || view !== currentView) return
    if (data.archivedAt !== null) {
      status.textContent = '文档已归档，仅支持只读预览。'
      return
    }
    disposeFrame = startFrame(document.querySelector('main')!, url, view, {
      ticket: nonce => session(view, nonce),
      waiting: () => { quotes.clear(); editorPort = undefined; status.textContent = '正在连接 SES 编辑器…' },
      ready: bindEditor,
      failed: reason => {
        if (reason === 'identity') return invalidateView()
        status.textContent = reason === 'timeout' ? '编辑器连接超时，可查看只读预览。' : '编辑器授权失败，可查看只读预览。'
      },
    })
  }

  function dispose() {
    lifetime.abort()
    window.removeEventListener('pagehide', dispose)
    clearView()
  }

  async function closeAfterSave(): Promise<Record<string, never>> {
    const port = editorPort
    if (port) {
      const saved = await requestFlush(port, lifetime.signal)
      if (!saved || editorPort !== port) {
        teardown = undefined
        status.textContent = '未确认修改已保存，请保留卡片并立即保存或复制。'
        throw new Error('SES 未确认保存')
      }
    }
    dispose()
    return {}
  }

  window.addEventListener('pagehide', dispose, { once: true })
  app.onteardown = () => teardown ??= closeAfterSave()

  function serverChannel() {
    const capabilities = app.getHostCapabilities()
    if (capabilities?.serverResources) return 'resource'
    if (capabilities?.serverTools) return 'app-tool'
  }

  function updateFullscreen() {
    fullscreen.hidden = !availableModes.includes(mode === 'fullscreen' ? 'inline' : 'fullscreen')
    fullscreen.textContent = mode === 'fullscreen' ? '退出全屏' : '全屏'
  }

  function updateHostContext(context: McpUiHostContext) {
    if (context.theme) root.dataset.theme = context.theme
    if (context.displayMode) mode = context.displayMode
    if (context.availableDisplayModes) availableModes = context.availableDisplayModes
    if (context.containerDimensions) {
      const size = context.containerDimensions
      const width = 'width' in size ? size.width : size.maxWidth
      const height = 'height' in size ? size.height : size.maxHeight
      root.style.setProperty('--container-width', width === undefined ? '' : `${width}px`)
      root.style.setProperty('--container-height', height === undefined ? '' : `${height}px`)
    }
    updateFullscreen()
  }

  function updateActions() {
    open.disabled = !urlInput.value || !serverChannel() || !app.getHostCapabilities()?.openLinks
    previewButton.hidden = !currentView || !serverChannel()
  }

  function selectAddress(message: string) {
    urlInput.focus()
    urlInput.select()
    status.textContent = message
  }

  app.ontoolresult = ({ isError, structuredContent }) => {
    if (lifetime.signal.aborted || teardown) return
    const url = !isError && documentLink(structuredContent)
    if (!url) return

    clearView()
    currentView = { ...structuredContent as ViewResult }
    heading.textContent = currentView.title.trim() || 'SES 文档'
    urlInput.value = url.href
    address.hidden = false
    status.textContent = ''
    nextCursor = undefined
    nextButton.hidden = true
    previewButton.disabled = false
    updateActions()
    const target = embedTarget(currentView)
    if (target && serverChannel()) void embed(currentView, target)
  }
  app.onhostcontextchanged = updateHostContext

  copy.onclick = async () => {
    const manualCopy = '地址已选中，可按 ⌘C（Mac）或 Ctrl+C 手动复制。'
    selectAddress(manualCopy)
    if (!navigator.clipboard) return
    try {
      await navigator.clipboard.writeText(urlInput.value)
      if (status.textContent === manualCopy) status.textContent = '已复制地址。'
    } catch {
      // 保留用户操作时的选区，宿主可能禁用剪贴板写入。
    }
  }

  open.onclick = async () => {
    const view = currentView
    if (open.disabled || !view) return
    open.disabled = true
    status.textContent = '正在请求宿主打开 SES 工作台…'
    try {
      if (!await checkIdentity(view) || view !== currentView) return
      const response = await app.openLink({ url: view.editorUrl }, { timeout: 5000 })
      if (view !== currentView) return
      if (response.isError) {
        selectAddress('宿主未能打开工作台，请复制地址到浏览器。')
      } else {
        status.textContent = '已请求打开工作台。若未打开，请使用对话中的工作台链接。'
      }
    } catch {
      if (view === currentView) selectAddress('未能确认工作台已打开，请复制地址到浏览器。')
    } finally {
      if (view === currentView) updateActions()
    }
  }

  async function loadPreview(cursor?: string) {
    const view = currentView
    const channel = serverChannel()
    if (!view || !channel || previewButton.disabled) return
    const { documentId, uid } = view
    previewButton.disabled = true
    nextButton.disabled = true
    previewSection.hidden = false
    previewStatus.textContent = '正在读取只读预览…'

    try {
      let data: unknown
      if (channel === 'app-tool') {
        const result = await app.callServerTool({
          name: VIEW_PREVIEW_TOOL, arguments: { documentId, uid, ...(cursor && { cursor }) },
        }, { timeout: 5000 })
        if (!result.isError) data = result.structuredContent
      } else {
        const base = `ses://document-preview/${documentId}/${encodeURIComponent(uid)}`
        const uri = cursor ? `${base}?cursor=${encodeURIComponent(cursor)}` : base
        data = await readResource(uri)
      }
      if (view !== currentView) return

      const page = data as Partial<Preview> | undefined
      if (!page || page.documentId !== documentId || page.uid !== uid ||
          !validRevision(page.revision) ||
          !Array.isArray(page.blocks) || (page.next !== undefined && typeof page.next !== 'string')) {
        throw new Error('Invalid preview result')
      }
      const content = document.createDocumentFragment()
      for (const block of page.blocks) {
        if (!block || typeof block.text !== 'string') throw new Error('Invalid preview block')
        const paragraph = document.createElement('p')
        if (typeof block.nodeId === 'string') paragraph.dataset.nodeId = block.nodeId
        if (typeof block.clauseLabel === 'string') paragraph.dataset.clauseLabel = block.clauseLabel
        paragraph.textContent = block.text
        content.append(paragraph)
      }
      previewBlocks.replaceChildren(content)
      nextCursor = page.next
      nextButton.hidden = !nextCursor
      const source = channel === 'app-tool' ? '通过 App 专用工具读取' : '通过 MCP 资源读取'
      previewStatus.textContent = `${source} · 版本 ${page.revision}${page.blocks.length ? '' : ' · 暂无正文'}`
    } catch {
      if (view === currentView) previewStatus.textContent = '无法读取只读预览，可重试或打开工作台。'
    } finally {
      if (view === currentView) {
        previewButton.disabled = false
        nextButton.disabled = false
      }
    }
  }

  previewButton.onclick = () => void loadPreview()
  nextButton.onclick = () => { if (nextCursor) void loadPreview(nextCursor) }

  fullscreen.onclick = async () => {
    if (fullscreen.hidden || fullscreen.disabled) return
    const requested = mode === 'fullscreen' ? 'inline' : 'fullscreen'
    fullscreen.disabled = true
    try {
      const result = await app.requestDisplayMode({ mode: requested })
      mode = result.mode
      status.textContent = mode === requested ? '' : '宿主未切换显示模式。'
    } catch {
      status.textContent = '宿主未切换显示模式。'
    } finally {
      fullscreen.disabled = false
      updateFullscreen()
    }
  }

  try {
    await app.connect()
    updateHostContext(app.getHostContext() ?? {})
    updateActions()
  } catch {
    status.textContent = urlInput.value ? '请复制地址到浏览器。' : '无法连接宿主，请使用工具结果中的地址。'
  }
}
