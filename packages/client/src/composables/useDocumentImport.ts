import { ref, type ComputedRef, type Ref, type ShallowRef } from 'vue'
import type { Editor } from '@tiptap/core'
import { ElMessage } from 'element-plus'
import type { PMJsonNode } from '@ses/shared'
import {
  importXml46687,
  importXml46687Package,
  type ContentValidator,
} from '@ses/io'
import type { DocumentData } from '@/api/document'
import { useDocumentStore } from '@/stores/document'
import { normalizeNodeIds } from '@/extensions/plugins/ensureNodeId'
import { prepareXmlImportDocumentUpdate } from '@/serializer'
import { isRevisionConflict } from '@/utils/documentConflict'
import { synchronizeCoverMetadata } from '@/utils/documentSettings'
import { replaceEditorDocument } from '@/utils/editorDocument'
import type { ExternalCause } from '@/utils/externalChange'
import { formatXmlProblems } from '@/utils/xmlProblems'
import type {
  PersistenceOperation,
  SaveConflictSource,
  SaveConflictState,
} from '@/composables/useDocumentPersistence'

export interface UseDocumentImportOptions {
  editor: ShallowRef<Editor | undefined>
  xmlFileInput?: Ref<HTMLInputElement | null>
  writeLocked: ComputedRef<boolean> | Ref<boolean>
  documentUnavailable: ComputedRef<boolean> | Ref<boolean>
  saveConflict: Ref<SaveConflictState | null>
  conflictDialogVisible: Ref<boolean>
  persistenceOperation: Ref<PersistenceOperation>
  saving: Ref<boolean>
  settingsDirty: ComputedRef<boolean> | Ref<boolean>
  dirty: Ref<boolean>
  lastSaved: Ref<string>
  clearAutoSaveTimer: () => void
  scheduleAutoSave: () => void
  hydrateSettingsDraft: (document?: DocumentData | null) => void
  enterSaveConflict: (source: SaveConflictSource, cause?: ExternalCause) => void
  resyncArchivedConflict: (error: unknown) => Promise<void>
  openSettingsTab: () => void
  store?: Pick<ReturnType<typeof useDocumentStore>, 'currentDocument' | 'updateDocument'>
}

export interface DocumentImport {
  xmlFileInput: Ref<HTMLInputElement | null>
  isImportingXml: () => boolean
  triggerXmlImport: () => void
  handleXmlFileImport: (event: Event) => Promise<void>
}

async function readImportFileBytes(file: File): Promise<Uint8Array> {
  if (typeof file.arrayBuffer === 'function') {
    return new Uint8Array(await file.arrayBuffer())
  }
  return await new Promise<Uint8Array>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      const result = reader.result
      if (result instanceof ArrayBuffer) resolve(new Uint8Array(result))
      else reject(new Error('无法读取 XML 文件内容'))
    }
    reader.onerror = () => reject(new Error('XML 文件读取失败'))
    reader.readAsArrayBuffer(file)
  })
}

function isZipImportFile(file: File, bytes: Uint8Array): boolean {
  const name = file.name.toLowerCase()
  const type = file.type.toLowerCase()
  const hasPkMagic = bytes.length >= 2 && bytes[0] === 0x50 && bytes[1] === 0x4b
  return name.endsWith('.zip')
    || type === 'application/zip'
    || type === 'application/x-zip-compressed'
    || hasPkMagic
}

