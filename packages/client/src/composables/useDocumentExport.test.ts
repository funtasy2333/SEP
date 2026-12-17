// @vitest-environment happy-dom
import { createApp, h, nextTick, ref, shallowRef } from 'vue'
import { Editor } from '@tiptap/core'
import { ElMessage } from 'element-plus'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { DocumentMeta } from '@ses/shared'
import type { DocumentData } from '@/api/document'
import { createEditorExtensions } from '@/extensions/editorExtensions'
import type { PersistenceOperation, SaveConflictState } from '@/composables/useDocumentPersistence'
import {
  SES_SCOPE_STORAGE_KEY,
  useDocumentExport,
  type DocumentExport,
} from './useDocumentExport'

const mocks = vi.hoisted(() => ({
  exportSesPackage: vi.fn(),
  exportPdf: vi.fn(),
  buildXml46687PackageOverride: null as null | ((...args: any[]) => Promise<any>),
}))

vi.mock('@/api/document', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/api/document')>()
  return {
    ...actual,
    documentApi: {
      ...actual.documentApi,
      exportSesPackage: mocks.exportSesPackage,
      exportPdf: mocks.exportPdf,
    },
  }
})

vi.mock('@ses/io', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@ses/io')>()
  return {
    ...actual,
    buildXml46687Package: (...args: Parameters<typeof actual.buildXml46687Package>) =>
      (mocks.buildXml46687PackageOverride
        ? mocks.buildXml46687PackageOverride(...args)
        : actual.buildXml46687Package(...args)),
  }
})

