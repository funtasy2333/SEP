// @vitest-environment happy-dom
import { createApp, h, nextTick, ref, shallowRef } from 'vue'
import { Editor } from '@tiptap/core'
import { ElMessage } from 'element-plus'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { buildXml46687Package } from '@ses/io'
import type { DocumentMeta, PMJsonNode } from '@ses/shared'
import type { DocumentData } from '@/api/document'
import { createEditorExtensions } from '@/extensions/editorExtensions'
import { createDefaultDocumentContent } from '@/utils/newDocument'
import type { PersistenceOperation, SaveConflictState } from '@/composables/useDocumentPersistence'
import {
  useDocumentImport,
  type DocumentImport,
} from './useDocumentImport'

const baseMeta: DocumentMeta = {
  standardType: 'national',
  standardNo: 'GB/T 00001—2026',
  titleCn: '导入组合式函数测试',
  titleEn: '',
  icsCode: '',
  ccsCode: '',
  issuer: '',
  applicant: '',
  proposer: '',
  technicalCommittee: '',
  replaces: '',
  consistency: '',
  publishDate: '',
  implementDate: '',
  filingNo: '',
  industryName: '',
  regionName: '',
  coverDesignation: '',
}

function createDocument(overrides: Partial<DocumentData> = {}): DocumentData {
  return {
    id: 17,
    title: baseMeta.titleCn,
    meta: { ...baseMeta },
    stage: 'working_draft',
    content: createDefaultDocumentContent(baseMeta) as unknown as Record<string, unknown>,
    revision: 3,
    createdAt: '2026-10-01T00:00:00.000Z',
    updatedAt: '2026-10-01T00:00:00.000Z',
    archivedAt: null,
    ...overrides,
  }
}

async function flushMicrotasks() {
  for (let i = 0; i < 10; i += 1) {
    await Promise.resolve()
    await nextTick()
  }
}

function deferred<T = void>() {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise
    reject = rejectPromise
  })
  return { promise, resolve, reject }
}

function createChangeEvent(file: File | null) {
  const target = {
    files: file ? [file] : [],
    value: file ? `C:\\fakepath\\${file.name}` : '',
  }
  return {
    target,
    event: { target } as unknown as Event,
  }
}

interface MountOptions {
  document?: DocumentData | null
  writeLocked?: boolean
  documentUnavailable?: boolean
  saveConflict?: SaveConflictState | null
  persistenceOperation?: PersistenceOperation
  settingsDirty?: boolean
  dirty?: boolean
  updateDocumentImpl?: (id: number, data: Record<string, unknown>) => Promise<DocumentData>
}

async function mountImport(options: MountOptions = {}) {
  const initialDoc = options.document === undefined ? createDocument() : options.document
  const store = {
    currentDocument: initialDoc as DocumentData | null,
    updateDocument: vi.fn(options.updateDocumentImpl ?? (async (_id: number, data: Record<string, unknown>) => {
      const updated: DocumentData = {
        ...store.currentDocument!,
        ...data,
        revision: (store.currentDocument?.revision ?? 0) + 1,
      }
      store.currentDocument = updated
      return updated
    })),
  }

  const writeLocked = ref(options.writeLocked ?? false)
  const documentUnavailable = ref(options.documentUnavailable ?? false)
  const saveConflict = ref<SaveConflictState | null>(options.saveConflict ?? null)
  const conflictDialogVisible = ref(false)
  const persistenceOperation = ref<PersistenceOperation>(options.persistenceOperation ?? null)
  const saving = ref(false)
  const settingsDirty = ref(options.settingsDirty ?? false)
  const dirty = ref(options.dirty ?? false)
  const lastSaved = ref('')

  const clearAutoSaveTimer = vi.fn()
  const scheduleAutoSave = vi.fn()
  const hydrateSettingsDraft = vi.fn()
  const enterSaveConflict = vi.fn()
  const resyncArchivedConflict = vi.fn(async () => undefined)
  const openSettingsTab = vi.fn()

  const editorContent = (initialDoc?.content ?? createDefaultDocumentContent(baseMeta)) as Record<string, unknown>
  const editorInstance = new Editor({
    extensions: createEditorExtensions(),
    content: editorContent,
  })
  editorInstance.view.dispatch(editorInstance.state.tr.setMeta('addToHistory', false))
  const editorRef = shallowRef<Editor | undefined>(editorInstance)
  let documentImport!: DocumentImport

  const root = document.createElement('div')
  document.body.append(root)
  const app = createApp({
    setup() {
      documentImport = useDocumentImport({
        editor: editorRef,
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
        store: store as any,
      })
      return () => h('input', {
        ref: documentImport.xmlFileInput,
        type: 'file',
        accept: '.xml,.zip',
      })
    },
  })
  app.mount(root)
  await flushMicrotasks()

  let unmounted = false
  return {
    documentImport,
    store,
    editor: editorInstance,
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
    unmount() {
      if (unmounted) return
      unmounted = true
      app.unmount()
      editorInstance.destroy()
      root.remove()
    },
  }
}

