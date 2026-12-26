// @vitest-environment happy-dom
import { createApp, h } from 'vue'
import { createPinia } from 'pinia'
import { IDBFactory } from 'fake-indexeddb'
import ElementPlus from 'element-plus'
import { afterEach, beforeEach, expect, vi } from 'vitest'
import EditorView from './EditorView.vue'
import type { DocumentPersistence } from '@/composables/useDocumentPersistence'
import type { StandardEditorCore } from '@/composables/useStandardEditorCore'

const { get, put, session } = vi.hoisted(() => ({
  get: vi.fn(), put: vi.fn(),
  session: { ref: { documentId: 17, uid: 'stable' }, port: Object.assign(new EventTarget(), { postMessage: vi.fn() }) },
}))
vi.mock('@/api/document', () => ({ documentApi: { get, update: put } }))
vi.mock('@/mcp-embed/handshake', async importOriginal => ({
  ...await importOriginal<typeof import('@/mcp-embed/handshake')>(),
  isEmbedded: () => true, getEmbedSession: () => session,
}))
vi.mock('vue-router', () => ({
  onBeforeRouteLeave: vi.fn(), useRoute: () => ({ params: { id: '17' }, query: {} }), useRouter: () => ({}),
}))
vi.mock('@/components/editor/DocumentSettingsPanel.vue', () => ({ default: { render: () => null } }))
vi.mock('@/components/editor/SlashMenu.vue', () => ({ default: { render: () => null } }))
let persistence: DocumentPersistence
let core: StandardEditorCore
let landscape: (payload: unknown) => void
vi.mock('@/composables/useDocumentPersistence', async importOriginal => {
  const actual = await importOriginal<typeof import('@/composables/useDocumentPersistence')>()
  return { useDocumentPersistence: (...args: Parameters<typeof actual.useDocumentPersistence>) =>
    (persistence = actual.useDocumentPersistence(...args)) }
})
vi.mock('@/composables/useStandardEditorCore', async importOriginal => {
  const actual = await importOriginal<typeof import('@/composables/useStandardEditorCore')>()
  return { useStandardEditorCore: (...args: Parameters<typeof actual.useStandardEditorCore>) => {
    core = actual.useStandardEditorCore(...args)
    return Object.assign(core, {
      onLandscapeDraft(listener: typeof landscape) { landscape = listener; return vi.fn() },
      restoreLandscapeDraft: vi.fn(async (payload: unknown) => { landscape(payload); return true }),
    })
  } }
})

const doc = (revision: number) => ({
  id: 17, uid: 'stable', revision, title: '测试', meta: { titleCn: '测试', standardType: 'national' },
  content: { type: 'doc', content: [
    { type: 'coverPage', content: [{ type: 'paragraph' }] },
    { type: 'foreword', content: [{ type: 'paragraph', content: [{ type: 'text', text: '原文' }] }] },
  ] },
})
let app: ReturnType<typeof createApp> | undefined
function dispose() {
  app?.unmount()
  app = undefined
  document.body.innerHTML = ''
}
async function mount(revision = 7) {
  get.mockResolvedValue({ data: doc(revision) })
  app = createApp({ render: () => h(EditorView) }).use(createPinia()).use(ElementPlus)
  app.mount(document.body.appendChild(document.createElement('div')))
  await vi.waitFor(() => expect(persistence.loading.value).toBe(false))
  expect(persistence.contentReady.value).toBe(true)
}
function edit(text: string) {
  const editor = core.editor.value!
  editor.state.doc.descendants((node, pos) => {
    if (node.isText && node.text?.includes('原文')) editor.commands.insertContentAt(pos, text)
  })
  expect(persistence.dirty.value).toBe(true)
}
beforeEach(() => {
  vi.stubGlobal('EventSource', undefined)
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')))
  vi.stubGlobal('indexedDB', new IDBFactory())
  vi.clearAllMocks()
  put.mockResolvedValue({ data: doc(8) })
})
afterEach(() => { dispose(); vi.unstubAllGlobals(); vi.restoreAllMocks() })


export { mount, dispose, core, persistence, put, session, get, doc, edit, landscape }
