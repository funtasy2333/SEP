// @vitest-environment happy-dom
import 'fake-indexeddb/auto'
import { expect, it, vi } from 'vitest'
import axios, { type InternalAxiosRequestConfig } from 'axios'

vi.mock('@/components/editor/SlashMenu.vue', () => ({ default: { render: () => null } }))

it('mounts only after authorization, binds reads and writes, and keeps the editor on its document', async () => {
  const parent = { postMessage: vi.fn() }
  vi.spyOn(window, 'parent', 'get').mockReturnValue(parent as unknown as Window)
  vi.spyOn(document, 'referrer', 'get').mockReturnValue('https://host.example/')
  const consume = vi.fn().mockResolvedValue(Response.json({ documentId: 17, uid: 'stable' }))
  vi.stubGlobal('fetch', consume)
  const port = Object.assign(new EventTarget(), { onmessage: null as any, postMessage: vi.fn(), close: vi.fn() })
  const observers: ResizeObserverCallback[] = []
  vi.stubGlobal('ResizeObserver', class {
    callback: ResizeObserverCallback
    constructor(callback: ResizeObserverCallback) { this.callback = callback }
    observe(target: Element) {
      if (target.classList.contains('ProseMirror')) observers.push(this.callback)
    }
    unobserve() {}
    disconnect() {}
  })
  const scroll = vi.spyOn(HTMLElement.prototype, 'scrollIntoView')
  const doc = {
    id: 17, uid: 'stable', revision: 7, title: '测试', meta: { titleCn: '测试', standardType: 'national' },
    content: { type: 'doc', content: [
      { type: 'coverPage', content: [{ type: 'paragraph' }] },
      { type: 'foreword', attrs: { nodeId: 'intro' }, content: [{ type: 'paragraph' }] },
    ] },
  }
  const requests: InternalAxiosRequestConfig[] = []
  const original = axios.defaults.adapter
  axios.defaults.adapter = async config => {
    if (config.url === '/templates') return { data: [], status: 200, statusText: 'OK', headers: {}, config }
    requests.push(config)
    return { data: config.url?.includes('versions') ? [] : { ...doc }, status: 200, statusText: 'OK', headers: {}, config }
  }
  history.replaceState(null, '', '/editor/17?embed=mcp-app&node=intro')
  document.body.innerHTML = '<div id="app"></div>'
  try {
    const { useDocumentStore } = await import('@/stores/document')
    const { versionApi } = await import('@/api/version')
    const { documentApi } = await import('@/api/document')
    const { default: router } = await import('@/router')
    await import('@/main')
    window.dispatchEvent(new Event('load'))
    expect(document.querySelector('#app')!.childElementCount).toBe(0)
    expect(requests).toHaveLength(0)
    const { nonce } = parent.postMessage.mock.calls[0]![0]
    window.dispatchEvent(new MessageEvent('message', {
      source: parent as unknown as Window, origin: 'https://host.example',
      data: { type: 'ses:init', nonce }, ports: [port as unknown as MessagePort],
    }))
    port.onmessage({ data: { type: 'ses:ticket', ticket: {
      documentId: 17, uid: 'stable', nonce, viewToken: 't'.repeat(43), expiresAt: Date.now() + 60000,
    } } })
    expect(document.querySelector('#app')!.childElementCount).toBe(0)
    await vi.waitFor(() => expect(port.postMessage).toHaveBeenCalledWith({
      type: 'ses:ready', documentId: 17, uid: 'stable', revision: 7,
    }), { timeout: 10000 })
    // 只有显示后才有可用于定位的实际布局。
    observers.at(-1)!([{ contentRect: { height: 600 } } as ResizeObserverEntry], {} as ResizeObserver)
    expect(scroll).toHaveBeenCalledWith({ block: 'center' })
    expect(document.querySelector('[title="返回标准库"]')).toBeNull()
    expect(document.querySelector('[title="版本历史"]')).toBeTruthy()
    expect(document.querySelector('[aria-label="打开质量检查"]')).toBeTruthy()
    expect(document.body.textContent).toContain('文件设置')
    for (const path of ['/', '/templates/17', '/editor/18?embed=mcp-app', '/editor/17']) {
      await router.push(path)
      expect(router.currentRoute.value.path).toBe('/editor/17')
      expect(router.currentRoute.value.query.embed).toBe('mcp-app')
    }
    expect(requests.map(r => r.url)).toEqual(['/documents/17'])
    const store = useDocumentStore()
    await store.updateDocument(17, { title: '已修改' })
    expect(JSON.parse(requests[1]!.data)).toEqual({ title: '已修改', baseRevision: 7 })
    await versionApi.listByDocument(17)
    await versionApi.get(1)
    for (const r of requests) expect(r.headers.get('X-SES-Document-Uid')).toBe('stable')
    await expect(store.updateDocument(18, {})).rejects.toThrow()
    await expect(store.createDocument({})).rejects.toThrow()
    await expect(store.unarchiveDocument(17)).rejects.toThrow()
    expect(requests).toHaveLength(4)
    doc.uid = 'other'
    await expect(store.fetchDocument(17)).rejects.toThrow()
    await expect(store.updateDocument(17, {})).rejects.toThrow()
    expect(store.currentDocument?.uid).toBe('stable')
    window.dispatchEvent(new Event('pagehide'))
    expect(() => documentApi.update(17, { baseRevision: 7 })).toThrow()
  } finally {
    axios.defaults.adapter = original
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  }
}, 20000)
