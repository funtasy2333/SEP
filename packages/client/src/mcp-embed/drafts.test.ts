// @vitest-environment node
import { IDBFactory, IDBObjectStore } from 'fake-indexeddb'
import { reactive } from 'vue'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { checkpoint, probeDraftStorage, removeDraft, restore, type Draft } from './drafts'

const ref = { uid: 'doc-a', documentId: 1 }
const draft: Draft = {
  ...ref, cardId: 'card-a', kind: 'body', seq: 1, updatedAt: 100, baseRevision: 4, payload: 'text',
}

beforeEach(() => {
  vi.stubGlobal('indexedDB', new IDBFactory())
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

it('recovers committed snapshots after abrupt disposal without writing to the server', async () => {
  const put = vi.fn()
  vi.stubGlobal('fetch', put)
  const kinds = ['body', 'settings', 'landscape'] as const
  for (const kind of kinds) {
    const snapshot = { ...draft, kind, payload: { value: String(kind) }, ticket: 'private' }
    const pending = checkpoint(snapshot)
    snapshot.payload.value = 'changed'
    await pending
  }
  vi.resetModules()
  const reopened = await import('./drafts')
  const recovered = await reopened.restore(ref)
  expect(recovered.map(d => d.kind).sort()).toEqual(['body', 'landscape', 'settings'])
  for (const { kind } of recovered) {
    expect(recovered).toContainEqual({ ...draft, kind, payload: { value: kind } })
  }
  expect(put).not.toHaveBeenCalled()
})

it('snapshots reactive table column widths nested inside editor JSON', async () => {
  const colwidth = reactive([120, 180])
  const payload = { type: 'doc', content: [{ type: 'tableCell', attrs: { colwidth } }] }
  const pending = checkpoint({ ...draft, payload })
  colwidth[0] = 240
  await pending
  expect(await restore(ref)).toMatchObject([
    { payload: { content: [{ attrs: { colwidth: [120, 180] } }] } },
  ])
})

it('isolates cards, document ids and database identities on restore and delete', async () => {
  const otherCard = { ...draft, cardId: 'card-b' }
  const otherId = { ...draft, documentId: 2 }
  const otherDb = { ...draft, uid: 'doc-b' }
  await Promise.all([draft, otherCard, otherId, otherDb].map(checkpoint))
  expect(await removeDraft(draft)).toBe(true)
  expect(await removeDraft(draft)).toBe(false)
  expect(await restore(ref)).toEqual([otherCard])
  expect(await restore(otherId)).toEqual([otherId])
  expect(await restore(otherDb)).toEqual([otherDb])
})

it('does not overwrite a newer snapshot or clear it for a different save sequence', async () => {
  const latest = { ...draft, seq: 3, payload: 'latest' }
  await Promise.all([draft, latest, { ...draft, seq: 2 }, { ...draft, seq: 3 }].map(checkpoint))
  expect(await removeDraft(draft)).toBe(false)
  expect(await removeDraft({ ...draft, seq: 4 })).toBe(false)
  expect(await restore(ref)).toEqual([latest])
})

it('probes storage without changing drafts and reports write failures', async () => {
  await checkpoint(draft)
  await probeDraftStorage()
  vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(() => {
    throw new DOMException('full', 'QuotaExceededError')
  })
  await expect(probeDraftStorage()).rejects.toBeDefined()
  await expect(checkpoint({ ...draft, seq: 2 })).rejects.toBeDefined()
  expect(await restore(ref)).toEqual([draft])
})

it('rejects inaccessible, blocked and stalled opens', async () => {
  vi.stubGlobal('indexedDB', undefined)
  await expect(probeDraftStorage()).rejects.toBeDefined()
  const request = { onblocked: null as null | (() => void) }
  vi.stubGlobal('indexedDB', { open: () => request })
  const blocked = probeDraftStorage()
  request.onblocked?.()
  await expect(blocked).rejects.toBeDefined()

  vi.useFakeTimers()
  const stalled = expect(probeDraftStorage()).rejects.toBeDefined()
  await vi.runAllTimersAsync()
  await stalled
})

it('does not report a write that aborted after put as recoverable', async () => {
  await checkpoint(draft)
  const put = IDBObjectStore.prototype.put
  vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementationOnce(function (this: IDBObjectStore, value, id) {
    const request = put.call(this, value, id)
    request.onsuccess = () => this.transaction.abort()
    return request
  })
  await expect(checkpoint({ ...draft, seq: 2 })).rejects.toBeDefined()
  expect(await restore(ref)).toEqual([draft])
})

it('aborts an in-flight transaction on timeout', async () => {
  vi.useFakeTimers()
  const tx = { objectStore: () => ({ put: vi.fn() }), abort: vi.fn() }
  const open = { onsuccess: null as null | (() => void), result: { transaction: () => tx, close: vi.fn() } }
  vi.stubGlobal('indexedDB', { open: () => open })
  const stalled = expect(probeDraftStorage()).rejects.toBeDefined()
  open.onsuccess?.()
  await vi.runAllTimersAsync()
  await stalled
  expect(tx.abort).toHaveBeenCalledOnce()
})