export function useDocumentImport(options: UseDocumentImportOptions): DocumentImport {
  const {
    editor,
    writeLocked,
    documentUnavailable,
    saveConflict,
    conflictDialogVisible,
    persistenceOperation,
    saving,
    settingsDirty,
    dirty,
    lastSaved,
    clearAutoSaveTimer,
    scheduleAutoSave,
    hydrateSettingsDraft,
    enterSaveConflict,
    resyncArchivedConflict,
    openSettingsTab,
  } = options
  const store = options.store ?? useDocumentStore()

  const xmlFileInput = options.xmlFileInput ?? ref<HTMLInputElement | null>(null)
  let importingXml = false

  function isImportingXml(): boolean {
    return importingXml
  }

  // === 导入 XML ===
  function triggerXmlImport() {
    if (writeLocked.value) return
    xmlFileInput.value?.click()
  }

  async function handleXmlFileImport(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement
    const file = input.files?.[0]
    const currentEditor = editor.value
    const currentDocument = store.currentDocument
    if (!file || !currentEditor) return
    if (documentUnavailable.value || writeLocked.value) {
      input.value = ''
      ElMessage.warning('文档已不可用，不能导入 XML')
      return
    }
    if (saveConflict.value) {
      input.value = ''
      conflictDialogVisible.value = true
      return
    }
    if (persistenceOperation.value !== null || importingXml) {
      input.value = ''
      ElMessage.warning('文档正在保存或导入，请稍后再导入 XML')
      return
    }
    if (settingsDirty.value) {
      input.value = ''
      ElMessage.warning('文件设置有未保存修改，请先保存或重置')
      openSettingsTab()
      return
    }
    if (!currentDocument?.id) {
      input.value = ''
      ElMessage.error('当前文档不可用，无法导入 XML')
      return
    }
    const currentDocumentId = currentDocument.id

    importingXml = true
    persistenceOperation.value = 'xml-import'
    saving.value = true
    const wasEditable = currentEditor.isEditable
    const wasDirty = dirty.value
    currentEditor.setEditable(false)
    clearAutoSaveTimer()

    let persisted = false
    const finishImport = () => {
      if (!currentEditor.isDestroyed && !documentUnavailable.value && !writeLocked.value) currentEditor.setEditable(wasEditable)
      importingXml = false
      persistenceOperation.value = null
      saving.value = false
      input.value = ''
      if (!persisted && wasDirty && !currentEditor.isDestroyed && !documentUnavailable.value) scheduleAutoSave()
    }

    try {
      const bytes = await readImportFileBytes(file)
      // Parse against the live production schema without altering generated nodeIds before importXml46687 checks roundtrip parity.
      const validateContent: ContentValidator = (candidate) => {
        try {
          const validatedDoc = currentEditor.schema.nodeFromJSON(candidate)
          validatedDoc.check()
          return { ok: true, content: validatedDoc.toJSON() as PMJsonNode }
        } catch (error) {
          return {
            ok: false,
            code: 'xml-schema-invalid',
            message: error instanceof Error ? error.message : String(error),
          }
        }
      }
      const importResult = isZipImportFile(file, bytes)
        ? await importXml46687Package(bytes, { validateContent })
        : await importXml46687(new TextDecoder('utf-8', { fatal: true }).decode(bytes), { validateContent })

      const importErrors = importResult.problems.filter((problem) => problem.severity === 'error')
      if (!importResult.pmDoc || importErrors.length > 0) {
        const reason = importErrors.length > 0
          ? formatXmlProblems(importErrors)
          : '无法解析 GB/T 46687.2 XML 文档'
        throw new Error(reason)
      }

      const validatedDoc = currentEditor.schema.nodeFromJSON(importResult.pmDoc)
      validatedDoc.check()
      const validatedJson = normalizeNodeIds(validatedDoc).toJSON() as PMJsonNode
      if (currentEditor.isDestroyed || store.currentDocument?.id !== currentDocumentId) {
        throw new Error('当前文档已切换，请重新导入')
      }
      if (writeLocked.value || documentUnavailable.value) return
      const update = prepareXmlImportDocumentUpdate(validatedJson, currentDocument.meta)
      const meta = { ...currentDocument.meta, ...update.meta }
      const content = synchronizeCoverMetadata(validatedJson as unknown as Record<string, unknown>, meta)
      const finalCandidate = currentEditor.schema.nodeFromJSON(content)
      finalCandidate.check()
      const normalizedContent = normalizeNodeIds(finalCandidate).toJSON()
      const updated = await store.updateDocument(currentDocumentId, {
        title: update.title,
        meta,
        content: normalizedContent,
      })
      persisted = true
      if (currentEditor.isDestroyed || store.currentDocument?.id !== currentDocumentId) {
        throw new Error('当前文档已切换，导入结果已保存但无法安装到此编辑器')
      }
      // The candidate has already passed the production schema and NodeId rules.
      // Install only after persistence succeeds so a failed request cannot alter
      // the live selection or undo history.
      if (writeLocked.value || documentUnavailable.value) return
      replaceEditorDocument(currentEditor, normalizedContent, false)
      hydrateSettingsDraft(updated)
      dirty.value = false
      lastSaved.value = new Date().toLocaleTimeString('zh-CN')
      ElMessage.success('XML 文件导入成功')
      if (update.coverLayoutDowngraded) {
        ElMessage.warning('国家标准和指导性技术文件禁止替换右上角标志，已将封面徽标位置调整为左上角。')
      }
    } catch (err) {
      // 409：导入结果没有写入文档，编辑器内容保持不变；由冲突提示接管。
      if (isRevisionConflict(err)) {
        enterSaveConflict('xml-import')
        void resyncArchivedConflict(err)
      }
      else ElMessage.error(`XML 导入失败: ${err instanceof Error ? err.message : String(err)}`)
    } finally {
      finishImport()
    }
  }

  return {
    xmlFileInput,
    isImportingXml,
    triggerXmlImport,
    handleXmlFileImport,
  }
}
