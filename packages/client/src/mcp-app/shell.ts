import { App, type McpUiDisplayMode, type McpUiHostContext } from '@modelcontextprotocol/ext-apps'
import type { ViewResult } from '@ses/shared'
import './shell.css'

function documentLink(value: unknown): URL | undefined {
  if (!value || typeof value !== 'object') return
  const view = value as Partial<ViewResult>
  if (
    typeof view.documentId !== 'number' || !Number.isSafeInteger(view.documentId) || view.documentId < 1 ||
    typeof view.revision !== 'number' || !Number.isSafeInteger(view.revision) || view.revision < 0 ||
    typeof view.uid !== 'string' || !view.uid.trim() ||
    typeof view.title !== 'string' ||
    typeof view.editorUrl !== 'string' || !/^https?:\/\/[^/]/i.test(view.editorUrl) ||
    /[\\\r\n\t]/.test(view.editorUrl) || !URL.canParse(view.editorUrl)
  ) return

  const url = new URL(view.editorUrl)
  if (!url.username && !url.password) return url
}

export async function mountShell(): Promise<void> {
  document.body.innerHTML = `
    <main class="shell">
      <header>
        <h1>SES 文档</h1>
        <div class="actions">
          <button type="button" id="fullscreen" hidden>全屏</button>
          <button type="button" id="open" disabled>在 SES 中打开</button>
        </div>
      </header>
      <div class="address" hidden>
        <input type="text" aria-label="SES 文档地址" readonly spellcheck="false">
        <button type="button" id="copy">复制地址</button>
      </div>
      <p role="status">正在等待文档信息…</p>
    </main>`

  const root = document.documentElement
  const heading = document.querySelector('h1')!
  const address = document.querySelector<HTMLElement>('.address')!
  const urlInput = document.querySelector('input')!
  const status = document.querySelector<HTMLElement>('[role="status"]')!
  const copy = document.querySelector<HTMLButtonElement>('#copy')!
  const open = document.querySelector<HTMLButtonElement>('#open')!
  const fullscreen = document.querySelector<HTMLButtonElement>('#fullscreen')!

  const app = new App({ name: 'SES 文档视图', version: '1.0.0' })
  let mode: McpUiDisplayMode = 'inline'
  let availableModes: McpUiDisplayMode[] = []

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

  function updateOpenButton() {
    open.disabled = !urlInput.value || !app.getHostCapabilities()?.openLinks
  }

  function selectAddress(message: string) {
    urlInput.focus()
    urlInput.select()
    status.textContent = message
  }

  app.ontoolresult = ({ isError, structuredContent }) => {
    const url = !isError && documentLink(structuredContent)
    if (!url) return

    const { title } = structuredContent as Partial<ViewResult>
    heading.textContent = title?.trim() || 'SES 文档'
    urlInput.value = url.href
    address.hidden = false
    status.textContent = ''
    updateOpenButton()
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
    if (open.disabled) return
    open.disabled = true
    status.textContent = '正在请求宿主打开 SES 工作台…'
    try {
      const response = await app.openLink({ url: urlInput.value }, { timeout: 5000 })
      if (response.isError) {
        selectAddress('宿主未能打开工作台，请复制地址到浏览器。')
      } else {
        status.textContent = '已请求打开工作台。若未打开，请使用对话中的工作台链接。'
      }
    } catch {
      selectAddress('未能确认工作台已打开，请复制地址到浏览器。')
    } finally {
      updateOpenButton()
    }
  }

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
    updateOpenButton()
  } catch {
    status.textContent = urlInput.value ? '请复制地址到浏览器。' : '无法连接宿主，请使用工具结果中的地址。'
  }
}
