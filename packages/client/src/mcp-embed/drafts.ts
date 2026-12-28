import type { DocRef } from '@ses/shared'

export type Draft = DocRef & {
  cardId: string
  baseRevision: number
  kind: 'body' | 'settings' | 'landscape'
  payload: unknown
  seq: number
  updatedAt: number
}

const STORE = 'drafts'

function read<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

// Keep comparison and mutation in one transaction across all cards. A successful
// request alone does not guarantee that the transaction committed.
function transact<T>(
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore) => Promise<T>,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('ses-mcp-drafts', 1)
    let tx: IDBTransaction | undefined
    let failed = false
    const timeout = setTimeout(() => fail(new Error('草稿存储超时')), 3000)
    function fail(error: unknown) {
      if (failed) return
      failed = true
      clearTimeout(timeout)
      reject(error)
      try { tx?.abort() } catch { /* already finished */ }
    }
    open.onblocked = () => fail(new Error('草稿存储被阻塞'))
    open.onerror = () => fail(open.error)
    open.onupgradeneeded = () => {
      if (failed) return open.transaction?.abort()
      open.result.createObjectStore(STORE).createIndex('document', ['uid', 'documentId'])
    }
    open.onsuccess = () => {
      const db = open.result
      try {
        if (failed) return
        tx = db.transaction(STORE, mode)
        const result = run(tx.objectStore(STORE))
        result.catch(fail)
        tx.onabort = () => fail(tx?.error ?? new Error('草稿存储事务已中止'))
        tx.oncomplete = () => {
          clearTimeout(timeout)
          resolve(result)
        }
      } catch (error) {
        fail(error)
      } finally {
        db.close()
      }
    }
  })
}

function key({ uid, documentId, cardId, kind }: Draft) {
  return [uid, documentId, cardId, kind]
}

export async function checkpoint(draft: Draft): Promise<void> {
  const { uid, documentId, cardId, baseRevision, kind, payload, seq, updatedAt } = draft
  // 编辑器 JSON 内的表格 colwidth 等属性可能仍是 Vue 代理，structuredClone 无法复制。
  // 正文按服务端的 JSON 格式同步取快照，避免等待 IndexedDB 时混入下一次编辑。
  const snapshot: Draft = {
    uid, documentId, cardId, baseRevision, kind, seq, updatedAt,
    payload: kind === 'body' ? JSON.parse(JSON.stringify(payload)) : structuredClone(payload),
  }
  const id = key(snapshot)
  return transact('readwrite', async store => {
    const current: Draft | undefined = await read(store.get(id))
    if (!current || current.seq < seq) store.put(snapshot, id)
  })
}

export function restore({ uid, documentId }: DocRef): Promise<Draft[]> {
  return transact('readonly', store => read(store.index('document').getAll([uid, documentId])))
}

export function removeDraft(draft: Draft): Promise<boolean> {
  const id = key(draft)
  const seq = draft.seq
  return transact('readwrite', async store => {
    const current: Draft | undefined = await read(store.get(id))
    if (!current || current.seq !== seq) return false
    store.delete(id)
    return true
  })
}

export async function probeDraftStorage(): Promise<void> {
  // String keys never collide with compound draft keys or enter the document index.
  const id = crypto.randomUUID()
  await transact('readwrite', async store => { store.put(id, id) })
  await transact('readwrite', async store => {
    if (await read(store.get(id)) !== id) throw new Error('草稿存储读取失败')
    store.delete(id)
  })
}
