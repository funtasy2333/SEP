import { createChangeHighlighter } from '@/mcp-embed/highlight'
import { isEmbedded } from '@/mcp-embed/handshake'
import { computed, onBeforeUnmount, onMounted, ref, watch, type ComputedRef, type Ref, type ShallowRef } from 'vue'
import { onBeforeRouteLeave, useRouter } from 'vue-router'
import type { Editor } from '@tiptap/core'
import type { Node as PMNode } from '@tiptap/pm/model'
import { ElMessage, ElMessageBox } from 'element-plus'
import { isRealDate, metadataLines, type DocumentMeta } from '@ses/shared'
import { documentApi, type DocumentData } from '@/api/document'
import { useDocumentStore } from '@/stores/document'
import { useVersionStore } from '@/stores/version'
import { createDefaultDocumentContent } from '@/utils/newDocument'
import {
  COVER_SETTINGS_KEYS,
  cloneDocumentSettingsDraft,
  documentMetaFromSettingsDraft,
  documentSettingsDraftFromDocument,
  sameDocumentSettingsDraft,
  synchronizeCoverMetadata,
  type DocumentSettingsDraft,
} from '@/utils/documentSettings'
import { countLegacyUntitledClauses } from '@/utils/untitledClause'
import { createDocumentDuplicate } from '@/utils/duplicateDocument'
import { isRevisionConflict } from '@/utils/documentConflict'
import { startDocumentChangeSync, type DocumentChangeSync, type ExternalChange } from '@/utils/documentChangeSync'
import {
  externalCauseOf,
  externalConflictCauseSentence,
  externalUpdateNotice,
  type ExternalCause,
} from '@/utils/externalChange'
import { installRemoteDocument, replaceEditorDocument } from '@/utils/editorDocument'
import { hasNodeIdIssues } from '@/extensions/plugins/ensureNodeId'

export type PersistenceOperation = 'body-save' | 'settings-save' | 'xml-import' | null
export type SaveConflictSource = 'body-save' | 'settings-save' | 'xml-import' | 'version-save' | 'external'

export interface SaveConflictState {
  source: SaveConflictSource
  cause?: ExternalCause
}

export interface UseDocumentPersistenceOptions {
  documentId: ComputedRef<number> | Ref<number>
  editor: ShallowRef<Editor | undefined>
  setSuppressUpdate: (suppressed: boolean) => void
  hasUnappliedLandscapeEdits: () => boolean
  isImportingXml: () => boolean
  prepareEmbed?: () => Promise<boolean>
  isExportBusy: () => boolean
  isVersionPanelOpen: () => boolean
  store?: ReturnType<typeof useDocumentStore>
  router?: Pick<ReturnType<typeof useRouter>, 'push'>
}

export interface DocumentPersistence {
  loading: Ref<boolean>
  documentLoaded: Ref<boolean>
  saving: Ref<boolean>
  lastSaved: Ref<string>
  persistenceOperation: Ref<PersistenceOperation>
  saveConflict: Ref<SaveConflictState | null>
  conflictDialogVisible: Ref<boolean>
  resolvingConflict: Ref<'reload' | 'copy' | null>
  conflictDetail: ComputedRef<string>
  settingsDraft: Ref<DocumentSettingsDraft | null>
  settingsSaveError: Ref<boolean>
  settingsDirty: ComputedRef<boolean>
  archiveTime: Ref<string | null>
  parkedArchiveDraft: Ref<boolean>
  committedArchive: Ref<DocumentData | null>
  archiving: Ref<boolean>
  pendingArchiveRead: Ref<boolean>
  writeLocked: ComputedRef<boolean>
  isArchived: ComputedRef<boolean>
  documentUnavailable: ComputedRef<boolean>
  unavailableMessage: Ref<string>
  bodyChangeVersion: Ref<number>
  dirty: Ref<boolean>
  contentReady: Ref<boolean>
  scheduleAutoSave: () => void
  clearAutoSaveTimer: () => void
  enterSaveConflict: (source: SaveConflictSource, cause?: ExternalCause) => void
  hydrateSettingsDraft: (document?: DocumentData | null) => void
  resetSettingsDraft: () => void
  getSynchronizedEditorDoc: () => PMNode | null
  handleSettingsSave: () => Promise<void>
  handleSave: () => Promise<boolean>
  handleConflictReload: () => Promise<void>
  handleConflictSaveAsCopy: () => Promise<void>
  waitForLocalWrites: () => Promise<void>
  handleVersionConflict: (error?: unknown) => void
  resyncArchivedConflict: (error: unknown) => Promise<void>
  handleUnarchive: () => Promise<void>
}

