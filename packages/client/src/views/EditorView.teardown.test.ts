// @vitest-environment happy-dom
import { createApp, h, nextTick } from 'vue'
import { createPinia } from 'pinia'
import { IDBFactory } from 'fake-indexeddb'
import ElementPlus from 'element-plus'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { restore } from '@/mcp-embed/drafts'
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

it('recover after abrupt disposal without overwriting a newer server revision', async () => {
  await mount()
  edit('修改')
  persistence.settingsDraft.value!.titleCn = '新标题'
  landscape?.({ table: '未应用' })
  dispose()
  await mount(8)
  expect(document.querySelectorAll('[data-draft-kind]')).toHaveLength(3)
  expect(document.body.textContent).toContain('版本不一致')
  expect(document.querySelector('[data-restore]')).toBeNull()
  expect(core.editor.value!.getText()).not.toContain('修改')
  expect(put).not.toHaveBeenCalled()
})

function flushCard() {
  session.port.dispatchEvent(new MessageEvent('message', { data: { type: 'ses:flush', requestId: 'abc' } }))
}

it('reports storage failure and prevents body or settings writes', async () => {
  vi.stubGlobal('indexedDB', undefined)
  await mount()
  expect(core.editor.value!.isEditable).toBe(false)
  expect(document.body.textContent).toContain('只读')
  expect(await persistence.handleSave()).toBe(false)
  await persistence.handleSettingsSave()
  expect(put).not.toHaveBeenCalled()
})

it('recovers only on request, without automatically submitting a recovered draft', async () => {
  await mount()
  edit('本地稿')
  await vi.waitFor(async () => expect(await restore(session.ref)).toHaveLength(1))
  dispose()
  await mount()
  expect(core.editor.value!.getText()).not.toContain('本地稿')
  document.querySelector<HTMLButtonElement>('[data-restore]')!.click()
  await nextTick()
  expect(core.editor.value!.getText()).toContain('本地稿')
  expect(persistence.dirty.value).toBe(true)
  expect(put).not.toHaveBeenCalled()
  await persistence.handleSave()
  await vi.waitFor(async () => expect(await restore(session.ref)).toHaveLength(0))
})

it('waits for in-flight save, retains newer edits and never saves settings during teardown', async () => {
  await mount()
  edit('先写')
  let finish!: () => void
  put.mockImplementationOnce(() => new Promise(resolve => { finish = () => resolve({ data: doc(8) }) }))
  const saving = persistence.handleSave()
  await vi.waitFor(() => expect(put).toHaveBeenCalledTimes(1))
  edit('再写')
  persistence.settingsDraft.value!.titleCn = '独立草稿'
  flushCard()
  finish()
  await saving
  await vi.waitFor(() => expect(session.port.postMessage).toHaveBeenCalledWith({
    type: 'ses:flushed', requestId: 'abc', result: 'draft',
  }))
  dispose()
  const drafts = await restore(session.ref)
  expect(drafts.map(d => d.kind).sort()).toEqual(['body','settings'])
  expect(JSON.stringify(drafts)).toContain('再写')
  expect(put).toHaveBeenCalledTimes(1)
  expect(put.mock.calls[0]![1]).not.toHaveProperty('meta')
})

it('retains settings typed after a save request started', async () => {
  await mount()
  persistence.settingsDraft.value!.titleCn = '已提交'
  let finish!: () => void
  put.mockImplementationOnce(() => new Promise(resolve => { finish = () => resolve({
    data: { ...doc(8), title: '已提交', meta: { ...doc(8).meta, titleCn: '已提交' } },
  }) }))
  const saving = persistence.handleSettingsSave()
  await vi.waitFor(() => expect(put).toHaveBeenCalledTimes(1))
  persistence.settingsDraft.value!.titleCn = '稍后输入'
  finish()
  await saving
  expect(persistence.settingsDraft.value!.titleCn).toBe('稍后输入')
  expect(persistence.settingsDirty.value).toBe(true)
  await vi.waitFor(async () => expect(await restore(session.ref)).toMatchObject([
    { kind: 'settings', baseRevision: 8, payload: { titleCn: '稍后输入' } },
  ]))
})