const baseMeta: DocumentMeta = {
  standardType: 'national',
  standardNo: 'GB/T 00001—2026',
  titleCn: '导出组合式函数测试',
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

function createDocumentJson(text = '初始正文', extraChapterBlocks: any[] = []) {
  return {
    type: 'doc',
    attrs: {},
    content: [
      {
        type: 'coverPage',
        attrs: { nodeId: 'stable-cover', standardType: 'national', titleCn: baseMeta.titleCn },
        content: [{ type: 'paragraph', attrs: { nodeId: 'stable-cover-p' } }],
      },
      {
        type: 'foreword',
        attrs: { nodeId: 'stable-foreword' },
        content: [{
          type: 'paragraph',
          attrs: { nodeId: 'stable-foreword-p' },
          content: [{ type: 'text', text }],
        }],
      },
      {
        type: 'chapter',
        attrs: { nodeId: 'stable-chapter' },
        content: [
          { type: 'chapterTitle', attrs: { nodeId: 'stable-chapter-title' }, content: [{ type: 'text', text: '范围' }] },
          {
            type: 'stdParagraph',
            attrs: { nodeId: 'stable-paragraph' },
            content: [{ type: 'text', text: '正文内容' }],
          },
          ...extraChapterBlocks,
        ],
      },
    ],
  }
}

function createDocument(overrides: Partial<DocumentData> = {}): DocumentData {
  return {
    id: 17,
    title: baseMeta.titleCn,
    meta: { ...baseMeta },
    stage: 'working_draft',
    content: createDocumentJson(),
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

interface MountOptions {
  document?: DocumentData
  fetchImpl?: () => Promise<Response | { ok: boolean; json: () => Promise<unknown> }>
  archiving?: boolean
  parkedArchiveDraft?: boolean
  pendingArchiveRead?: boolean
  committedArchive?: DocumentData | null
  persistenceOperation?: PersistenceOperation
  settingsDirty?: boolean
  dirty?: boolean
  saveConflict?: SaveConflictState | null
  unavailable?: boolean
}

async function mountExport(options: MountOptions = {}) {
  const initialDoc = options.document ?? createDocument()
  const store = {
    currentDocument: initialDoc as DocumentData | null,
  }
  const documentId = ref(initialDoc.id ?? 17)
  const docRevision = ref(0)
  const archiving = ref(options.archiving ?? false)
  const parkedArchiveDraft = ref(options.parkedArchiveDraft ?? false)
  const pendingArchiveRead = ref(options.pendingArchiveRead ?? false)
  const committedArchive = ref<DocumentData | null>(options.committedArchive ?? null)
  const persistenceOperation = ref<PersistenceOperation>(options.persistenceOperation ?? null)
  const settingsDirty = ref(options.settingsDirty ?? false)
  const dirty = ref(options.dirty ?? false)
  const saveConflict = ref<SaveConflictState | null>(options.saveConflict ?? null)
  const documentUnavailable = ref(options.unavailable ?? false)

  const handleSave = vi.fn(async () => true)
  const waitForLocalWrites = vi.fn(async () => undefined)
  const openSettingsTab = vi.fn()

  vi.stubGlobal(
    'fetch',
    vi.fn(options.fetchImpl ?? (async () => ({ ok: true, json: async () => ({ htmlToPdf: false }) }))),
  )

  const editorInstance = new Editor({
    extensions: createEditorExtensions(),
    content: initialDoc.content,
  })
  const editorRef = shallowRef<Editor | undefined>(editorInstance)
  let exportComposable!: DocumentExport

  const root = document.createElement('div')
  document.body.append(root)
  const app = createApp({
    setup() {
      exportComposable = useDocumentExport({
        documentId,
        editor: editorRef,
        docRevision,
        archiving,
        parkedArchiveDraft,
        pendingArchiveRead,
        committedArchive,
        persistenceOperation,
        settingsDirty,
        dirty,
        saveConflict,
        documentUnavailable,
        getSynchronizedEditorDoc: () => editorRef.value?.state.doc ?? null,
        handleSave,
        waitForLocalWrites,
        openSettingsTab,
        store,
      })
      return () => h('div')
    },
  })
  app.mount(root)
  await flushMicrotasks()

  let unmounted = false
  return {
    exportComposable,
    store,
    editor: editorInstance,
    docRevision,
    archiving,
    parkedArchiveDraft,
    pendingArchiveRead,
    committedArchive,
    persistenceOperation,
    settingsDirty,
    dirty,
    saveConflict,
    documentUnavailable,
    handleSave,
    waitForLocalWrites,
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

beforeEach(() => {
  try { localStorage.removeItem(SES_SCOPE_STORAGE_KEY) } catch { /* ignore */ }
  mocks.exportSesPackage.mockReset()
  mocks.exportPdf.mockReset()
  mocks.buildXml46687PackageOverride = null
})

afterEach(() => {
  mocks.buildXml46687PackageOverride = null
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('useDocumentExport', () => {
  it('tracks isExportBusy during SES scope prompt and resolves cleanly on cancel or unmount', async () => {
    const ctx = await mountExport({ dirty: true })
    try {
      expect(ctx.exportComposable.isExportBusy()).toBe(false)

      const firstSes = ctx.exportComposable.handleExportFormat('ses')
      await flushMicrotasks()
      expect(ctx.exportComposable.sesScopeDialogVisible.value).toBe(true)
      expect(ctx.exportComposable.isExportBusy()).toBe(true)

      // Concurrent export calls in other formats are blocked while scope prompt is open.
      const createObjectUrl = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:blocked')
      await ctx.exportComposable.handleExportFormat('json')
      expect(createObjectUrl).not.toHaveBeenCalled()

      ctx.exportComposable.finishSesScopeChoice(null)
      await firstSes
      expect(ctx.exportComposable.sesScopeDialogVisible.value).toBe(false)
      expect(ctx.exportComposable.isExportBusy()).toBe(false)
      expect(ctx.handleSave).not.toHaveBeenCalled()
      expect(mocks.exportSesPackage).not.toHaveBeenCalled()

      // Unmounting while scope dialog is still open settles the pending promise cleanly.
      const pendingSes = ctx.exportComposable.handleExportFormat('ses')
      await flushMicrotasks()
      expect(ctx.exportComposable.isExportBusy()).toBe(true)
      ctx.unmount()
      await pendingSes
      expect(ctx.exportComposable.sesScopeDialogVisible.value).toBe(false)
      expect(ctx.exportComposable.isExportBusy()).toBe(false)
      expect(ctx.handleSave).not.toHaveBeenCalled()
      expect(mocks.exportSesPackage).not.toHaveBeenCalled()
    } finally {
      ctx.unmount()
    }
  })

  it('enforces handleExport preconditions and resets stale export errors when reopened', async () => {
    const ctx = await mountExport()
    const warning = vi.spyOn(ElMessage, 'warning').mockImplementation(() => undefined as any)
    try {
      ctx.archiving.value = true
      ctx.exportComposable.handleExport()
      expect(ctx.exportComposable.showExport.value).toBe(false)
      expect(warning).not.toHaveBeenCalled()
      ctx.archiving.value = false

      ctx.parkedArchiveDraft.value = true
      ctx.exportComposable.handleExport()
      expect(ctx.exportComposable.showExport.value).toBe(false)
      expect(warning).toHaveBeenLastCalledWith('正在读取已归档正文，请稍后再导出。')
      ctx.parkedArchiveDraft.value = false

      ctx.pendingArchiveRead.value = true
      ctx.exportComposable.handleExport()
      expect(ctx.exportComposable.showExport.value).toBe(false)
      expect(warning).toHaveBeenLastCalledWith('正在读取已归档正文，请稍后再导出。')
      ctx.pendingArchiveRead.value = false

      ctx.persistenceOperation.value = 'body-save'
      ctx.exportComposable.handleExport()
      expect(ctx.exportComposable.showExport.value).toBe(false)
      expect(warning).toHaveBeenLastCalledWith('文档保存或导入完成后再导出')
      ctx.persistenceOperation.value = null

      ctx.settingsDirty.value = true
      ctx.exportComposable.handleExport()
      expect(ctx.exportComposable.showExport.value).toBe(false)
      expect(warning).toHaveBeenLastCalledWith('文件设置有未保存修改，请先保存或重置')
      expect(ctx.openSettingsTab).toHaveBeenCalledOnce()

      // Committed archive snapshot bypasses pending settingsDraft check and resets previous export error.
      ctx.exportComposable.exportError.value = '旧错误概述'
      ctx.exportComposable.exportErrorItems.value = ['旧错误明细']
      ctx.committedArchive.value = createDocument({ archivedAt: '2026-10-02T00:00:00.000Z' })
      ctx.exportComposable.handleExport()
      expect(ctx.exportComposable.showExport.value).toBe(true)
      expect(ctx.exportComposable.exportError.value).toBe('')
      expect(ctx.exportComposable.exportErrorItems.value).toEqual([])
    } finally {
      ctx.unmount()
    }
  })

  it('handles XML export errors, ZIP vs XML file downloads, and warning messages', async () => {
    const ctx = await mountExport()
    const errorSpy = vi.spyOn(ElMessage, 'error').mockImplementation(() => undefined as any)
    const warningSpy = vi.spyOn(ElMessage, 'warning').mockImplementation(() => undefined as any)
    const successSpy = vi.spyOn(ElMessage, 'success').mockImplementation(() => undefined as any)
    const downloads: Array<{ filename: string; type: string }> = []
    let lastBlob: Blob | null = null
    vi.stubGlobal('URL', {
      createObjectURL: vi.fn((blob: Blob) => {
        lastBlob = blob
        return 'blob:xml-export'
      }),
      revokeObjectURL: vi.fn(),
    })
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      downloads.push({ filename: this.download, type: lastBlob?.type ?? '' })
    })

    try {
      // Case 1: XML blocking errors populate exportError summary and formatted item list.
      mocks.buildXml46687PackageOverride = async () => ({
        xml: '',
        bytes: new Uint8Array(),
        manifest: { entries: [] },
        problems: [
          { severity: 'error', message: '缺少图标题', nodeId: 'fig-1', path: 'body/fig[1]' },
          { severity: 'error', message: '表元格跨列非法', path: 'body/table[2]' },
        ],
      })
      ctx.exportComposable.showExport.value = true
      await ctx.exportComposable.handleExportFormat('xml')
      expect(ctx.exportComposable.exportError.value).toBe('导出被阻止：XML 有 2 处内容暂不能导出')
      expect(ctx.exportComposable.exportErrorItems.value).toEqual([
        '缺少图标题【节点 fig-1，位置 body/fig[1]】',
        '表元格跨列非法【位置 body/table[2]】',
      ])
      expect(errorSpy).toHaveBeenLastCalledWith('导出被阻止：缺少图标题（另有 1 项，详见导出详情）')
      expect(ctx.exportComposable.showExport.value).toBe(true)
      expect(downloads).toEqual([])

      // Case 2: Manifest with resource entries downloads .zip and emits single-warning toast.
      mocks.buildXml46687PackageOverride = async () => ({
        xml: '<standard />',
        bytes: new Uint8Array([0x50, 0x4b, 0x03, 0x04]),
        manifest: { entries: [{ path: 'media/a.png' }] },
        problems: [{ severity: 'warning', message: '外链图片已跳过' }],
      })
      await ctx.exportComposable.handleExportFormat('xml')
      expect(downloads.at(-1)).toEqual({ filename: '导出组合式函数测试.zip', type: 'application/zip' })
      expect(warningSpy).toHaveBeenLastCalledWith('XML 文件已导出：外链图片已跳过')
      expect(ctx.exportComposable.showExport.value).toBe(false)

      // Case 3: Empty manifest downloads .xml and emits multi-warning toast.
      mocks.buildXml46687PackageOverride = async () => ({
        xml: '<standard />',
        bytes: new Uint8Array(),
        manifest: { entries: [] },
        problems: [
          { severity: 'warning', message: '第一条兼容性提示' },
          { severity: 'warning', message: '第二条兼容性提示' },
        ],
      })
      ctx.exportComposable.showExport.value = true
      await ctx.exportComposable.handleExportFormat('xml')
      expect(downloads.at(-1)).toEqual({ filename: '导出组合式函数测试.xml', type: 'application/xml;charset=utf-8' })
      expect(warningSpy).toHaveBeenLastCalledWith('XML 文件已导出（含 2 条兼容性提示：第一条兼容性提示）')
      expect(ctx.exportComposable.showExport.value).toBe(false)

      // Case 4: Clean XML with zero warnings shows success toast.
      mocks.buildXml46687PackageOverride = async () => ({
        xml: '<standard />',
        bytes: new Uint8Array(),
        manifest: { entries: [] },
        problems: [],
      })
      ctx.exportComposable.showExport.value = true
      await ctx.exportComposable.handleExportFormat('xml')
      expect(downloads.at(-1)).toEqual({ filename: '导出组合式函数测试.xml', type: 'application/xml;charset=utf-8' })
      expect(successSpy).toHaveBeenLastCalledWith('XML 文件已导出')
    } finally {
      ctx.unmount()
    }
  })

  it('drops stale XML code-view responses on docRevision/format changes and guards copy/download', async () => {
    const firstXml = deferred<any>()
    const secondXml = deferred<any>()
    const thirdXml = deferred<any>()
    let callIndex = 0
    mocks.buildXml46687PackageOverride = () => {
      callIndex += 1
      if (callIndex === 1) return firstXml.promise
      if (callIndex === 2) return secondXml.promise
      return thirdXml.promise
    }

    const ctx = await mountExport()
    const warningSpy = vi.spyOn(ElMessage, 'warning').mockImplementation(() => undefined as any)
    const errorSpy = vi.spyOn(ElMessage, 'error').mockImplementation(() => undefined as any)
    const clipboardWrite = vi.fn().mockResolvedValue(undefined)
    const originalClipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard')
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: clipboardWrite },
    })
    const downloads: string[] = []
    vi.stubGlobal('URL', { createObjectURL: vi.fn(() => 'blob:code'), revokeObjectURL: vi.fn() })
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      downloads.push(this.download)
    })

    try {
      ctx.exportComposable.showXmlCode.value = true
      await flushMicrotasks()
      expect(callIndex).toBe(1)
      expect(ctx.exportComposable.codeViewContent.value).toBe('正在生成 GB/T 46687.2 XML…')

      // Trigger a newer revision before the first XML request settles.
      ctx.docRevision.value += 1
      await flushMicrotasks()
      expect(callIndex).toBe(2)

      secondXml.resolve({
        xml: '<standard rev="2" />',
        bytes: new Uint8Array(),
        manifest: { entries: [] },
        problems: [],
      })
      await flushMicrotasks()
      expect(ctx.exportComposable.codeViewContent.value).toBe('<standard rev="2" />')

      // Late arrival of the superseded request must be ignored.
      firstXml.resolve({
        xml: '<standard rev="1" />',
        bytes: new Uint8Array(),
        manifest: { entries: [] },
        problems: [],
      })
      await flushMicrotasks()
      expect(ctx.exportComposable.codeViewContent.value).toBe('<standard rev="2" />')

      // Persistence/settings guards block copy and download even when code view is ready.
      ctx.persistenceOperation.value = 'body-save'
      ctx.exportComposable.copyCodeContent()
      ctx.exportComposable.downloadCodeContent()
      expect(warningSpy).toHaveBeenCalledWith('文档保存或导入完成后再复制')
      expect(warningSpy).toHaveBeenCalledWith('文档保存或导入完成后再下载')
      ctx.persistenceOperation.value = null

      ctx.settingsDirty.value = true
      ctx.exportComposable.copyCodeContent()
      ctx.exportComposable.downloadCodeContent()
      expect(warningSpy).toHaveBeenCalledWith('文件设置有未保存修改，请先保存或重置')
      ctx.settingsDirty.value = false

      // Switching away from xml drops an in-flight xml request even if it later rejects.
      ctx.docRevision.value += 1
      await flushMicrotasks()
      expect(callIndex).toBe(3)
      ctx.exportComposable.codeViewFormat.value = 'json'
      await flushMicrotasks()
      thirdXml.reject(new Error('stale failure'))
      await flushMicrotasks()
      expect(ctx.exportComposable.codeViewError.value).toBe('')

      // Switch to HTML on the valid doc first, then introduce an invalid figure-caption footnote
      // without bumping docRevision yet so the defense-in-depth getFootnoteExportError guard runs.
      ctx.exportComposable.codeViewFormat.value = 'html'
      await flushMicrotasks()
      expect(ctx.exportComposable.codeViewActionDisabled.value).toBe(false)

      ctx.editor.commands.setContent(createDocumentJson('图内脚注正文', [{
        type: 'figure',
        attrs: { nodeId: 'fig-with-footnote' },
        content: [
          { type: 'figureImage', attrs: { nodeId: 'fig-img-1', src: 'data:image/png;base64,iVBORw0KGgo=', alt: '图' } },
          {
            type: 'figureCaption',
            attrs: { nodeId: 'fig-cap-1' },
            content: [
              { type: 'text', text: '图标题' },
              { type: 'footnoteRef', attrs: { nodeId: 'fn-in-figure', content: [{ type: 'text', text: '图内脚注' }] } },
            ],
          },
        ],
      }]))
      ctx.exportComposable.copyCodeContent()
      ctx.exportComposable.downloadCodeContent()
      expect(errorSpy).toHaveBeenCalledTimes(2)
      expect(String(errorSpy.mock.calls[0]![0])).toContain('图中不能插入条文脚注')
      expect(clipboardWrite).not.toHaveBeenCalled()
      expect(downloads).toEqual([])

      // Once docRevision updates, both HTML and XML previews report the error and disable copy/download.
      ctx.docRevision.value += 1
      await flushMicrotasks()
      expect(ctx.exportComposable.codeViewActionDisabled.value).toBe(true)
      expect(ctx.exportComposable.codeViewError.value).toContain('HTML 导出错误')

      ctx.exportComposable.codeViewFormat.value = 'xml'
      await flushMicrotasks()
      expect(ctx.exportComposable.codeViewActionDisabled.value).toBe(true)
      expect(ctx.exportComposable.codeViewError.value).toContain('XML 导出错误')

      // JSON and raw formats bypass footnote print validation.
      for (const fmt of ['json', 'raw'] as const) {
        ctx.exportComposable.codeViewFormat.value = fmt
        await flushMicrotasks()
        expect(ctx.exportComposable.codeViewActionDisabled.value).toBe(false)
        ctx.exportComposable.copyCodeContent()
        ctx.exportComposable.downloadCodeContent()
        await flushMicrotasks()
      }
      expect(clipboardWrite).toHaveBeenCalledTimes(2)
      expect(downloads).toEqual(['导出组合式函数测试.json', '导出组合式函数测试.json'])
    } finally {
      ctx.unmount()
      if (originalClipboard) Object.defineProperty(navigator, 'clipboard', originalClipboard)
      else Reflect.deleteProperty(navigator, 'clipboard')
    }
  })

  it('probes server export capabilities on mount and preserves defaults on failure', async () => {
    const enabledCtx = await mountExport({
      fetchImpl: async () => ({ ok: true, json: async () => ({ htmlToPdf: true }) }),
    })
    try {
      expect(enabledCtx.exportComposable.capabilities.value).toEqual({ htmlToPdf: true })
    } finally {
      enabledCtx.unmount()
    }

    const failedCtx = await mountExport({
      fetchImpl: async () => { throw new Error('network down') },
    })
    try {
      expect(failedCtx.exportComposable.capabilities.value).toEqual({ htmlToPdf: false })
    } finally {
      failedCtx.unmount()
    }
  })
})