export function useDocumentPersistence(options: UseDocumentPersistenceOptions): DocumentPersistence {
  const {
    documentId,
    editor,
    setSuppressUpdate,
    hasUnappliedLandscapeEdits,
    isImportingXml,
    isExportBusy,
    isVersionPanelOpen,
  } = options
  const store = options.store ?? useDocumentStore()
  const router = options.router ?? useRouter()

  const loading = ref(true)
  const documentLoaded = ref(false)
  const saving = ref(false)
  const lastSaved = ref('')
  const persistenceOperation = ref<PersistenceOperation>(null)
  /**
   * 保存冲突：任一保存路径收到 409（文档在别处被修改）后非空。
   * 与 persistenceOperation 相互独立——后者只描述正在进行的请求，冲突在请求失败后仍然存在，
   * 直到用户选择「重新加载」或「另存为副本」。冲突期间不再安排自动保存，手动保存也不会发出请求。
   */
  const saveConflict = ref<SaveConflictState | null>(null)
  const conflictDialogVisible = ref(false)
  const resolvingConflict = ref<'reload' | 'copy' | null>(null)
  const conflictDetail = computed(() => {
    const conflict = saveConflict.value
    const bySource = {
      'body-save': '',
      'settings-save': '文件设置的修改也尚未保存，草稿仍保留在「文件设置」中。',
      'xml-import': '本次 XML 导入未生效，编辑器内容保持不变。',
      'version-save': '版本快照已保存，但当前编辑内容没有写入文档。',
      // 变更推送先于任何保存发现外部修改：此时是否有设置草稿取决于当下状态。
      external: settingsDirty.value ? '文件设置的修改也尚未保存，草稿仍保留在「文件设置」中。' : '',
    }[conflict?.source ?? 'body-save']
    return [externalConflictCauseSentence(conflict?.cause), bySource].filter(Boolean).join('')
  })
  const settingsDraft = ref<DocumentSettingsDraft | null>(null)
  const settingsBaseline = ref<DocumentSettingsDraft | null>(null)
  const settingsSaveError = ref(false)
  const settingsDirty = computed(() => Boolean(settingsDraft.value && settingsBaseline.value)
    && !sameDocumentSettingsDraft(settingsDraft.value!, settingsBaseline.value!))

  const archiveTime = ref<string | null>(null)
  const parkedArchiveDraft = ref(false)
  const committedArchive = ref<DocumentData | null>(null)
  const archiving = ref(false)
  const pendingArchiveRead = ref(false)
  const storageLocked = ref(!!options.prepareEmbed)
  const writeLocked = computed(() => storageLocked.value || Boolean(archiveTime.value) || parkedArchiveDraft.value || archiving.value || pendingArchiveRead.value)
  const isArchived = computed(() => Boolean(archiveTime.value))
  const documentUnavailable = computed(() => store.isDocumentUnavailable(documentId.value))
  const unavailableMessage = ref('文档已移入回收站或当前页面已失效。')

  let autoSaveTimer: ReturnType<typeof setTimeout> | null = null
  const dirty = ref(false)
  const contentReady = ref(false)
  const bodyChangeVersion = ref(0)
  let bodySavePromise: Promise<boolean> | null = null

  watch(settingsDraft, () => {
    if (settingsDirty.value) settingsSaveError.value = false
  }, { deep: true })

  function scheduleAutoSave() {
    if (!contentReady.value || writeLocked.value) return
    bodyChangeVersion.value += 1
    dirty.value = true
    queueAutoSave()
  }

  function queueAutoSave(delay = 3000) {
    // 冲突未解决前不安排自动保存：再保存只会得到同样的 409。
    if (saveConflict.value || documentUnavailable.value || writeLocked.value) return
    if (autoSaveTimer) clearTimeout(autoSaveTimer)
    autoSaveTimer = setTimeout(() => { void handleSave() }, delay)
  }

  /**
   * 进入冲突状态并弹出处理提示；已在冲突中时只重新弹出提示。
   * cause 为已知的外部修改原因（变更推送先于保存发现了修改），用于让提示说明是 AI 还是别处修改的。
   */
  function enterSaveConflict(source: SaveConflictSource, cause?: ExternalCause) {
    clearAutoSaveTimer()
    if (!saveConflict.value) saveConflict.value = { source, ...(cause ? { cause } : {}) }
    conflictDialogVisible.value = true
  }

  function hydrateSettingsDraft(document: DocumentData | null = store.currentDocument) {
    if (!document) {
      settingsDraft.value = null
      settingsBaseline.value = null
      return
    }
    const draft = documentSettingsDraftFromDocument(document as {
      title: string
      meta: DocumentMeta
      stage: string
      content: Record<string, unknown>
    })
    settingsBaseline.value = cloneDocumentSettingsDraft(draft)
    settingsDraft.value = draft
    settingsSaveError.value = false
  }

  function resetSettingsDraft() {
    if (persistenceOperation.value !== null) return
    hydrateSettingsDraft()
    ElMessage.success('已恢复为最近一次保存的设置')
  }

  /** Update the cover and edited metadata while retaining the body, selection and undo history. */
  function synchronizeEditorCover(meta: DocumentMeta, edited: { standardNo?: boolean; issuer?: boolean } = {}): Record<string, unknown> {
    const currentEditor = editor.value
    if (!currentEditor) return {}
    const synchronizedJson = synchronizeCoverMetadata(currentEditor.getJSON(), meta, edited)
    const synchronizedDoc = currentEditor.schema.nodeFromJSON(synchronizedJson)
    const state = currentEditor.state
    const transaction = state.tr
    let coverPosition = -1
    let metadataPosition = -1
    state.doc.forEach((node, position) => {
      if (coverPosition < 0 && node.type.name === 'coverPage') {
        coverPosition = position
      }
      if (metadataPosition < 0 && node.type.name === 'metadataBlock') metadataPosition = position
    })

    const nextCoverIndex = synchronizedDoc.content.content.findIndex((node) => node.type.name === 'coverPage')
    if (nextCoverIndex < 0) throw new Error('无法建立封面元数据节点')
    const nextCover = synchronizedDoc.child(nextCoverIndex)
    if (coverPosition >= 0) {
      transaction.setNodeMarkup(coverPosition, nextCover.type, nextCover.attrs, nextCover.marks)
    } else {
      transaction.insert(0, nextCover)
    }

    if ((edited.standardNo || edited.issuer) && metadataPosition >= 0) {
      const nextMetadata = synchronizedDoc.content.content.find((node) => node.type.name === 'metadataBlock')
      const currentMetadata = state.doc.nodeAt(metadataPosition)
      if (nextMetadata && currentMetadata && !nextMetadata.eq(currentMetadata)) {
        const from = transaction.mapping.map(metadataPosition)
        transaction.replaceWith(from, from + currentMetadata.nodeSize, nextMetadata)
      }
    }

    const rootKeys: readonly string[] = [
      ...COVER_SETTINGS_KEYS,
      ...(edited.standardNo ? ['identifiers'] : []),
      ...(edited.issuer ? ['publishers'] : []),
    ]
    for (const key of rootKeys) {
      if (Object.prototype.hasOwnProperty.call(state.doc.attrs, key)
        && JSON.stringify(state.doc.attrs[key]) !== JSON.stringify(synchronizedDoc.attrs[key])) {
        transaction.setDocAttribute(key, synchronizedDoc.attrs[key])
      }
    }

    if (transaction.docChanged) {
      transaction.setMeta('addToHistory', false)
      setSuppressUpdate(true)
      try {
        currentEditor.view.dispatch(transaction)
      } finally {
        setSuppressUpdate(false)
      }
    }
    return synchronizeCoverMetadata(currentEditor.getJSON(), meta)
  }

  function getSynchronizedEditorDoc(): PMNode | null {
    const currentEditor = editor.value
    const currentDocument = parkedArchiveDraft.value ? committedArchive.value : store.currentDocument
    if (!currentEditor || !currentDocument) return currentEditor?.state.doc ?? null
    const sourceContent = parkedArchiveDraft.value ? (currentDocument.content ?? createDefaultDocumentContent(currentDocument.meta)) : currentEditor.getJSON()
    const synchronizedJson = synchronizeCoverMetadata(sourceContent, currentDocument.meta)
    return currentEditor.schema.nodeFromJSON(synchronizedJson)
  }

  function clearAutoSaveTimer() {
    if (autoSaveTimer) {
      clearTimeout(autoSaveTimer)
      autoSaveTimer = null
    }
  }

  async function handleSettingsSave() {
    if (documentUnavailable.value || writeLocked.value) return
    const currentDocument = store.currentDocument
    const draft = settingsDraft.value
    const currentEditor = editor.value
    if (!currentDocument?.id || !draft || !currentEditor) return
    if (saveConflict.value) {
      conflictDialogVisible.value = true
      return
    }
    if (persistenceOperation.value !== null) {
      if (dirty.value && persistenceOperation.value !== 'body-save') queueAutoSave()
      return
    }

    const title = draft.titleCn.trim()
    if (!title) {
      ElMessage.warning('标准中文名称不能为空')
      return
    }

    for (const [field, label] of [['publishDate', '发布日期'], ['implementDate', '实施日期']] as const) {
      const val = draft[field].trim()
      const baseVal = (settingsBaseline.value?.[field] ?? '').trim()
      if (val !== '' && val !== baseVal && !isRealDate(val)) {
        ElMessage.warning(`${label}「${val}」不是有效的日历日期（YYYY-MM-DD），请修正或留空后再保存`)
        return
      }
    }

    const submitted = cloneDocumentSettingsDraft(draft)
    const draftSnapshot = { ...submitted, titleCn: title }
    const meta = documentMetaFromSettingsDraft(currentDocument.meta, draftSnapshot)
    const baseline = settingsBaseline.value
    const edited = {
      standardNo: baseline !== null && meta.standardNo !== metadataLines(baseline.standardNo).join('\n'),
      issuer: baseline !== null && meta.issuer !== metadataLines(baseline.issuer).join('\n'),
    }
    clearAutoSaveTimer()
    persistenceOperation.value = 'settings-save'
    saving.value = true
    settingsSaveError.value = false
    const bodyVersionAtSave = bodyChangeVersion.value
    try {
      const content = synchronizeCoverMetadata(currentEditor.getJSON(), meta, edited)
      // Validate the candidate against the live production schema without changing editor state.
      const validatedContent = currentEditor.schema.nodeFromJSON(content)
      validatedContent.check()
      const updated = await store.updateDocument(currentDocument.id, {
        title,
        meta,
        stage: draftSnapshot.stage,
        content,
      })
      // An archive event can lock the editor while this request is in flight.
      if (writeLocked.value || documentUnavailable.value) return
      // Apply metadata after persistence succeeds because the request may have overlapped body edits.
      synchronizeEditorCover(meta, edited)
      if (settingsDraft.value && !sameDocumentSettingsDraft(settingsDraft.value, submitted)) {
        // 请求在途时的输入属于下一份草稿，只推进已提交基准。
        settingsBaseline.value = documentSettingsDraftFromDocument(updated)
      } else {
        hydrateSettingsDraft(updated)
      }
      if (bodyChangeVersion.value === bodyVersionAtSave) dirty.value = false
      else dirty.value = true
      lastSaved.value = new Date().toLocaleTimeString('zh-CN')
      ElMessage.success('文件设置已保存')
    } catch (error) {
      settingsSaveError.value = true
      // 409：设置草稿与正文都保留，由冲突提示接管，不再弹出泛化的失败消息。
      if (isRevisionConflict(error)) { enterSaveConflict('settings-save'); void resyncArchivedConflict(error) }
      else ElMessage.error(`设置保存失败，草稿已保留${error instanceof Error ? `：${error.message}` : ''}`)
    } finally {
      persistenceOperation.value = null
      saving.value = false
      if (dirty.value) queueAutoSave()
    }
  }

  onMounted(async () => {
    window.addEventListener('beforeunload', guardUnsavedSettings)
    const id = documentId.value
    try {
      if (options.prepareEmbed) storageLocked.value = !await options.prepareEmbed()
      if (changeSyncStopped) return
      await store.fetchDocument(id)
      archiveTime.value = store.currentDocument?.archivedAt ?? null
      editor.value?.setEditable(!writeLocked.value, false)
      documentLoaded.value = true
      const updatedAt = store.currentDocument?.updatedAt
      lastSaved.value = updatedAt ? new Date(updatedAt).toLocaleTimeString('zh-CN') : ''
      hydrateSettingsDraft()
      let needsNodeIdPersistence = false
      // 旧稿的无题条（条文在 clauseTitle）：载入事务里由编辑器规范化，数量在载入前统计，用于提示与保存。
      let legacyUntitledClauses = 0
      if (store.currentDocument?.content && Object.keys(store.currentDocument.content).length > 0) {
        if (editor.value) {
          const candidate = editor.value.schema.nodeFromJSON(store.currentDocument.content)
          candidate.check()
          needsNodeIdPersistence = hasNodeIdIssues(candidate)
          legacyUntitledClauses = countLegacyUntitledClauses(candidate)
          // 打开文件建立撤销起点，第一次编辑或粘贴只撤回用户自己的改动。
          replaceEditorDocument(editor.value, store.currentDocument.content, true, false)
        }
      } else {
        // 新文档加载默认结构
        if (editor.value) {
          const initialContent = createDefaultDocumentContent(store.currentDocument?.meta)
          const candidate = editor.value.schema.nodeFromJSON(initialContent)
          candidate.check()
          needsNodeIdPersistence = hasNodeIdIssues(candidate)
          replaceEditorDocument(editor.value, initialContent, true, false)
        }
      }
      contentReady.value = true
      // 文档已载入、本地 revision 已确定：开始订阅变更。连接成功后会再读取一次 revision 与本地比较，
      // 补上「读取文档」与「订阅生效」之间可能错过的修改。连接失败不影响编辑。
      startChangeSync()
      noteLegacyUntitledClauses(legacyUntitledClauses)
      if (needsNodeIdPersistence && !writeLocked.value && !isEmbedded()) {
        // The NodeId plugin has already normalized the live editor state. Persist
        // that exact document now so a cold reopen does not generate new anchors.
        scheduleAutoSave()
        await handleSave()
      }
    } catch {
      ElMessage.error('文档加载失败')
      if (!isEmbedded()) router.push('/')
    } finally {
      loading.value = false
    }
  })

  onBeforeUnmount(() => {
    window.removeEventListener('beforeunload', guardUnsavedSettings)
    stopChangeSync()
    clearAutoSaveTimer()
    // 冲突状态下内容已无法写回服务端（会得到同样的 409），离开前已由路由守卫确认放弃。
    if (!isEmbedded() && dirty.value && !isImportingXml() && !saveConflict.value && !documentUnavailable.value && !writeLocked.value && editor.value && store.currentDocument) {
      const content = synchronizeCoverMetadata(editor.value.getJSON(), store.currentDocument.meta)
      const currentId = store.currentDocument.id
      const baseRevision = store.currentDocument.revision
      if (currentId != null) {
        // 离开时的兜底保存同样带 baseRevision。此时页面已无法再让用户选择，409 只能提示未保存。
        void (async () => {
          try {
            await documentApi.update(currentId, { content, baseRevision })
          } catch (error) {
            if (isRevisionConflict(error)) ElMessage.warning('文档已在其他地方被修改，离开前的修改未保存')
            else throw error
          }
        })()
      }
    }
  })

  function guardUnsavedSettings(event: BeforeUnloadEvent) {
    if (!dirty.value && !settingsDirty.value && !hasUnappliedLandscapeEdits()) return
    event.preventDefault()
    event.returnValue = ''
  }

  onBeforeRouteLeave(async () => {
    if (documentUnavailable.value) {
      const landscapeDirty = hasUnappliedLandscapeEdits()
      if (!dirty.value && !settingsDirty.value && !landscapeDirty) return true
      try {
        await ElMessageBox.confirm(
          landscapeDirty
            ? '文档已不可用，离开后将丢失本页未保存的修改，包括横页表格中尚未应用的修改。'
            : '文档已不可用，本页尚未保存的正文和文件设置将在离开后丢失。',
          '离开不可用文档？',
          { confirmButtonText: '离开并放弃修改', cancelButtonText: '继续查看', type: 'warning' },
        )
        return true
      } catch {
        return false
      }
    }
    // 冲突状态下无法保存：只能让用户确认放弃，或留下来选择重新加载 / 另存为副本。
    if (saveConflict.value) return await confirmLeaveWithSaveConflict()
    if (!await saveDirtyBodyBeforeRouteLeave()) return false
    const landscapeDirty = hasUnappliedLandscapeEdits()
    if (!settingsDirty.value && !landscapeDirty) return true
    const pendingEdits = [
      settingsDirty.value ? '文件设置中有尚未保存的修改' : '',
      landscapeDirty ? '横页表格中有尚未应用的修改' : '',
    ].filter(Boolean).join('，')
    try {
      await ElMessageBox.confirm(
        `${pendingEdits}，离开后这些修改将丢失。`,
        landscapeDirty ? '离开并放弃修改？' : '离开文件设置？',
        { confirmButtonText: '离开并放弃修改', cancelButtonText: '继续编辑', type: 'warning' },
      )
      // The user can still edit the body while the confirmation is open.
      return await saveDirtyBodyBeforeRouteLeave()
    } catch {
      return false
    }
  })

  async function confirmLeaveWithSaveConflict(): Promise<boolean> {
    try {
      await ElMessageBox.confirm(
        '文档已在其他地方被修改，当前编辑内容尚未保存，离开后这些修改将丢失。',
        '离开并放弃修改？',
        { confirmButtonText: '离开并放弃修改', cancelButtonText: '留在此页', type: 'warning' },
      )
      return true
    } catch {
      return false
    }
  }

  async function saveDirtyBodyBeforeRouteLeave(): Promise<boolean> {
    if (persistenceOperation.value === 'body-save') {
      const saved = await (bodySavePromise ?? Promise.resolve(false))
      if (!saved) {
        // 保存因 409 失败时，冲突提示已经弹出，不再叠加泛化的失败消息。
        if (!saveConflict.value) ElMessage.warning('正文保存失败，请重试后再离开')
        return false
      }
    } else if (persistenceOperation.value !== null) {
      ElMessage.warning('文档仍在保存或导入，请稍后再离开')
      return false
    }
    if (!dirty.value) return true
    const saved = await handleSave()
    if (!saved || dirty.value) {
      if (!saveConflict.value) ElMessage.warning('正文尚未保存成功，请重试后再离开')
      return false
    }
    return true
  }

  function handleSave(): Promise<boolean> {
    if (!editor.value || !store.currentDocument || isImportingXml() || documentUnavailable.value || writeLocked.value) return Promise.resolve(false)
    if (saveConflict.value) {
      // 冲突未解决：再保存只会得到同样的 409，改为重新弹出冲突提示。
      conflictDialogVisible.value = true
      return Promise.resolve(false)
    }
    if (persistenceOperation.value !== null) {
      if (persistenceOperation.value === 'body-save') return bodySavePromise ?? Promise.resolve(false)
      if (dirty.value) queueAutoSave()
      return Promise.resolve(false)
    }
    clearAutoSaveTimer()
    persistenceOperation.value = 'body-save'
    saving.value = true
    const currentEditor = editor.value
    const currentDocumentId = store.currentDocument.id!
    const persistedMeta = store.currentDocument.meta
    try {
      synchronizeEditorCover(persistedMeta)
    } catch (error) {
      persistenceOperation.value = null
      saving.value = false
      ElMessage.error(`封面元数据同步失败：${error instanceof Error ? error.message : String(error)}`)
      return Promise.resolve(false)
    }
    clearAutoSaveTimer()
    const changeVersionAtStart = bodyChangeVersion.value
    const promise = (async (): Promise<boolean> => {
      try {
        const content = synchronizeCoverMetadata(currentEditor.getJSON(), persistedMeta)
        await store.updateDocument(currentDocumentId, { content })
        if (bodyChangeVersion.value === changeVersionAtStart) dirty.value = false
        lastSaved.value = new Date().toLocaleTimeString('zh-CN')
        return true
      } catch (error) {
        // 409：编辑器内容基于过期的修订号，暂停自动保存并让用户选择如何处理；内容仍保留在编辑器中。
        if (isRevisionConflict(error)) { enterSaveConflict('body-save'); void resyncArchivedConflict(error) }
        else ElMessage.error('保存失败；正文仍保留在编辑器中')
        return false
      } finally {
        persistenceOperation.value = null
        saving.value = false
        // A failed snapshot stays dirty, but only edits made during this request
        // require another autosave. Otherwise wait for a new edit or manual save.
        if (dirty.value && bodyChangeVersion.value !== changeVersionAtStart) queueAutoSave()
      }
    })()
    bodySavePromise = promise
    void promise.finally(() => { if (bodySavePromise === promise) bodySavePromise = null })
    return promise
  }

  /** 冲突处理一：放弃本地未保存修改，载入服务端最新内容。 */
  async function handleConflictReload() {
    const currentEditor = editor.value
    const documentToReload = store.currentDocument
    if (!currentEditor || !documentToReload?.id || resolvingConflict.value) return
    try {
      await ElMessageBox.confirm(
        '重新加载将放弃本页尚未保存的修改（包括文件设置草稿），并载入服务端的最新内容。此操作不能撤销。',
        '放弃本地修改并重新加载？',
        { confirmButtonText: '放弃修改并重新加载', cancelButtonText: '取消', type: 'warning' },
      )
    } catch {
      return
    }

    resolvingConflict.value = 'reload'
    try {
      // 只读取、不碰 store：fetchDocument 会立即把远端 revision 与 meta 装进 store.currentDocument，
      // 内容随后若装不进编辑器，冲突期间仍可用的「保存版本」会带着旧内容和新 revision 写入，静默覆盖远端修改。
      const latest = await store.readDocument(documentToReload.id)
      // 读取期间页面已离开（或 store 已切到别的文档）：不再改动编辑器与 store。
      if (changeSyncStopped || currentEditor.isDestroyed || store.currentDocument?.id !== latest.id) return
      const hasContent = Boolean(latest.content) && Object.keys(latest.content).length > 0
      const content = hasContent ? latest.content : createDefaultDocumentContent(latest.meta)
      // 先用生产 schema 校验，通过后才改动编辑器；失败时保持冲突状态、本地内容，store 的 revision 与 meta 也不变。
      const candidate = currentEditor.schema.nodeFromJSON(content)
      candidate.check()
      const needsNodeIdPersistence = hasNodeIdIssues(candidate)
      const legacyUntitledClauses = countLegacyUntitledClauses(candidate)
      // 重载不进入撤销历史：否则 Ctrl+Z 会把旧内容带回并在下一次自动保存时覆盖最新版本；
      // 此前的撤销记录也一并清空（与自动载入外部修改相同，见 installRemoteDocument）。
      installRemoteDocument(currentEditor, content)
      // 编辑器已换成服务端内容，store 必须同步成同一份。冲突时服务端 revision 正常都大于本地，adoptDocument 会前进；
      // 它返回 false 只可能是 revision 相等（store 已是这份文档）或比本地更小（服务端回滚 / 从备份恢复）。
      // 「重新加载」以服务端为准，后一种情形若保留较大的本地 revision，之后每次保存的 baseRevision 都对不上服务端，永远 409，
      // 所以直接装入读到的文档（与原先 fetchDocument 的结果一致）。上面已确认仍是同一份文档，不会冲掉别的文档。
      if (!store.adoptDocument(latest)) store.currentDocument = latest
      hydrateSettingsDraft(latest)
      parkedArchiveDraft.value = false
      committedArchive.value = null
      archiveTime.value = latest.archivedAt ?? null
      currentEditor.setEditable(!writeLocked.value && !documentUnavailable.value, false)
      dirty.value = false
      lastSaved.value = latest.updatedAt ? new Date(latest.updatedAt).toLocaleTimeString('zh-CN') : ''
      saveConflict.value = null
      conflictDialogVisible.value = false
      ElMessage.success('已载入最新内容')
      // 与首次打开一致：规范化补出的 nodeId 需要立即持久化，冲突已解除，自动保存恢复。
      if (needsNodeIdPersistence && !writeLocked.value && !isEmbedded()) scheduleAutoSave()
      noteLegacyUntitledClauses(legacyUntitledClauses)
    } catch (error) {
      ElMessage.error(`重新加载失败，本页内容保持不变${error instanceof Error ? `：${error.message}` : ''}`)
    } finally {
      resolvingConflict.value = null
    }
  }

  /** 冲突处理二：把当前编辑器内容（及未保存的文件设置）存成新文档，原文档保持服务端版本不变。 */
  async function handleConflictSaveAsCopy() {
    const currentEditor = editor.value
    const sourceDocument = store.currentDocument
    if (!currentEditor || !sourceDocument || resolvingConflict.value) return
    resolvingConflict.value = 'copy'
    try {
      // 未保存的设置草稿（标题非空时）一并带入副本，避免冲突时丢失这部分修改。
      const draft = settingsDraft.value
      const draftMeta = draft && settingsDirty.value && draft.titleCn.trim()
        ? documentMetaFromSettingsDraft(sourceDocument.meta, { ...draft, titleCn: draft.titleCn.trim() })
        : null
      const duplicate = createDocumentDuplicate({
        title: draftMeta ? draftMeta.titleCn : sourceDocument.title,
        meta: draftMeta ?? sourceDocument.meta,
        content: currentEditor.getJSON(),
      })
      // 阶段不在 meta 里，createDocumentDuplicate 固定为工作草案：带入设置草稿时阶段也用草稿的值。
      const copyData = draftMeta && draft ? { ...duplicate, stage: draft.stage } : duplicate
      const copy = await store.createDocument(copyData)
      ElMessage.success('已另存为副本')
      // 内容已保存在副本中：清除本页的冲突与未保存状态，避免离开时再被拦截或触发兜底保存。
      saveConflict.value = null
      conflictDialogVisible.value = false
      dirty.value = false
      clearAutoSaveTimer()
      if (settingsDraft.value) settingsBaseline.value = cloneDocumentSettingsDraft(settingsDraft.value)
      // 进入副本的编辑器（App.vue 的 router-view 以路径为 key，会重建编辑器页面）。
      void router.push({ name: 'editor', params: { id: copy.id! } })
    } catch (error) {
      ElMessage.error(`另存为副本失败，当前内容仍保留在编辑器中${error instanceof Error ? `：${error.message}` : ''}`)
    } finally {
      resolvingConflict.value = null
    }
  }

  // === 变更推送：感知 AI 或其他地方对文档的修改（设计文档 §6.2） ===
  // 规则（订阅与 revision 比较在 utils/documentChangeSync.ts，这里只决定「怎么处理」）：
  // - revision 不大于本地已知值（含自己保存产生的事件）：忽略；保存进行中收到事件则等保存落定后再比较；
  // - system 事件（服务端只补齐 nodeId，语义不变）：静默追上 revision，不改内容、不提示；
  // - 已处于冲突状态：只补上原因文案，不再次弹窗；
  // - 有未保存的正文/设置草稿：直接进入冲突状态（暂停自动保存），提示是 AI 还是别处修改，不等下一次保存 409；
  // - 其余：读取最新内容，通过生产 schema 校验后载入编辑器（不进入撤销历史、保留光标位置），提示来源。
  const { highlight, clear: clearHighlight } = createChangeHighlighter(() => editor.value)
  // 设置或版本面板写入也可能只前移 revision。同步清除，先于远端载入后的新装饰。
  watch(() => store.currentDocument?.revision, clearHighlight, { flush: 'sync' })
  let changeSync: DocumentChangeSync | null = null
  let changeSyncStopped = false
  const idleWaiters: Array<() => void> = []

  watch([persistenceOperation, archiving], ([operation, transitioning]) => {
    if (operation === null && !transitioning) releaseIdleWaiters()
  })

  function releaseIdleWaiters() {
    idleWaiters.splice(0).forEach((resolve) => resolve())
  }

  /**
   * 等到本页没有进行中或排队的写入：store 里排队的写入（正文、设置、导入、版本面板保存都经过它）
   * 以及本页的保存/导入流程（persistenceOperation）都已结束，本地 revision 因此是最新的。
   */
  async function waitForLocalWrites(): Promise<void> {
    const id = documentId.value
    while (!changeSyncStopped) {
      await store.waitForPendingUpdates(id)
      if (persistenceOperation.value === null && !archiving.value) return
      await new Promise<void>((resolve) => { idleWaiters.push(resolve) })
    }
  }

  function hasUnsavedLocalChanges(): boolean {
    // store 里排队或进行中的写入（如版本面板的保存）不经过 persistenceOperation。读取最新内容期间才开始的这类写入，
    // 带的是读取之前的本地内容：此时再载入外部修改并前移 revision，它的 PUT 会静默覆盖外部修改，所以同样视为本地有未落定的修改。
    // 横页表格展开编辑弹窗内如有未应用改动，同样视为本地未落定修改，避免外部修订在背后静默替换主文档。
    return dirty.value || settingsDirty.value || persistenceOperation.value !== null || isImportingXml()
      || store.hasPendingUpdates(documentId.value)
      || hasUnappliedLandscapeEdits()
  }

  function startChangeSync() {
    // 页面在文档加载期间就被离开时，onBeforeUnmount 已经执行过，不能再建立连接。
    if (changeSyncStopped) return
    const id = documentId.value
    changeSync = startDocumentChangeSync({
      pauseWhenHidden: isEmbedded(),
      documentId: id,
      getLocalRevision: () => (store.currentDocument?.id === id ? store.currentDocument.revision : undefined),
      readRevision: async () => (await store.readDocument(id)).revision,
      settle: waitForLocalWrites,
      onExternalChange: handleExternalChange,
      onEvent(event) {
        if (event.lifecycle === 'archived' && event.revision > (store.currentDocument?.revision ?? -1)) {
          archiveTime.value = event.at ?? new Date().toISOString()
          pendingArchiveRead.value = true
          committedArchive.value = null
          clearAutoSaveTimer()
          editor.value?.setEditable(false, false)
          void waitForLocalWrites().then(() => {
            const latest = store.currentDocument
            if (changeSyncStopped || latest?.id !== id || latest.revision < event.revision) return
            pendingArchiveRead.value = false
            archiveTime.value = latest.archivedAt ?? null
            if (!writeLocked.value && !saveConflict.value && !documentUnavailable.value) {
              editor.value?.setEditable(true, false)
            }
          })
        }
        // AI 与 SES 导入都会在同一事务里追加版本记录；版本面板开着时立即刷新列表。
        if ((event.source !== 'ai' && event.source !== 'import') || !isVersionPanelOpen()) return
        void useVersionStore().fetchVersions(id, { silent: true }).catch(() => undefined)
      },
    })
  }

  /** 返回 false 表示这次没有处理成功（读取或校验失败），同一 revision 之后还会再上报。 */
  async function handleExternalChange(change: ExternalChange): Promise<boolean> {
    const currentEditor = editor.value
    const current = store.currentDocument
    if (changeSyncStopped || !currentEditor || currentEditor.isDestroyed || !current?.id || current.id !== documentId.value) return false
    clearHighlight()
    if (change.lifecycle === 'deleted' || change.lifecycle === 'restored') {
      markDocumentUnavailable(change.lifecycle)
      return true
    }
    if (change.revision <= current.revision) return true
    if (change.lifecycle === 'archived' || change.lifecycle === 'unarchived' || change.source === 'unknown') {
      let latest: DocumentData
      try { latest = await store.readDocument(current.id) } catch (error) {
        if (isNotFoundError(error)) { markDocumentUnavailable(); return true }
        return false
      }
      if (changeSyncStopped || store.currentDocument?.id !== current.id || latest.revision < (store.currentDocument?.revision ?? 0)) return true
      const wasLocked = writeLocked.value
      if (latest.archivedAt || wasLocked) {
        await adoptLifecycleResponse(latest, externalCauseOf(change))
        return true
      }
      pendingArchiveRead.value = false
      archiveTime.value = null
      if (change.source !== 'system' && !hasUnsavedLocalChanges() && !saveConflict.value) return await loadExternalRevision(externalCauseOf(change), latest)
    }
    const cause = change.ambiguous ? externalCauseOf({ source: 'unknown' }) : externalCauseOf(change)

    if (saveConflict.value) {
      // 已经在冲突里：本页内容反正要由用户选择如何处理，只把原因补进提示，不再弹窗。
      // 原因只会变得更具体（没有 → 别处修改 → AI 修改），不会倒退。
      const known = saveConflict.value.cause
      if (change.source !== 'system' && (!known || (known.kind !== 'ai' && cause.kind === 'ai'))) {
        saveConflict.value = { ...saveConflict.value, cause }
      }
      return true
    }
    if (change.source === 'system') {
      store.adoptRevision(current.id, change.revision)
      return true
    }
    if (hasUnsavedLocalChanges()) {
      enterSaveConflict('external', cause)
      return true
    }
    return await loadExternalRevision(cause, undefined, change)
  }

  async function loadExternalRevision(cause: ExternalCause, alreadyRead?: DocumentData, change?: ExternalChange): Promise<boolean> {
    const currentEditor = editor.value
    const id = store.currentDocument?.id
    if (!currentEditor || !id) return false
    let latest: DocumentData
    try {
      latest = alreadyRead ?? await store.readDocument(id)
    } catch (error) {
      if (isNotFoundError(error)) {
        markDocumentUnavailable()
        return true
      }
      ElMessage.warning({ message: '文档已在其他地方更新，但读取最新内容失败；稍后保存时会提示冲突', grouping: true })
      return false
    }

    // 读取期间用户可能已经开始输入、开始保存，或页面已经离开：以读取完成这一刻的状态为准。
    const current = store.currentDocument
    if (changeSyncStopped || currentEditor.isDestroyed || current?.id !== id) return true
    if (latest.revision <= current.revision) return true
    if (saveConflict.value) return true
    // 事件到达与 GET 返回之间可能又有人写入，来源和定位都不能沿用。
    const exactAi = cause.kind === 'ai' && change?.revision === latest.revision
      && latest.revision === current.revision + 1 && !latest.archivedAt
    if (!exactAi) cause = externalCauseOf({ source: 'unknown' })
    if (hasUnsavedLocalChanges()) {
      enterSaveConflict('external', cause)
      return true
    }

    const hasContent = Boolean(latest.content) && Object.keys(latest.content).length > 0
    const content = hasContent ? latest.content : createDefaultDocumentContent(latest.meta)
    let needsNodeIdPersistence: boolean
    let legacyUntitledClauses: number
    try {
      // 先用生产 schema 校验，通过后才改动编辑器与本地 revision：装不进去时不能让 revision 前进，
      // 否则之后的自动保存会带着新 revision 把外部修改静默覆盖。
      const candidate = currentEditor.schema.nodeFromJSON(content)
      candidate.check()
      needsNodeIdPersistence = hasNodeIdIssues(candidate)
      legacyUntitledClauses = countLegacyUntitledClauses(candidate)
    } catch (error) {
      ElMessage.error({
        message: `文档已被更新，但最新内容无法载入编辑器，本页内容保持不变${error instanceof Error ? `：${error.message}` : ''}`,
        grouping: true,
      })
      return false
    }
    const installed = installRemoteDocument(currentEditor, content)
    archiveTime.value = latest.archivedAt ?? null
    parkedArchiveDraft.value = false
    committedArchive.value = null
    currentEditor.setEditable(!writeLocked.value && !documentUnavailable.value, false)
    const adopted = store.adoptDocument(latest)
    hydrateSettingsDraft(latest)
    dirty.value = false
    lastSaved.value = latest.updatedAt ? new Date(latest.updatedAt).toLocaleTimeString('zh-CN') : ''
    if (exactAi && installed && adopted && !pendingArchiveRead.value && !needsNodeIdPersistence) {
      highlight(change, latest.revision)
    }
    ElMessage.info({ message: externalUpdateNotice(cause), grouping: true })
    // 与首次打开一致：规范化补出的 nodeId 需要持久化。
    if (needsNodeIdPersistence && !writeLocked.value && !isEmbedded()) scheduleAutoSave()
    noteLegacyUntitledClauses(legacyUntitledClauses)
    return true
  }

  function handleVersionConflict(error?: unknown) {
    const code = (error as { response?: { data?: { code?: string } } })?.response?.data?.code
    enterSaveConflict(code === 'document-archived' ? 'external' : 'version-save')
    if (error) void resyncArchivedConflict(error)
  }

  /** A parked snapshot is safe for read flows only when its content passes the editor schema. */
  function validatedParkedSnapshot(doc: DocumentData): DocumentData | null {
    try {
      const content = doc.content && Object.keys(doc.content).length > 0
        ? doc.content : createDefaultDocumentContent(doc.meta)
      const candidate = editor.value?.schema.nodeFromJSON(content)
      if (!candidate) return null
      candidate.check()
      return doc
    } catch {
      return null
    }
  }

  async function resyncArchivedConflict(error: unknown) {
    const response = (error as { response?: { data?: { code?: string } } })?.response
    if (response?.data?.code !== 'document-archived') return
    const id = documentId.value
    archiveTime.value = new Date().toISOString()
    parkedArchiveDraft.value = true
    clearAutoSaveTimer()
    editor.value?.setEditable(false, false)
    try {
      const latest = await store.readDocument(id)
      if (documentId.value === id && store.currentDocument?.id === id && latest.revision >= store.currentDocument.revision) {
        archiveTime.value = latest.archivedAt ?? null
        committedArchive.value = validatedParkedSnapshot(latest)
      }
    } catch { /* Keep draft locked for recovery. */ }
  }

  function isNotFoundError(error: unknown): boolean {
    if (typeof error !== 'object' || error === null) return false
    const response = (error as { response?: unknown }).response
    if (typeof response !== 'object' || response === null) return false
    return (response as { status?: unknown }).status === 404
  }

  function markDocumentUnavailable(lifecycle?: 'deleted' | 'restored') {
    unavailableMessage.value = lifecycle === 'restored'
      ? '文档已恢复，但本页仍是删除前的旧版本。'
      : '文档已移入回收站或当前页面已失效。'
    store.markDocumentUnavailable(documentId.value)
    clearAutoSaveTimer()
    if (editor.value && !editor.value.isDestroyed) editor.value.setEditable(false, false)
    stopChangeSync()
  }

  function stopChangeSync() {
    changeSyncStopped = true
    clearHighlight()
    changeSync?.stop()
    changeSync = null
    releaseIdleWaiters()
  }

  watch(documentUnavailable, (unavailable) => {
    if (!unavailable) return
    clearAutoSaveTimer()
    if (editor.value && !editor.value.isDestroyed) editor.value.setEditable(false, false)
    stopChangeSync()
  })

  /** Install a lifecycle response only after the editor has accepted the same content and settings. */
  async function adoptLifecycleResponse(doc: DocumentData, cause = externalCauseOf({ source: 'unknown' })): Promise<void> {
    const current = store.currentDocument
    if (changeSyncStopped || documentUnavailable.value || !current || current.id !== documentId.value || current.id !== doc.id) return
    if (doc.revision <= current.revision) {
      // Another asynchronous path advanced the store without this installation.
      // Do not assume the editor and its settings match that revision.
      archiveTime.value = current.archivedAt ?? null
      pendingArchiveRead.value = false
      parkedArchiveDraft.value = true
      committedArchive.value = null
      enterSaveConflict('external', cause)
      editor.value?.setEditable(false, false)
      return
    }

    archiveTime.value = doc.archivedAt ?? null
    pendingArchiveRead.value = true
    clearAutoSaveTimer()
    editor.value?.setEditable(false, false)
    if (hasUnsavedLocalChanges() || saveConflict.value) {
      pendingArchiveRead.value = false
      parkedArchiveDraft.value = true
      committedArchive.value = validatedParkedSnapshot(doc)
      enterSaveConflict('external', cause)
      return
    }

    const adopted = await loadExternalRevision(cause, doc)
    if (changeSyncStopped || documentUnavailable.value || store.currentDocument?.id !== doc.id) return
    if (!adopted || store.currentDocument.revision !== doc.revision) {
      // A transition already committed, but its content could not be loaded. Do not
      // expose the old body as the committed archive or advance its revision.
      parkedArchiveDraft.value = true
      committedArchive.value = null
      enterSaveConflict('external', cause)
    }
    pendingArchiveRead.value = false
    if (!writeLocked.value && !saveConflict.value) editor.value?.setEditable(true, false)
  }

  async function handleUnarchive() {
    const id = store.currentDocument?.id
    if (!id || archiving.value || pendingArchiveRead.value || documentUnavailable.value || !isArchived.value || isExportBusy()) return
    archiving.value = true
    try {
      const doc = await store.unarchiveDocument(id, false)
      await adoptLifecycleResponse(doc)
    } catch (error) {
      ElMessage.error(`取消归档失败：${error instanceof Error ? error.message : String(error)}`)
    } finally {
      archiving.value = false
      if (!writeLocked.value && !saveConflict.value && !documentUnavailable.value) editor.value?.setEditable(true, false)
    }
  }

  /** 旧稿的无题条（条文放在 clauseTitle）已由编辑器规范化为 IR 模型：需要持久化，并告知用户。 */
  function noteLegacyUntitledClauses(count: number) {
    if (count <= 0 || isEmbedded()) return
    scheduleAutoSave()
    ElMessage.info(`已将 ${count} 处无题条的条文移入正文段`)
  }

  return {
    loading,
    documentLoaded,
    saving,
    lastSaved,
    persistenceOperation,
    saveConflict,
    conflictDialogVisible,
    resolvingConflict,
    conflictDetail,
    settingsDraft,
    settingsSaveError,
    settingsDirty,
    archiveTime,
    parkedArchiveDraft,
    committedArchive,
    archiving,
    pendingArchiveRead,
    writeLocked,
    isArchived,
    documentUnavailable,
    unavailableMessage,
    dirty,
    bodyChangeVersion,
    contentReady,
    scheduleAutoSave,
    clearAutoSaveTimer,
    enterSaveConflict,
    hydrateSettingsDraft,
    resetSettingsDraft,
    getSynchronizedEditorDoc,
    handleSettingsSave,
    handleSave,
    handleConflictReload,
    handleConflictSaveAsCopy,
    waitForLocalWrites,
    handleVersionConflict,
    resyncArchivedConflict,
    handleUnarchive,
  }
}