async function buildValidPackage(titleText = '导入的新标准') {
  const ctxEditor = new Editor({
    extensions: createEditorExtensions(),
    content: createDefaultDocumentContent({ ...baseMeta, titleCn: titleText }) as unknown as Record<string, unknown>,
  })
  try {
    const exported = await buildXml46687Package({
      pmDoc: ctxEditor.state.doc.toJSON() as PMJsonNode,
      documentMeta: { ...baseMeta, titleCn: titleText },
    })
    expect(exported.problems.filter((p) => p.severity === 'error')).toEqual([])
    return exported
  } finally {
    ctxEditor.destroy()
  }
}

afterEach(() => {
  vi.restoreAllMocks()
  document.body.innerHTML = ''
})

describe('useDocumentImport', () => {
  it('enforces triggerXmlImport and handleXmlFileImport preconditions', async () => {
    const ctx = await mountImport()
    const warning = vi.spyOn(ElMessage, 'warning').mockImplementation(() => undefined as any)
    const error = vi.spyOn(ElMessage, 'error').mockImplementation(() => undefined as any)
    try {
      const inputEl = ctx.documentImport.xmlFileInput.value!
      expect(inputEl).toBeInstanceOf(HTMLInputElement)
      const clickSpy = vi.spyOn(inputEl, 'click').mockImplementation(() => undefined)

      ctx.writeLocked.value = true
      ctx.documentImport.triggerXmlImport()
      expect(clickSpy).not.toHaveBeenCalled()

      ctx.writeLocked.value = false
      ctx.documentImport.triggerXmlImport()
      expect(clickSpy).toHaveBeenCalledOnce()

      const sampleFile = new File(['<standard />'], 'sample.xml', { type: 'application/xml' })

      // 1. writeLocked / documentUnavailable
      ctx.writeLocked.value = true
      const lockedEv = createChangeEvent(sampleFile)
      await ctx.documentImport.handleXmlFileImport(lockedEv.event)
      expect(lockedEv.target.value).toBe('')
      expect(warning).toHaveBeenLastCalledWith('文档已不可用，不能导入 XML')
      ctx.writeLocked.value = false

      ctx.documentUnavailable.value = true
      const unavailableEv = createChangeEvent(sampleFile)
      await ctx.documentImport.handleXmlFileImport(unavailableEv.event)
      expect(unavailableEv.target.value).toBe('')
      expect(warning).toHaveBeenLastCalledWith('文档已不可用，不能导入 XML')
      ctx.documentUnavailable.value = false

      // 2. saveConflict
      ctx.saveConflict.value = { source: 'body-save' }
      const conflictEv = createChangeEvent(sampleFile)
      await ctx.documentImport.handleXmlFileImport(conflictEv.event)
      expect(conflictEv.target.value).toBe('')
      expect(ctx.conflictDialogVisible.value).toBe(true)
      ctx.saveConflict.value = null
      ctx.conflictDialogVisible.value = false

      // 3. persistenceOperation in progress
      ctx.persistenceOperation.value = 'body-save'
      const busyEv = createChangeEvent(sampleFile)
      await ctx.documentImport.handleXmlFileImport(busyEv.event)
      expect(busyEv.target.value).toBe('')
      expect(warning).toHaveBeenLastCalledWith('文档正在保存或导入，请稍后再导入 XML')
      ctx.persistenceOperation.value = null

      // 4. settingsDirty
      ctx.settingsDirty.value = true
      const settingsEv = createChangeEvent(sampleFile)
      await ctx.documentImport.handleXmlFileImport(settingsEv.event)
      expect(settingsEv.target.value).toBe('')
      expect(warning).toHaveBeenLastCalledWith('文件设置有未保存修改，请先保存或重置')
      expect(ctx.openSettingsTab).toHaveBeenCalledOnce()
      ctx.settingsDirty.value = false

      // 5. missing store.currentDocument.id
      ctx.store.currentDocument = createDocument({ id: undefined })
      const missingIdEv = createChangeEvent(sampleFile)
      await ctx.documentImport.handleXmlFileImport(missingIdEv.event)
      expect(missingIdEv.target.value).toBe('')
      expect(error).toHaveBeenLastCalledWith('当前文档不可用，无法导入 XML')

      expect(ctx.store.updateDocument).not.toHaveBeenCalled()
    } finally {
      ctx.unmount()
    }
  })

  it('imports .xml and PK-magic .zip packages, guards concurrency, resets state, and warns on coverLayout downgrade', async () => {
    const exportedXml = await buildValidPackage('XML导入新题名')
    const exportedZip = await buildValidPackage('ZIP导入新题名')
    const pendingSave = deferred<DocumentData>()

    const ctx = await mountImport({
      dirty: true,
      document: createDocument({
        meta: {
          ...baseMeta,
          standardType: 'group',
          coverLayout: {
            logo: {
              dataUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
              position: 'replace_mark',
              widthMm: 20,
              heightMm: 10,
            },
          },
        },
      }),
      updateDocumentImpl: () => pendingSave.promise,
    })
    const success = vi.spyOn(ElMessage, 'success').mockImplementation(() => undefined as any)
    const warning = vi.spyOn(ElMessage, 'warning').mockImplementation(() => undefined as any)

    try {
      const xmlEv = createChangeEvent(new File([exportedXml.xml!], 'standard.xml', { type: 'application/xml' }))
      const importPromise = ctx.documentImport.handleXmlFileImport(xmlEv.event)

      // Synchronous pre-await lock state
      expect(ctx.documentImport.isImportingXml()).toBe(true)
      expect(ctx.persistenceOperation.value).toBe('xml-import')
      expect(ctx.saving.value).toBe(true)
      expect(ctx.editor.isEditable).toBe(false)
      expect(ctx.clearAutoSaveTimer).toHaveBeenCalledOnce()

      // Concurrent import is rejected while importingXml is active
      const concurrentEv = createChangeEvent(new File([exportedXml.xml!], 'second.xml', { type: 'application/xml' }))
      await ctx.documentImport.handleXmlFileImport(concurrentEv.event)
      expect(concurrentEv.target.value).toBe('')
      expect(warning).toHaveBeenCalledWith('文档正在保存或导入，请稍后再导入 XML')

      await vi.waitFor(() => expect(ctx.store.updateDocument).toHaveBeenCalledOnce())
      const updatePayload = ctx.store.updateDocument.mock.calls[0]![1]
      const updatedDoc: DocumentData = {
        ...ctx.store.currentDocument!,
        ...updatePayload,
        revision: 4,
      }
      ctx.store.currentDocument = updatedDoc
      pendingSave.resolve(updatedDoc)
      await importPromise

      expect(ctx.documentImport.isImportingXml()).toBe(false)
      expect(ctx.persistenceOperation.value).toBeNull()
      expect(ctx.saving.value).toBe(false)
      expect(ctx.editor.isEditable).toBe(true)
      expect(xmlEv.target.value).toBe('')
      expect(ctx.dirty.value).toBe(false)
      expect(ctx.lastSaved.value).not.toBe('')
      expect(ctx.hydrateSettingsDraft).toHaveBeenCalledWith(updatedDoc)
      expect(ctx.scheduleAutoSave).not.toHaveBeenCalled()
      expect(JSON.stringify(ctx.editor.getJSON())).toContain('XML导入新题名')
      expect(success).toHaveBeenCalledWith('XML 文件导入成功')
      expect(warning).toHaveBeenCalledWith('国家标准和指导性技术文件禁止替换右上角标志，已将封面徽标位置调整为左上角。')

      // PK-magic .zip without .zip extension or zip MIME routes to importXml46687Package
      ctx.store.updateDocument.mockImplementationOnce(async (_id, data) => {
        const nextDoc = { ...ctx.store.currentDocument!, ...data, revision: 5 }
        ctx.store.currentDocument = nextDoc
        return nextDoc
      })
      const pkZipEv = createChangeEvent(new File([exportedZip.bytes as Uint8Array<ArrayBuffer>], 'package.bin', { type: 'application/octet-stream' }))
      await ctx.documentImport.handleXmlFileImport(pkZipEv.event)
      expect(pkZipEv.target.value).toBe('')
      expect(JSON.stringify(ctx.editor.getJSON())).toContain('ZIP导入新题名')
      expect(ctx.documentImport.isImportingXml()).toBe(false)
    } finally {
      ctx.unmount()
    }
  })

  it('hands 409 conflicts to persistence and restores auto-save on non-persisted failures', async () => {
    const exported = await buildValidPackage('冲突或失败包')
    const conflictErr = Object.assign(new Error('revision conflict'), {
      response: { status: 409, data: { code: 'document-archived' } },
    })
    const ctx = await mountImport({
      dirty: true,
      updateDocumentImpl: async () => { throw conflictErr },
    })
    const errorSpy = vi.spyOn(ElMessage, 'error').mockImplementation(() => undefined as any)

    try {
      const beforeJson = ctx.editor.getJSON()
      const conflictEv = createChangeEvent(new File([exported.xml!], 'conflict.xml', { type: 'application/xml' }))
      await ctx.documentImport.handleXmlFileImport(conflictEv.event)

      expect(ctx.enterSaveConflict).toHaveBeenCalledWith('xml-import')
      expect(ctx.resyncArchivedConflict).toHaveBeenCalledWith(conflictErr)
      expect(errorSpy).not.toHaveBeenCalled()
      expect(ctx.editor.getJSON()).toEqual(beforeJson)
      expect(ctx.scheduleAutoSave).toHaveBeenCalledTimes(1)
      expect(ctx.documentImport.isImportingXml()).toBe(false)
      expect(ctx.persistenceOperation.value).toBeNull()
      expect(ctx.saving.value).toBe(false)
      expect(ctx.editor.isEditable).toBe(true)

      // Ordinary failure & malformed XML both emit ElMessage.error and reschedule auto-save
      ctx.store.updateDocument.mockRejectedValueOnce(new Error('server down'))
      const failEv = createChangeEvent(new File([exported.xml!], 'fail.xml', { type: 'application/xml' }))
      await ctx.documentImport.handleXmlFileImport(failEv.event)
      expect(errorSpy).toHaveBeenLastCalledWith('XML 导入失败: server down')
      expect(ctx.editor.getJSON()).toEqual(beforeJson)
      expect(ctx.scheduleAutoSave).toHaveBeenCalledTimes(2)

      const badEv = createChangeEvent(new File(['<invalid'], 'bad.xml', { type: 'application/xml' }))
      await ctx.documentImport.handleXmlFileImport(badEv.event)
      expect(errorSpy).toHaveBeenLastCalledWith(expect.stringMatching(/^XML 导入失败:/))
      expect(ctx.editor.getJSON()).toEqual(beforeJson)
      expect(ctx.scheduleAutoSave).toHaveBeenCalledTimes(3)
    } finally {
      ctx.unmount()
    }
  })

  it('aborts cleanly if current document changes or writeLocked engages mid-import', async () => {
    const exported = await buildValidPackage('切换文档保护')
    const errorSpy = vi.spyOn(ElMessage, 'error').mockImplementation(() => undefined as any)

    // 1. Document switches before persistence
    const ctxSwitchBefore = await mountImport()
    try {
      const bytesReady = deferred<ArrayBuffer>()
      const file = new File([exported.xml!], 'switch-before.xml', { type: 'application/xml' })
      vi.spyOn(file, 'arrayBuffer').mockReturnValue(bytesReady.promise)
      const ev = createChangeEvent(file)
      const promise = ctxSwitchBefore.documentImport.handleXmlFileImport(ev.event)

      ctxSwitchBefore.store.currentDocument = createDocument({ id: 99 })
      bytesReady.resolve(new TextEncoder().encode(exported.xml!).buffer)
      await promise

      expect(ctxSwitchBefore.store.updateDocument).not.toHaveBeenCalled()
      expect(errorSpy).toHaveBeenLastCalledWith('XML 导入失败: 当前文档已切换，请重新导入')
    } finally {
      ctxSwitchBefore.unmount()
    }

    // 2. Document switches after persistence
    const ctxSwitchAfter = await mountImport()
    try {
      const beforeJson = ctxSwitchAfter.editor.getJSON()
      const saveGate = deferred<DocumentData>()
      ctxSwitchAfter.store.updateDocument.mockImplementationOnce(() => saveGate.promise)
      const ev = createChangeEvent(new File([exported.xml!], 'switch-after.xml', { type: 'application/xml' }))
      const promise = ctxSwitchAfter.documentImport.handleXmlFileImport(ev.event)

      await vi.waitFor(() => expect(ctxSwitchAfter.store.updateDocument).toHaveBeenCalledOnce())
      ctxSwitchAfter.store.currentDocument = createDocument({ id: 99 })
      saveGate.resolve(createDocument({ id: 17, revision: 4 }))
      await promise

      expect(ctxSwitchAfter.editor.getJSON()).toEqual(beforeJson)
      expect(ctxSwitchAfter.hydrateSettingsDraft).not.toHaveBeenCalled()
      expect(errorSpy).toHaveBeenLastCalledWith('XML 导入失败: 当前文档已切换，导入结果已保存但无法安装到此编辑器')
    } finally {
      ctxSwitchAfter.unmount()
    }

    // 3. writeLocked becomes true mid-import (before persistence and after persistence)
    const ctxLockedBefore = await mountImport()
    try {
      const bytesReady = deferred<ArrayBuffer>()
      const file = new File([exported.xml!], 'locked-before.xml', { type: 'application/xml' })
      vi.spyOn(file, 'arrayBuffer').mockReturnValue(bytesReady.promise)
      const ev = createChangeEvent(file)
      const promise = ctxLockedBefore.documentImport.handleXmlFileImport(ev.event)

      ctxLockedBefore.writeLocked.value = true
      bytesReady.resolve(new TextEncoder().encode(exported.xml!).buffer)
      await promise

      expect(ctxLockedBefore.store.updateDocument).not.toHaveBeenCalled()
      expect(ctxLockedBefore.editor.isEditable).toBe(false)
      expect(ctxLockedBefore.documentImport.isImportingXml()).toBe(false)
    } finally {
      ctxLockedBefore.unmount()
    }
  })
})
