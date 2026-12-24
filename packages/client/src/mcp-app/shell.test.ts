// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest'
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
  openLink: vi.fn(),
  requestDisplayMode: vi.fn(),
  callServerTool: vi.fn(),
  readServerResource: vi.fn(),
}))

vi.mock('@modelcontextprotocol/ext-apps', () => ({
  App: class {
    ontoolresult?: (result: McpUiToolResultNotification['params']) => void
    onhostcontextchanged?: (context: McpUiHostContext) => void

    async connect() {
      expect(this.ontoolresult).toBeTypeOf('function')
      expect(this.onhostcontextchanged).toBeTypeOf('function')
      host.sendResult = this.ontoolresult!
      host.changeContext = this.onhostcontextchanged!
      if (host.firstResult) host.sendResult(host.firstResult)
    }

    getHostContext = () => host.context
    getHostCapabilities = () => host.capabilities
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
    expect(section.textContent).toContain('通过 App 专用工具读取')
    expect(host.callServerTool).toHaveBeenCalledExactlyOnceWith({
      name: 'read_document_preview', arguments: { documentId: view.documentId, uid: view.uid },
    }, { timeout: 5000 })
    expect(host.readServerResource).not.toHaveBeenCalled()
  })

  it('registers handlers before initialization and renders the first result as text', async () => {
    const title = '<b>标准草案</b>'
    host.firstResult = { content: [], structuredContent: { ...view, title } }
    host.capabilities = { openLinks: {} }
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
    host.capabilities = { openLinks: {} }
    host.openLink.mockResolvedValue({})
    await mountShell()

    const open = button('open')
    open.click()
    expect(status().textContent).toContain('正在请求')
    expect(open.disabled).toBe(true)
    expect(host.openLink).toHaveBeenCalledExactlyOnceWith({ url: editorUrl }, { timeout: 5000 })

    await vi.waitFor(() => expect(status().textContent).toContain('若未打开，请使用对话中的工作台链接'))
    expect(input().value).toBe(editorUrl)
    expect(open.disabled).toBe(false)
  })

  it.each(['denial', 'error'])('selects the address on external link %s', async (failure) => {
    host.firstResult = { content: [], structuredContent: view }
    host.capabilities = { openLinks: {} }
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
    expect(host.requestDisplayMode).toHaveBeenNthCalledWith(1, { mode: 'fullscreen' })
    control.click()
    await vi.waitFor(() => expect(status().textContent).toContain('未切换'))
    expect(host.requestDisplayMode).toHaveBeenNthCalledWith(2, { mode: 'inline' })
    expect(control.textContent).toBe('退出全屏')

    host.changeContext({ availableDisplayModes: ['inline'], displayMode: 'inline' })
    expect(control.hidden).toBe(true)
  })
})
