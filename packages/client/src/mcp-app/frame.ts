import type { DocRef, ViewResult, ViewTicket } from '@ses/shared'

export function embedTarget(view: ViewResult): URL | undefined {
  const { origin } = new URL(view.editorUrl)
  if (origin !== 'http://localhost:5173' && origin !== 'http://127.0.0.1:5173') return
  const url = new URL(`/editor/${view.documentId}`, origin)
  if (url.href !== view.editorUrl) return
  url.searchParams.set('embed', 'mcp-app')
  if (view.nodeId !== undefined) {
    if (typeof view.nodeId !== 'string' || !view.nodeId.trim()) return
    url.searchParams.set('node', view.nodeId)
  }
  // 与服务端生成的完整地址比对，拒绝别名、路径规范化和多余参数。
  if (url.href === view.embedUrl) return url
}

export function sameDocument(ref: DocRef, value: unknown): boolean {
  const data = value as Partial<DocRef> | null
  return data?.documentId === ref.documentId && data.uid === ref.uid
}

export function validRevision(revision: unknown): revision is number {
  return typeof revision === 'number' && Number.isSafeInteger(revision) && revision >= 0
}

type FrameTimeout = 'no-hello' | 'opaque' | 'ticket' | 'ready'

interface FrameEvents {
  initialTimeout: number
  ticket: (nonce: string) => Promise<unknown>
  waiting: () => void
  ready: (port: MessagePort, revision: number) => void
  failed: (reason: FrameTimeout | 'csp' | 'identity' | 'authorization') => void
}

export function startFrame(container: HTMLElement, url: URL, view: ViewResult, events: FrameEvents) {
  const frame = document.createElement('iframe')
  frame.title = 'SES 文档编辑器'
  frame.referrerPolicy = 'origin'
  let generation = 0
  let pending = false
  let port: MessagePort | undefined
  let timeout: number
  let disposed = false
  let awaiting: FrameTimeout = 'no-hello'

  function blocked(event: SecurityPolicyViolationEvent) {
    if (event.disposition !== 'enforce' || event.effectiveDirective !== 'frame-src' ||
        !URL.canParse(event.blockedURI) || new URL(event.blockedURI).origin !== url.origin) return
    // 明确阻止时无需等待握手超时。迟到的事件不能卸载已连接或正在授权的编辑器。
    if (awaiting === 'no-hello') fail('csp')
  }

  function reset() {
    generation++
    pending = false
    window.clearTimeout(timeout)
    if (port) {
      port.onmessage = null
      port.close()
      port = undefined
    }
  }

  function dispose() {
    if (disposed) return
    disposed = true
    reset()
    window.removeEventListener('message', hello)
    document.removeEventListener('securitypolicyviolation', blocked)
    frame.onload = null
    frame.remove()
  }

  function fail(reason: Parameters<FrameEvents['failed']>[0]) {
    if (disposed) return
    dispose()
    events.failed(reason)
  }

  function waitForHello(duration = 5000) {
    reset()
    awaiting = 'no-hello'
    frame.hidden = true
    events.waiting()
    timeout = window.setTimeout(() => fail(awaiting), duration)
  }

  async function hello(event: MessageEvent) {
    const child = frame.contentWindow
    if (disposed || pending || !child || event.source !== child ||
        event.data?.type !== 'ses:hello') return
    if (event.origin !== url.origin) {
      if (event.origin === 'null') awaiting = 'opaque'
      return
    }
    const nonce = event.data.nonce
    if (typeof nonce !== 'string' || !/^[A-Za-z0-9_-]{16,128}$/.test(nonce)) return
    pending = true
    awaiting = 'ticket'
    const attempt = generation
    try {
      const data = await events.ticket(nonce) as Partial<ViewTicket> | undefined
      if (attempt !== generation) return
      if (!data) return fail('authorization')
      if (!sameDocument(view, data)) return fail('identity')
      const { viewToken, expiresAt } = data
      if (data.nonce !== nonce || typeof viewToken !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(viewToken) ||
          typeof expiresAt !== 'number' || !Number.isSafeInteger(expiresAt) || expiresAt <= Date.now()) {
        return fail('authorization')
      }
      const ticket: ViewTicket = { documentId: view.documentId, uid: view.uid, nonce, viewToken, expiresAt }
      const { port1, port2 } = new MessageChannel()
      port = port1
      port1.onmessage = ({ data }) => {
        if (attempt !== generation) return
        if (data?.type === 'ses:error') return fail('authorization')
        if (data?.type !== 'ses:ready') return
        if (!sameDocument(view, data)) return fail('identity')
        if (!validRevision(data.revision)) return fail('authorization')
        window.clearTimeout(timeout)
        port1.onmessage = null
        frame.hidden = false
        events.ready(port1, data.revision)
      }
      awaiting = 'ready'
      child.postMessage({ type: 'ses:init', nonce }, url.origin, [port2])
      port1.postMessage({ type: 'ses:ticket', ticket })
    } catch {
      if (attempt === generation) fail('authorization')
    }
  }

  // 子页在 load 后发送 hello。首次载入沿用初始期限，重载必须重新取票。
  let loaded = false
  frame.onload = () => {
    if (loaded) waitForHello()
    loaded = true
  }
  window.addEventListener('message', hello)
  document.addEventListener('securitypolicyviolation', blocked)
  waitForHello(events.initialTimeout)
  frame.src = url.href
  container.append(frame)
  return dispose
}
