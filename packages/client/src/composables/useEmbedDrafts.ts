import { computed, onBeforeUnmount, reactive, ref, shallowRef, watch } from 'vue'
import { getEmbedSession } from '@/mcp-embed/handshake'
import { checkpoint, probeDraftStorage, removeDraft, restore, type Draft } from '@/mcp-embed/drafts'
import { useDocumentStore } from '@/stores/document'
import { replaceEditorDocument } from '@/utils/editorDocument'
import { cloneDocumentSettingsDraft, type DocumentSettingsDraft } from '@/utils/documentSettings'
import type { StandardEditorCore } from './useStandardEditorCore'
import type { DocumentPersistence } from './useDocumentPersistence'

type Kind = Draft['kind']
type FlushResult = 'saved' | 'draft' | 'failed'
export const draftNames = { body: '正文', settings: '文件设置', landscape: '横页表格' }

export function useEmbedDrafts(core: StandardEditorCore, p: DocumentPersistence) {
  const session = getEmbedSession()!
  const store = useDocumentStore()
  const cardId = crypto.randomUUID()
  const recovered = shallowRef<Draft[]>([])
  const otherNotice = ref('')
  const failedWrites = reactive(new Set<Kind>())
  const notice = computed(() => {
    if (!failedWrites.size) return otherNotice.value
    const names = Array.from(failedWrites, kind => draftNames[kind]).join('、')
    return `${names}的本地草稿写入失败，请保存或复制未保存的修改，暂勿关闭卡片。`
  })
  const local = new Map<Kind, Draft>()
  const pending = new Map<Kind, Promise<boolean>>()
  let seq = 0
  let active = true
  let enabled = false

  async function prepare() {
    try {
      await probeDraftStorage()
      const drafts = await restore(session.ref)
      if (!active) return false
      recovered.value = drafts.sort((a, b) => b.updatedAt - a.updatedAt)
      enabled = true
      return true
    } catch {
      otherNotice.value = '无法使用本地草稿存储，当前仅能只读查看。请在 SES 工作台中编辑。'
      return false
    }
  }

  function record(kind: Kind, payload: unknown | null) {
    const doc = store.currentDocument
    if (!active || !enabled || !p.contentReady.value || !doc || doc.uid !== session.ref.uid) return
    const previous = local.get(kind)
    if (payload === null) {
      if (!previous) return
      local.delete(kind)
      failedWrites.delete(kind)
      const last = pending.get(kind)
      pending.delete(kind)
      // 等待最后一次写事务落盘，旧保存响应不能删除同卡后续编辑。
      void last?.then(() => removeDraft(previous)).catch(() => { otherNotice.value = '已保存，但本地草稿未能清理。' })
      return
    }
    const draft = { ...session.ref, kind, payload, cardId, baseRevision: doc.revision, seq: ++seq, updatedAt: Date.now() }
    local.set(kind, draft)
    pending.set(kind, checkpoint(draft).then(() => {
      if (local.get(kind) === draft) failedWrites.delete(kind)
      return true
    }, () => {
      if (local.get(kind) === draft) failedWrites.add(kind)
      return false
    }))
  }

  watch(p.bodyChangeVersion, () => {
    if (core.editor.value) record('body', core.editor.value.getJSON())
  }, { flush: 'sync' })
  watch(p.dirty, dirty => { if (!dirty) record('body', null) }, { flush: 'sync' })
  // 在途保存期间若改回原值，保存成功后仅基准变化也会让设置重新变为未保存。
  watch([p.settingsDraft, p.settingsDirty], ([draft, dirty]) => {
    record('settings', dirty && draft ? JSON.parse(JSON.stringify(draft)) : null)
  }, { deep: true, flush: 'sync' })
  const unsubscribe = core.onLandscapeDraft(payload => record('landscape', payload))

  // 当前卡片成功保存正文后，独立草稿仍然有效。远端变更不得修改草稿基准。
  watch(p.persistenceOperation, operation => {
    if (operation || p.saveConflict.value) return
    for (const [kind, draft] of local) {
      if (draft.baseRevision !== store.currentDocument?.revision) record(kind, draft.payload)
    }
  }, { flush: 'sync' })

  async function discard(draft: Draft) {
    try {
      const removed = await removeDraft(draft)
      recovered.value = recovered.value.filter(d => d !== draft)
      if (!removed) otherNotice.value = '该草稿已在其他卡片中变化，请重开查看。'
    } catch { otherNotice.value = '本地草稿未能清理，请稍后重试。' }
  }

  async function recover(draft: Draft) {
    const editor = core.editor.value
    if (!editor || !editor.isEditable || p.saveConflict.value || p.persistenceOperation.value ||
        draft.baseRevision !== store.currentDocument?.revision || local.has(draft.kind) ||
        (draft.kind === 'body' && core.hasUnappliedLandscapeEdits())) {
      otherNotice.value = '当前已有修改或版本已变化，请先另存草稿。'
      return
    }
    try {
      if (draft.kind === 'body') {
        if (!replaceEditorDocument(editor, draft.payload as Record<string, unknown>)) throw new Error()
        p.clearAutoSaveTimer()
      } else if (draft.kind === 'settings') {
        p.settingsDraft.value = cloneDocumentSettingsDraft(draft.payload as DocumentSettingsDraft)
      } else if (!await core.restoreLandscapeDraft(draft.payload)) throw new Error()
      // 先把恢复的编辑持久化到新卡片，写入失败时保留来源草稿。
      if (await pending.get(draft.kind)) await discard(draft)
    } catch { otherNotice.value = '无法恢复到当前文档，请另存草稿后核对。' }
  }

  function download(draft: Draft) {
    const url = URL.createObjectURL(new Blob([JSON.stringify(draft, null, 2)], { type: 'application/json' }))
    const a = document.createElement('a')
    a.download = `SES-${draft.documentId}-${draftNames[draft.kind]}-v${draft.baseRevision}.json`
    a.href = url
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  async function flushForTeardown(): Promise<FlushResult> {
    p.clearAutoSaveTimer()
    const writing = !!p.persistenceOperation.value || store.hasPendingUpdates(session.ref.documentId)
    if (writing || (p.dirty.value && !p.saveConflict.value && !p.writeLocked.value && !p.documentUnavailable.value)) {
      let timer: ReturnType<typeof setTimeout> | undefined
      try {
        await Promise.race([
          writing ? p.waitForLocalWrites() : p.handleSave(),
          new Promise(resolve => { timer = setTimeout(resolve, 1200) }),
        ])
      } finally { clearTimeout(timer) }
    }
    p.clearAutoSaveTimer()
    const generation = seq
    const results = await Promise.all(pending.values())
    if (generation !== seq || results.includes(false) ||
        (p.dirty.value && !local.has('body')) || (p.settingsDirty.value && !local.has('settings')) ||
        (core.hasUnappliedLandscapeEdits() && !local.has('landscape'))) return 'failed'
    return local.size ? 'draft' : 'saved'
  }

  let flushing: Promise<FlushResult> | undefined
  async function onMessage({ data }: MessageEvent) {
    if (data?.type !== 'ses:flush' || typeof data.requestId !== 'string') return
    flushing ??= flushForTeardown().catch(() => 'failed' as const)
    const result = await flushing
    flushing = undefined
    if (active) session.port.postMessage({ type: 'ses:flushed', requestId: data.requestId, result })
  }
  session.port.addEventListener('message', onMessage)
  onBeforeUnmount(() => {
    active = false
    unsubscribe()
    session.port.removeEventListener('message', onMessage)
  })
  return { prepare, recovered, notice, recover, discard, download, flushForTeardown }
}
