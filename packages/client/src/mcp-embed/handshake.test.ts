// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { authorizeEmbed, getEmbedSession } from './handshake'

const url = new URL('http://localhost/editor/17?embed=mcp-app&node=a')
const parentWindow = { postMessage: vi.fn() }
const ref = { documentId: 17, uid: 'stable' }
const origin = 'https://host.example'
const consume = vi.fn()
beforeEach(() => {
  vi.spyOn(window, 'parent', 'get').mockReturnValue(parentWindow as unknown as Window)
  vi.spyOn(document, 'referrer', 'get').mockReturnValue(origin + '/app')
  vi.stubGlobal('fetch', consume)
  vi.useFakeTimers()
})
afterEach(() => {
  window.dispatchEvent(new Event('pagehide'))
  vi.restoreAllMocks()
  vi.clearAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

function start() {
  const pending = authorizeEmbed(url)
  window.dispatchEvent(new Event('load'))
  const [hello, target] = parentWindow.postMessage.mock.calls[0]!
  expect(hello).toEqual({ type: 'ses:hello', nonce: expect.any(String) })
  expect(target).toBe('*')
  const port = { close: vi.fn(), postMessage: vi.fn(), onmessage: null as null | ((event: MessageEvent) => void) }
  function init(overrides = {}) {
    window.dispatchEvent(new MessageEvent('message', {
      data: { type: 'ses:init', nonce: hello.nonce }, origin, source: parentWindow as unknown as Window,
      ports: [port as unknown as MessagePort], ...overrides,
    }))
  }
  const ticket = { ...ref, expiresAt: Date.now() + 60000, viewToken: 't'.repeat(43), nonce: hello.nonce }
  function grant(fields = {}) {
    port.onmessage!(new MessageEvent('message', { data: { type: 'ses:ticket', ticket: { ...ticket, ...fields } } }))
  }
  return { pending, init, grant, port, ticket }
}

it.each(['/', '/templates/17?embed=mcp-app', '/editor/17', '/editor/17?embed=mcp-app&embed=x',
  '/editor/0?embed=mcp-app', '/editor/17?embed=mcp-app&viewToken=bad'])('rejects %s before hello', async path => {
  await expect(authorizeEmbed(new URL(path, url))).rejects.toThrow()
  expect(parentWindow.postMessage).not.toHaveBeenCalled()
})

it('ignores foreign windows, opaque or mismatched origins, wrong nonces and missing ports', async () => {
  const { init, port, pending } = start()
  init({ source: window })
  init({ origin: 'null' })
  init({ origin: 'https://other.example' })
  init({ data: { type: 'ses:init', nonce: 'other' } })
  init({ ports: [] })
  expect(port.onmessage).toBeNull()
  expect(port.postMessage).not.toHaveBeenCalled()
  expect(consume).not.toHaveBeenCalled()
  vi.advanceTimersByTime(5000)
  await expect(pending).rejects.toThrow()
  init()
  expect(port.onmessage).toBeNull()
})

it('only grants the consumed identity and closes its port on navigation', async () => {
  const { init, grant, pending, port, ticket } = start()
  consume.mockResolvedValueOnce(Response.json(ref))
  init()
  grant()
  expect(getEmbedSession()).toBeNull()
  await expect(pending).resolves.toEqual(ref)
  expect(consume).toHaveBeenCalledWith('/api/mcp-view/consume', expect.objectContaining({
    method: 'POST', body: JSON.stringify(ticket), headers: { 'Content-Type': 'application/json' },
  }))
  expect(getEmbedSession()?.port).toBe(port)
  window.dispatchEvent(new Event('pagehide'))
  expect(port.close).toHaveBeenCalled()
  expect(getEmbedSession()).toBeNull()
})

it.each([{ nonce: 'wrong' }, { documentId: 18 }, { expiresAt: 1 }])('rejects unbound ticket %o', async fields => {
  const { init, grant, pending, port } = start()
  init()
  grant(fields)
  await expect(pending).rejects.toThrow()
  expect(consume).not.toHaveBeenCalled()
  expect(port.close).toHaveBeenCalled()
})

it('rejects mismatched consume response', async () => {
  const { init, grant, pending } = start()
  consume.mockResolvedValueOnce(Response.json({ ...ref, uid: 'other' }))
  init()
  grant()
  await expect(pending).rejects.toThrow()
  expect(getEmbedSession()).toBeNull()
})

it('ignores consume finishing after timeout', async () => {
  const { init, grant, pending, port } = start()
  consume.mockResolvedValueOnce(Response.json(ref))
  init()
  grant()
  vi.advanceTimersByTime(5000)
  await expect(pending).rejects.toThrow()
  expect(port.close).toHaveBeenCalled()
  expect(getEmbedSession()).toBeNull()
})

it('requires independent evidence of the parent origin', async () => {
  vi.spyOn(document, 'referrer', 'get').mockReturnValue('')
  const { pending, init, port } = start()
  init()
  expect(port.onmessage).toBeNull()
  window.dispatchEvent(new Event('pagehide'))
  await expect(pending).rejects.toThrow()
})

it('cannot convert a failed or replayed consume into an authorization', async () => {
  const { pending, init, grant, port } = start()
  consume.mockResolvedValueOnce(Response.json(ref, { status: 403 }))
  init()
  grant()
  await expect(pending).rejects.toThrow()
  expect(port.onmessage).toBeNull()
  expect(getEmbedSession()).toBeNull()
})
