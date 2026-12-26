import type { DocRef, ViewTicket } from '@ses/shared'

interface EmbedSession {
  readonly ref: Readonly<DocRef>
  readonly port: MessagePort
}

let session: EmbedSession | null = null
let cancel: (() => void) | undefined

export function isEmbedded(): boolean {
  return typeof window !== 'undefined' && window.parent !== window
}

export function getEmbedSession(): EmbedSession | null {
  return session
}

export function closeEmbed(): void {
  cancel?.()
}

function verifyOrigin(origin: string): boolean {
  try {
    const parsed = new URL(origin)
    if (!['https:', 'http:'].includes(parsed.protocol) || parsed.origin !== origin) return false
    const ancestor = window.location.ancestorOrigins?.[0]
    if (!ancestor && !document.referrer) return false
    if (ancestor && ancestor !== origin) return false
    return !document.referrer || new URL(document.referrer).origin === origin
  } catch {
    return false
  }
}

export async function authorizeEmbed(url: URL): Promise<DocRef> {
  closeEmbed()
  const documentId = Number(/^\/editor\/([1-9]\d*)$/.exec(url.pathname)?.[1])
  const query = url.searchParams
  if (!isEmbedded() || !Number.isSafeInteger(documentId) || url.hash
    || query.get('embed') !== 'mcp-app' || query.getAll('embed').length !== 1
    || query.getAll('node').length > 1 || [...query.keys()].some(key => key !== 'embed' && key !== 'node')) {
    throw new Error('内嵌地址无效')
  }
  const nonce = crypto.randomUUID()
  const parent = window.parent
  return new Promise<DocRef>((resolve, reject) => {
    const controller = new AbortController()
    let port: MessagePort | undefined
    const timeout = window.setTimeout(fail, 5000)

    function close() {
      window.clearTimeout(timeout)
      window.removeEventListener('message', init)
      window.removeEventListener('load', hello)
      window.removeEventListener('pagehide', close)
      controller.abort()
      port?.close()
      session = null
      cancel = undefined
      reject(new Error('内嵌授权已失效'))
    }

    function fail() {
      port?.postMessage({ type: 'ses:error' })
      close()
    }

    async function consume(event: MessageEvent) {
      if (!port) return
      port.onmessage = null
      const ticket: ViewTicket = event.data?.ticket
      if (event.data?.type !== 'ses:ticket' || ticket?.documentId !== documentId || ticket.nonce !== nonce
        || typeof ticket.uid !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(ticket.uid)
        || typeof ticket.viewToken !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(ticket.viewToken)
        || !Number.isSafeInteger(ticket.expiresAt) || ticket.expiresAt <= Date.now()) return fail()
      try {
        const response = await fetch('/api/mcp-view/consume', {
          method: 'POST', body: JSON.stringify(ticket), headers: { 'Content-Type': 'application/json' },
          signal: controller.signal, cache: 'no-store', mode: 'same-origin', redirect: 'error',
        })
        const data = response.ok && await response.json()
        if (controller.signal.aborted) return
        if (data?.documentId !== documentId || data.uid !== ticket.uid) return fail()
        window.clearTimeout(timeout)
        const ref = Object.freeze({ documentId, uid: ticket.uid })
        session = { ref, port }
        resolve(ref)
      } catch {
        if (!controller.signal.aborted) fail()
      }
    }

    function init(event: MessageEvent) {
      if (event.source !== parent || event.data?.type !== 'ses:init' || event.data.nonce !== nonce
        || event.ports?.length !== 1 || !verifyOrigin(event.origin)) return
      window.removeEventListener('message', init)
      port = event.ports[0]!
      port.onmessage = consume
    }

    function hello() {
      window.addEventListener('message', init)
      // 初次广播只有随机挑战值。正文和后续消息仅走消费票据后绑定的端口。
      parent.postMessage({ type: 'ses:hello', nonce }, '*')
    }

    cancel = close
    window.addEventListener('pagehide', close)
    if (document.readyState === 'complete') hello()
    else window.addEventListener('load', hello, { once: true })
  })
}

/** 端口关闭后仍处于 iframe，不能退回无 UID 的普通请求。 */
export function embedHeaders(id?: number) {
  if (!isEmbedded()) return undefined
  if (!session || (id !== undefined && session.ref.documentId !== id)) throw new Error('文档未授权')
  return { 'X-SES-Document-Uid': session.ref.uid }
}

export function assertDocumentIdentity(doc: { id?: number; uid?: string | null }) {
  if (isEmbedded() && (!session || session.ref.documentId !== doc.id || session.ref.uid !== doc.uid)) {
    throw new Error('文档身份已变化，请重新打开')
  }
}

export function requireWorkbench() {
  if (isEmbedded()) throw new Error('请在工作台中执行此操作')
}
