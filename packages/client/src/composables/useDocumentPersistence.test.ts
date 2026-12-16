// @vitest-environment happy-dom
import { createApp, h, nextTick, ref, shallowRef } from 'vue'
import { Editor } from '@tiptap/core'
import { ElMessage } from 'element-plus'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { DocumentMeta } from '@ses/shared'
import type { DocumentData } from '@/api/document'
import { createEditorExtensions } from '@/extensions/editorExtensions'
import {
  useDocumentPersistence,
  type DocumentPersistence,
  type SaveConflictSource,
} from './useDocumentPersistence'

const mocks = vi.hoisted(() => ({
  documentApiUpdate: vi.fn(),
  routerPush: vi.fn(),
  routeGuard: null as null | (() => Promise<boolean> | boolean),
}))

vi.mock('vue-router', () => ({
  onBeforeRouteLeave: (guard: () => Promise<boolean> | boolean) => { mocks.routeGuard = guard },
  useRouter: () => ({ push: mocks.routerPush }),
}))

vi.mock('@/api/document', () => ({
  documentApi: {
    update: mocks.documentApiUpdate,
  },
}))

const baseMeta: DocumentMeta = {
  standardType: 'national',
  standardNo: 'GB/T 00001—2026',
  titleCn: '持久化边界测试',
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

function createDocumentJson(text = '初始正文') {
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
          { type: 'stdParagraph', attrs: { nodeId: 'stable-paragraph' }, content: [{ type: 'text', text: '正文内容' }] },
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
  for (let i = 0; i < 8; i += 1) {
    await Promise.resolve()
    await nextTick()
  }
}

interface MountOptions {
  document?: DocumentData
  importingXml?: boolean
  exportBusy?: boolean
  versionPanelOpen?: boolean
  unavailable?: boolean
}

async function mountPersistence(options: MountOptions = {}) {
  const initialDoc = options.document ?? createDocument()
  const unavailable = ref(options.unavailable ?? false)
  let importingXml = options.importingXml ?? false
  let exportBusy = options.exportBusy ?? false
  let versionPanelOpen = options.versionPanelOpen ?? false

  const store = {
    currentDocument: initialDoc as DocumentData | null,
    isDocumentUnavailable: vi.fn(() => unavailable.value),
    markDocumentUnavailable: vi.fn(() => { unavailable.value = true }),
    fetchDocument: vi.fn(async () => undefined),
    readDocument: vi.fn(async () => store.currentDocument!),
    adoptDocument: vi.fn((doc: DocumentData) => {
      if (!store.currentDocument || doc.revision <= store.currentDocument.revision) return false
      store.currentDocument = doc
      return true
    }),
    adoptRevision: vi.fn(),
    hasPendingUpdates: vi.fn(() => false),
    waitForPendingUpdates: vi.fn(async () => undefined),
    updateDocument: vi.fn(async (_id: number, update: Record<string, unknown>) => {
      const updated = {
        ...store.currentDocument!,
        ...update,
        revision: (store.currentDocument?.revision ?? 0) + 1,
      }
      store.currentDocument = updated
      return updated
    }),
    createDocument: vi.fn(),
    unarchiveDocument: vi.fn(async () => {
      const updated = {
        ...store.currentDocument!,
        archivedAt: null,
        revision: (store.currentDocument?.revision ?? 0) + 1,
      }
      return updated
    }),
  }

  mocks.documentApiUpdate.mockReset().mockResolvedValue({ data: initialDoc })
  mocks.routerPush.mockReset()
  mocks.routeGuard = null
  vi.stubGlobal('EventSource', undefined)

  const editorInstance = new Editor({
    extensions: createEditorExtensions(),
    content: initialDoc.content,
  })
  const editorRef = shallowRef<Editor | undefined>(editorInstance)
  const documentId = ref(initialDoc.id ?? 17)
  let persistence!: DocumentPersistence

  const root = document.createElement('div')
  document.body.append(root)
  const app = createApp({
    setup() {
      persistence = useDocumentPersistence({
        documentId,
        editor: editorRef,
        setSuppressUpdate: () => undefined,
        hasUnappliedLandscapeEdits: () => false,
        isImportingXml: () => importingXml,
        isExportBusy: () => exportBusy,
        isVersionPanelOpen: () => versionPanelOpen,
        store: store as any,
        router: { push: mocks.routerPush },
      })
      return () => h('div')
    },
  })
  app.mount(root)
  await flushMicrotasks()

  let unmounted = false
  return {
    persistence,
    store,
    editor: editorInstance,
    setImportingXml(value: boolean) { importingXml = value },
    setExportBusy(value: boolean) { exportBusy = value },
    setVersionPanelOpen(value: boolean) { versionPanelOpen = value },
    unmount() {
      if (unmounted) return
      unmounted = true
      app.unmount()
      editorInstance.destroy()
      root.remove()
    },
  }
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('useDocumentPersistence', () => {
  it('blocks handleSave and suppresses unmount fallback save while isImportingXml() is true', async () => {
    const ctx = await mountPersistence({ importingXml: true })
    try {
      ctx.persistence.scheduleAutoSave()
      expect(ctx.persistence.dirty.value).toBe(true)

      await expect(ctx.persistence.handleSave()).resolves.toBe(false)
      expect(ctx.store.updateDocument).not.toHaveBeenCalled()

      ctx.unmount()
      expect(mocks.documentApiUpdate).not.toHaveBeenCalled()
    } finally {
      ctx.unmount()
    }

    const fallbackCtx = await mountPersistence({ importingXml: false })
    try {
      fallbackCtx.persistence.scheduleAutoSave()
      expect(fallbackCtx.persistence.dirty.value).toBe(true)

      fallbackCtx.unmount()
      expect(mocks.documentApiUpdate).toHaveBeenCalledOnce()
      expect(mocks.documentApiUpdate).toHaveBeenCalledWith(
        17,
        expect.objectContaining({ baseRevision: 3 }),
      )
    } finally {
      fallbackCtx.unmount()
    }
  })

  it('blocks handleUnarchive while isExportBusy() is true and resumes once export finishes', async () => {
    const archivedDoc = createDocument({ archivedAt: '2026-10-02T08:00:00.000Z' })
    const ctx = await mountPersistence({ document: archivedDoc, exportBusy: true })
    vi.spyOn(ElMessage, 'info').mockImplementation(() => undefined as any)
    try {
      expect(ctx.persistence.isArchived.value).toBe(true)
      await ctx.persistence.handleUnarchive()
      expect(ctx.store.unarchiveDocument).not.toHaveBeenCalled()

      ctx.setExportBusy(false)
      await ctx.persistence.handleUnarchive()
      expect(ctx.store.unarchiveDocument).toHaveBeenCalledOnce()
      expect(ctx.store.unarchiveDocument).toHaveBeenCalledWith(17, false)
    } finally {
      ctx.unmount()
    }
  })

  it('computes conflictDetail by SaveConflictSource, settingsDirty, and ExternalCause', async () => {
    const ctx = await mountPersistence()
    try {
      const cases: Array<{ source: SaveConflictSource; settingsDirty?: boolean; expected: string }> = [
        { source: 'body-save', expected: '' },
        { source: 'settings-save', expected: '文件设置的修改也尚未保存，草稿仍保留在「文件设置」中。' },
        { source: 'xml-import', expected: '本次 XML 导入未生效，编辑器内容保持不变。' },
        { source: 'version-save', expected: '版本快照已保存，但当前编辑内容没有写入文档。' },
        { source: 'external', settingsDirty: false, expected: '' },
        { source: 'external', settingsDirty: true, expected: '文件设置的修改也尚未保存，草稿仍保留在「文件设置」中。' },
      ]

      for (const testCase of cases) {
        ctx.persistence.hydrateSettingsDraft(ctx.store.currentDocument)
        if (testCase.settingsDirty) {
          ctx.persistence.settingsDraft.value!.titleCn = '已修改的标题'
        }
        ctx.persistence.saveConflict.value = { source: testCase.source }
        expect(ctx.persistence.conflictDetail.value).toBe(testCase.expected)
      }

      ctx.persistence.saveConflict.value = {
        source: 'xml-import',
        cause: { kind: 'ai', client: 'Claude' },
      }
      expect(ctx.persistence.conflictDetail.value).toBe(
        'AI（Claude）在你编辑期间修改了这份文档。本次 XML 导入未生效，编辑器内容保持不变。',
      )

      ctx.persistence.saveConflict.value = {
        source: 'settings-save',
        cause: { kind: 'ai' },
      }
      expect(ctx.persistence.conflictDetail.value).toBe(
        'AI 在你编辑期间修改了这份文档。文件设置的修改也尚未保存，草稿仍保留在「文件设置」中。',
      )

      ctx.persistence.hydrateSettingsDraft(ctx.store.currentDocument)
      ctx.persistence.settingsDraft.value!.titleCn = '外部冲突草稿'
      ctx.persistence.saveConflict.value = {
        source: 'external',
        cause: { kind: 'other' },
      }
      expect(ctx.persistence.conflictDetail.value).toBe(
        '这份文档在你编辑期间被其他地方修改。文件设置的修改也尚未保存，草稿仍保留在「文件设置」中。',
      )
    } finally {
      ctx.unmount()
    }
  })

  it('derives writeLocked from archive flags and isArchived from archiveTime', async () => {
    const ctx = await mountPersistence()
    try {
      expect(ctx.persistence.isArchived.value).toBe(false)
      expect(ctx.persistence.writeLocked.value).toBe(false)

      ctx.persistence.archiveTime.value = '2026-10-02T08:00:00.000Z'
      expect(ctx.persistence.isArchived.value).toBe(true)
      expect(ctx.persistence.writeLocked.value).toBe(true)
      ctx.persistence.archiveTime.value = null
      expect(ctx.persistence.isArchived.value).toBe(false)
      expect(ctx.persistence.writeLocked.value).toBe(false)

      ctx.persistence.parkedArchiveDraft.value = true
      expect(ctx.persistence.isArchived.value).toBe(false)
      expect(ctx.persistence.writeLocked.value).toBe(true)
      ctx.persistence.parkedArchiveDraft.value = false

      ctx.persistence.archiving.value = true
      expect(ctx.persistence.isArchived.value).toBe(false)
      expect(ctx.persistence.writeLocked.value).toBe(true)
      ctx.persistence.archiving.value = false

      ctx.persistence.pendingArchiveRead.value = true
      expect(ctx.persistence.isArchived.value).toBe(false)
      expect(ctx.persistence.writeLocked.value).toBe(true)
      ctx.persistence.pendingArchiveRead.value = false
      expect(ctx.persistence.writeLocked.value).toBe(false)
    } finally {
      ctx.unmount()
    }
  })
})
