import { App, type McpUiDisplayMode, type McpUiHostContext } from '@modelcontextprotocol/ext-apps'
import { VIEW_PREVIEW_TOOL, VIEW_SESSION_TOOL, type Preview, type ViewResult } from '@ses/shared'
import { embedTarget, sameDocument, startFrame, validRevision } from './frame'
import { createQuotePanel } from './quote-panel'
import { initialState, transition, type ViewEvent } from './state'
import { previewQuote, previewRefresh, renderPreview } from './preview'
import './shell.css'

function failure(error: unknown): 'identity' | 'missing' | 'denied' | 'offline' | 'unknown' {
  const e = error as { data?: { code?: string }; status?: number; code?: string | number } | null
  if (e?.data?.code === 'view-identity-mismatch' || e?.code === 'view-identity-mismatch') return 'identity'
  if (e?.code === -32002 || e?.status === 404) return 'missing'
  if (e?.status === 403 || e?.code === 'access-denied') return 'denied'
  if (e?.code === 'ses-offline' || e?.data?.code === 'ses-offline') return 'offline'
  return 'unknown'
}

function toolError(content: unknown[], launcher: unknown) {
  const item = content?.[0] as { text?: string } | undefined
  if (typeof item?.text === 'string') {
    try { return { ...JSON.parse(item.text), launcher } } catch { /* 宿主可能只提供说明文本。 */ }
  }
  return new Error('Session unavailable')
}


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
        <svg class="doc-icon" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" aria-hidden="true">
          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6M8 12h8M8 16h6"/>
        </svg>
        <div class="title"><h1>SES 文档</h1><small id="revision-label"></small></div>
        <div class="actions">
          <button type="button" id="fullscreen" hidden>全屏</button>
          <button type="button" id="open" disabled>在 SES 中打开<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M4 12L12 4M5 4h7v7"/></svg></button>
          <button id="more" type="button" aria-label="更多操作" aria-expanded="false" aria-controls="address-menu" hidden>
            <svg width="18" height="18" viewBox="0 0 18 18" fill="currentColor" aria-hidden="true"><circle cx="3" cy="9" r="1.5"/><circle cx="9" cy="9" r="1.5"/><circle cx="15" cy="9" r="1.5"/></svg>
          </button>
        </div>
        <div class="address" id="address-menu" hidden>
          <label for="doc-address">工作台地址</label>
          <div class="actions">
            <input type="text" id="doc-address" aria-label="SES 文档地址" readonly spellcheck="false">
            <button type="button" id="copy">复制地址</button>
          </div>
          <button type="button" id="remove-quote" hidden>移除对话引用</button>
        </div>
      </header>
      <div class="actions" id="fallback-actions">
        <button type="button" id="retry-editor" hidden>重试编辑器</button>
        <button type="button" id="preview" hidden>查看只读预览</button>
      </div>
      <p role="status">正在等待文档信息…</p>
      <section id="preview-section" aria-label="只读预览" hidden>
        <p id="preview-status" aria-live="polite"></p>
        <div id="preview-blocks"></div>
        <button type="button" id="next-preview" hidden>下一页</button>
      </section>
      <div id="quote-bar">
        <span class="quote-hint">选中文字，添加到对话</span>
        <button type="button" id="quote-preview" hidden>
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.4" aria-hidden="true">
            <path d="M5 11.5H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v5.5a2 2 0 0 1-2 2H9l-4 3zM6 6.8h4M8 4.8v4"/>
          </svg>
          添加到对话
        </button>
      </div>
    </main>`

  const root = document.documentElement
  const heading = document.querySelector('h1')!
  const address = document.querySelector<HTMLElement>('.address')!
  const more = document.querySelector<HTMLButtonElement>('#more')!
  const urlInput = document.querySelector('input')!
  const status = document.querySelector<HTMLElement>('[role="status"]')!
  const copy = document.querySelector<HTMLButtonElement>('#copy')!
  const open = document.querySelector<HTMLButtonElement>('#open')!
  const fullscreen = document.querySelector<HTMLButtonElement>('#fullscreen')!
  const shell = document.querySelector('main')!
  const previewButton = document.querySelector<HTMLButtonElement>('#preview')!
  const previewSection = document.querySelector<HTMLElement>('#preview-section')!
  const previewStatus = document.querySelector<HTMLElement>('#preview-status')!
  const previewBlocks = document.querySelector<HTMLElement>('#preview-blocks')!
  const nextButton = document.querySelector<HTMLButtonElement>('#next-preview')!

  const retry = document.querySelector<HTMLButtonElement>('#retry-editor')!
  const quotePreview = document.querySelector<HTMLButtonElement>('#quote-preview')!
  const revisions = document.querySelector<HTMLElement>('#revision-label')!
  const app = new App({ name: 'SES 文档视图', version: '1.0.0' })
  let mode: McpUiDisplayMode = 'inline'
  let modeRevision = 0
  let availableModes: McpUiDisplayMode[] = []
  let currentView: ViewResult | undefined
  let page: Preview | undefined
  let busy = false
  let deadline: number | undefined
  let state = { ...initialState, visible: document.visibilityState !== 'hidden' }
  let disposeFrame: (() => void) | undefined

  let editorPort: MessagePort | undefined
  let teardown: Promise<Record<string, never>> | undefined
  const lifetime = new AbortController()

  const refresh = previewRefresh(() => state.mode === 'preview' && state.visible, () => loadPreview(undefined, true))
  const quotes = createQuotePanel(app, status, () => currentView, session, () => {
    if (state.mode === 'preview') {
      quotePreview.hidden = true
      refresh.start()
    }
  })

  function change(event: ViewEvent) {
    state = transition(state, event)
    updateActions()
  }

  function showRevision(revision: number) {
    if (currentView) revisions.textContent = '最初版本 ' + currentView.revision + ' · 当前版本 ' + revision
  }

  function sendTheme() {
    if (root.dataset.theme) editorPort?.postMessage({ type: 'ses:theme', theme: root.dataset.theme })
  }

  function bindEditor(port: MessagePort, revision: number) {
    editorPort = port
    change({ type: 'ready', attempt: state.attempt })
    showRevision(revision)
    status.textContent = ''
    sendTheme()
    port.addEventListener('message', ({ data }) => {
      if (port !== editorPort || teardown) return
      if (data?.type === 'ses:revision' && currentView && sameDocument(currentView, data) &&
          validRevision(data.revision)) showRevision(data.revision)
      if (data?.type === 'ses:quote') quotes.present(data.quote)
      if (data?.type === 'ses:quote-invalidated') quotes.invalidate()
    })
  }

  function stopPreview() {
    refresh.stop()
    page = undefined
    busy = false
    previewSection.hidden = nextButton.hidden = quotePreview.hidden = true
    previewBlocks.replaceChildren()
  }

  let recovery: AbortController | undefined
  function clearRecovery() {
    recovery?.abort()
    recovery = undefined
    document.querySelector('#start-ses')?.remove()
  }

  async function offerStart(error: unknown) {
    clearRecovery()
    const view = currentView
    if (!view || editorPort || !app.getHostCapabilities()?.serverTools) return
    const controller = recovery = new AbortController()
    const { signal } = controller
    let data: unknown
    try {
      data = serverChannel() === 'resource'
        ? await readResource('ses://launcher', signal)
        : (error as { launcher?: unknown })?.launcher
    } catch { /* 无资源代理时保留手动启动提示，允许下次获得焦点时刷新。 */ }
    if (signal.aborted) return
    if (!data || typeof data !== 'object' || Object.keys(data).length !== 2 ||
        !('version' in data) || data.version !== 1 || !('tool' in data) || data.tool !== 'start_ses') {
      clearRecovery()
      return
    }

    const start = document.createElement('button')
    start.id = 'start-ses'
    start.type = 'button'
    start.textContent = '启动 SES'
    retry.before(start)
    status.textContent = 'SES 当前离线。'
    start.onclick = async () => {
      if (signal.aborted || start.disabled || busy) return
      start.disabled = true
      busy = true
      updateActions()
      status.textContent = '正在后台启动 SES…'
      try {
        const result = await app.callServerTool({ name: 'start_ses', arguments: {} }, { timeout: 305000, signal })
        if (signal.aborted) return
        if (result.isError) throw new Error('Startup failed')
        busy = false
        clearRecovery()
        const target = embedTarget(view)
        if (target) void embed(view, target)
        else {
          status.textContent = ''
          void loadPreview()
        }
      } catch {
        if (signal.aborted) return
        busy = start.disabled = false
        updateActions()
        status.textContent = '未能启动 SES，请重试或手动启动。'
      }
    }
  }

  function clearView() {
    clearRecovery()
    window.clearTimeout(deadline)
    stopPreview()
    revisions.textContent = ''
    const cleanup = quotes.clear()
    editorPort = undefined
    disposeFrame?.()
    disposeFrame = undefined
    currentView = undefined
    urlInput.value = ''
    toggleAddress(false)
    updateActions()
    return cleanup
  }

  function invalidateView(message = '无法核实文档身份，请重新打开文档。') {
    if (!editorPort) {
      clearView()
      change({ type: 'error' })
    } else {
      // 链接复核失败不能销毁尚有本地修改的工作台。
      quotes.invalidate()
      toggleAddress(false)
      urlInput.value = ''
      updateActions()
    }
    status.textContent = message
  }

  function handleFailure(error: unknown) {
    switch (failure(error)) {
      case 'identity': invalidateView(); return true
      case 'missing': invalidateView('文档不存在或已删除，请重新打开文档。'); return true
      case 'denied': status.textContent = '宿主拒绝访问，请检查授权。'; break
      case 'offline':
        status.textContent = 'SES 当前离线，请手动启动后重试。'
        if (state.mode === 'connecting') {
          window.clearTimeout(deadline)
          change({ type: 'preview', attempt: state.attempt })
        }
        void offerStart(error)
        break
      default: return false
    }
    return false
  }

  async function readResource(uri: string, signal?: AbortSignal): Promise<unknown> {
    const { contents } = await app.readServerResource({ uri }, { timeout: 5000, ...(signal && { signal }) })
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
    if (result.isError) throw toolError(result.content, result._meta?.launcher)
    return nonce ? result._meta?.viewTicket : result.structuredContent
  }

  async function checkIdentity(view: ViewResult, attempt = state.attempt) {
    try {
      const data = await session(view) as Partial<ViewResult> & { archivedAt?: unknown }
      if (view !== currentView || attempt !== state.attempt) return
      if (data && !sameDocument(view, data)) return invalidateView()
      if (data && validRevision(data.revision) &&
          (data.archivedAt === null || typeof data.archivedAt === 'string')) return data
      throw new Error('Invalid status')
    } catch (error) {
      if (view !== currentView || attempt !== state.attempt || handleFailure(error)) return
      urlInput.value = ''
      toggleAddress(false)
      updateActions()
      if (failure(error) === 'unknown') status.textContent = '无法核实文档身份，可尝试只读预览。'
    }
  }

  function fallback(attempt: number, message?: string) {
    if (attempt !== state.attempt || editorPort || state.mode === 'disposed') return
    window.clearTimeout(deadline)
    disposeFrame?.()
    disposeFrame = undefined
    change({ type: 'preview', attempt })
    if (message) status.textContent = message
    void loadPreview()
  }

  async function embed(view: ViewResult, url: URL) {
    clearRecovery()
    stopPreview()
    change({ type: 'connect' })
    const { attempt } = state
    status.textContent = '正在核对文档身份…'
    const expires = Date.now() + 5000
    deadline = window.setTimeout(() => fallback(attempt, '核对文档身份超时'), 5000)
    const data = await checkIdentity(view, attempt)
    if (view !== currentView || attempt !== state.attempt) return
    if (!data) return fallback(attempt)
    showRevision(data.revision!)
    urlInput.value = view.editorUrl
    if (data.archivedAt !== null) return fallback(attempt, '文档已归档，仅支持只读预览。')
    // 首次连接的身份检查和内嵌握手共用五秒，避免外层定时器盖掉具体的失败原因。
    window.clearTimeout(deadline)
    disposeFrame = startFrame(document.querySelector('main')!, url, view, {
      initialTimeout: Math.max(0, expires - Date.now()),
      ticket: nonce => session(view, nonce),
      waiting: () => {
        editorPort = undefined
        if (state.mode === 'editor') {
          quotes.invalidate()
          change({ type: 'connect' })
        }
        status.textContent = '正在连接 SES 编辑器…'
      },
      ready: (port, revision) => {
        window.clearTimeout(deadline)
        bindEditor(port, revision)
      },
      failed: reason => {
        if (reason === 'identity') return invalidateView()
        const messages = {
          'no-hello': '编辑器未响应。请确认 SES 已启动且宿主允许访问本机，或从工作台链接编辑。',
          opaque: '编辑器来源无法验证',
          csp: '宿主策略阻止嵌入编辑器，请从对话中的工作台链接编辑。',
          ticket: '获取编辑授权超时',
          ready: '编辑器未完成初始化',
          authorization: '编辑器授权失败',
        }
        fallback(state.attempt, messages[reason])
      },
    })
  }

  function dispose() {
    change({ type: 'dispose' })
    lifetime.abort()
    window.removeEventListener('pagehide', dispose)
    return clearView()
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
    await dispose()
    return {}
  }

  window.addEventListener('pagehide', dispose, { once: true })
  app.onteardown = () => teardown ??= closeAfterSave()

  function serverChannel() {
    const capabilities = app.getHostCapabilities()
    if (capabilities?.serverResources) return 'resource'
    if (capabilities?.serverTools) return 'app-tool'
  }

  const modeFailure = '宿主未切换显示模式。'
  function updateFullscreen() {
    shell.toggleAttribute('data-fullscreen', mode === 'fullscreen')
    // 该版本声明支持全屏，但实机请求仍返回 inline，视口不变。保留退出入口。
    const host = app.getHostVersion()
    const inlineOnly = host?.name === 'WorkBuddy' && host.version === '5.13.2' && mode === 'inline'
    fullscreen.hidden = inlineOnly || !availableModes.includes(mode === 'fullscreen' ? 'inline' : 'fullscreen')
    fullscreen.textContent = mode === 'fullscreen' ? '退出全屏' : '全屏'
  }

  function updateHostContext(context: McpUiHostContext) {
    if (context.theme) {
      root.dataset.theme = context.theme
      sendTheme()
    }
    const variables = context.styles?.variables
    if (variables) {
      for (const key of ['--color-background-primary', '--color-background-secondary', '--color-text-primary',
        '--color-text-secondary', '--color-border-primary', '--font-sans', '--border-radius-md'] as const) {
        const value = variables[key]
        if (value) root.style.setProperty(key, value)
      }
    }
    if (context.displayMode && context.displayMode !== mode) {
      modeRevision++
      mode = context.displayMode
      if (status.textContent?.startsWith(modeFailure)) status.textContent = ''
    }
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
    more.hidden = !urlInput.value
    open.disabled = !urlInput.value || !serverChannel() || !app.getHostCapabilities()?.openLinks
    previewButton.hidden = !currentView || !serverChannel() || !!editorPort
    previewButton.textContent = state.mode === 'preview' ? '刷新预览' : '查看只读预览'
    // 鼠标按下时 iframe 获得焦点会触发预览刷新。此时禁用重试会吞掉随后的 click。
    // 重试会切换 attempt，旧预览请求返回时已失效。
    previewButton.disabled = nextButton.disabled = busy
    retry.hidden = state.mode !== 'preview' || !currentView || !embedTarget(currentView)
  }

  function toggleAddress(show: boolean) {
    address.hidden = !show
    more.setAttribute('aria-expanded', String(show))
  }
  more.onclick = () => toggleAddress(address.hidden)
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !address.hidden) {
      toggleAddress(false)
      more.focus()
    }
  }, { signal: lifetime.signal })
  function dismissAddress(event: Event) {
    if (!address.hidden && event.target instanceof Node && !address.contains(event.target) && !more.contains(event.target)) {
      toggleAddress(false)
    }
  }
  document.addEventListener('pointerdown', dismissAddress, { signal: lifetime.signal })
  document.addEventListener('focusin', dismissAddress, { signal: lifetime.signal })
  window.addEventListener('blur', () => toggleAddress(false), { signal: lifetime.signal })
  document.querySelector('#remove-quote')!.addEventListener('click', () => toggleAddress(false))

  function selectAddress(message: string) {
    toggleAddress(true)
    urlInput.focus()
    urlInput.select()
    status.textContent = message
  }

  app.ontoolresult = ({ isError, structuredContent }) => {
    if (lifetime.signal.aborted || teardown || editorPort) return
    const url = !isError && documentLink(structuredContent)
    if (!url) {
      if (!currentView) invalidateView(isError ? '无法打开文档，请检查权限或重新打开。' : '旧卡片缺少有效的文档身份，请重新打开文档。')
      return
    }
    if (state.mode === 'preview' && currentView && sameDocument(currentView, structuredContent)) return

    clearView()
    currentView = { ...structuredContent as ViewResult }
    change({ type: 'link' })
    heading.title = heading.textContent = currentView.title.trim() || 'SES 文档'
    urlInput.value = url.href
    status.textContent = ''
    revisions.textContent = '最初版本 ' + currentView.revision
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

  async function loadPreview(cursor?: string, checkOnly = false) {
    const view = currentView
    const channel = serverChannel()
    const { attempt } = state
    if (!view || !channel || busy || state.mode !== 'preview' || !state.visible) return
    // 点击离线按钮会先让 iframe 获得焦点。自动刷新不能在 click 前移除按钮。
    if (checkOnly && recovery) return
    clearRecovery()
    const active = () => attempt === state.attempt && state.visible && view === currentView
    const { documentId, uid } = view
    busy = true
    updateActions()
    previewSection.hidden = false

    try {
      if (checkOnly && page) {
        const data = await session(view) as Partial<ViewResult>
        if (!active()) return
        if (!sameDocument(view, data)) return invalidateView()
        if (!validRevision(data.revision)) throw new Error('Invalid status')
        if (page.revision === data.revision) return
        quotes.invalidate()
      }
      previewStatus.textContent = '正在读取只读预览…'
      let data: unknown
      if (channel === 'app-tool') {
        const result = await app.callServerTool({
          name: VIEW_PREVIEW_TOOL, arguments: { documentId, uid, ...(cursor && { cursor }) },
        }, { timeout: 5000 })
        if (result.isError) throw toolError(result.content, result._meta?.launcher)
        data = result.structuredContent
      } else {
        const base = `ses://document-preview/${documentId}/${encodeURIComponent(uid)}`
        data = await readResource(cursor ? `${base}?cursor=${encodeURIComponent(cursor)}` : base)
      }
      if (!active()) return
      const result = data as Preview
      if (!result || !validRevision(result.revision) || !Array.isArray(result.blocks) ||
          (result.next !== undefined && typeof result.next !== 'string')) throw new Error('Invalid preview result')
      if (!sameDocument(view, result)) return invalidateView()
      renderPreview(previewBlocks, result)
      if (cursor) previewBlocks.scrollTop = 0
      if (page && page.revision !== result.revision) quotes.invalidate()
      page = result
      showRevision(page.revision)
      nextButton.hidden = !page.next
      quotePreview.hidden = true
      const source = channel === 'app-tool' ? '通过 App 专用工具读取' : '通过 MCP 资源读取'
      previewStatus.title = source
      previewStatus.textContent = page.blocks.length ? '只读预览' : '只读预览 · 暂无正文'
    } catch (error) {
      if (active() && !handleFailure(error)) previewStatus.textContent = failure(error) === 'offline'
        ? '预览离线' : '无法刷新只读预览，可重试或打开工作台。'
    } finally {
      if (attempt === state.attempt) {
        busy = false
        updateActions()
      }
    }
  }

  retry.onclick = () => {
    const url = currentView && embedTarget(currentView)
    if (currentView && url && state.mode === 'preview') void embed(currentView, url)
  }
  previewButton.onclick = () => {
    if (state.mode === 'preview') void loadPreview()
    else fallback(state.attempt, '已切换为预览')
  }
  nextButton.onclick = () => { if (page?.next) void loadPreview(page.next) }

  function selection() {
    const selected = document.getSelection()
    if (state.mode !== 'preview' || !page || !currentView || !selected?.rangeCount) return
    return previewQuote(previewBlocks, page, currentView.title, selected.getRangeAt(0))
  }
  const listeners = { signal: lifetime.signal }
  // 预览中保留系统右键菜单，只有点击按钮才把选区交给宿主。
  document.addEventListener('selectionchange', () => { quotePreview.hidden = !selection() }, listeners)
  quotePreview.onmousedown = event => event.preventDefault()
  quotePreview.onclick = () => quotes.present(selection())
  document.addEventListener('visibilitychange', () => {
    change({ type: 'visibility', visible: document.visibilityState !== 'hidden' })
    if (state.visible) refresh.resume()
    else refresh.pause()
  }, listeners)
  window.addEventListener('focus', () => refresh.resume(), listeners)

  fullscreen.onclick = async () => {
    if (fullscreen.hidden || fullscreen.disabled) return
    const requested = mode === 'fullscreen' ? 'inline' : 'fullscreen'
    const revision = modeRevision
    const previousStatus = status.textContent
    fullscreen.disabled = true
    try {
      const result = await app.requestDisplayMode({ mode: requested }, { timeout: 5000 })
      if (revision === modeRevision && result.mode) mode = result.mode
    } catch {
      // 宿主可能先通知模式变化，再拒绝请求或超时。以已收到的模式通知为准。
    } finally {
      fullscreen.disabled = false
      updateFullscreen()
      if (status.textContent === previousStatus) {
        if (mode !== requested) {
          status.textContent = modeFailure + (requested === 'fullscreen' && !open.disabled ? '可点「在 SES 中打开」。' : '')
        } else if (previousStatus?.startsWith(modeFailure)) status.textContent = ''
      }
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
