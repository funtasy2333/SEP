// @vitest-environment happy-dom
import { createApp, h, nextTick } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import ElementPlus, { ElMessage, ElMessageBox } from 'element-plus'
import { afterEach, describe, expect, it, vi } from 'vitest'
import * as handshake from '@/mcp-embed/handshake'
import * as drafts from '@/mcp-embed/drafts'
import type { Changes } from '@ses/shared'
import EditorView from './EditorView.vue'
import { useDocumentStore } from '@/stores/document'

/**
 * 编辑器感知外部修改（WP9.2d）：用真实的 pinia store 和模拟的服务端（documentApi + EventSource），
 * 验证自动载入、冲突、保存竞态、重连比较与清理。
 */

const mocks = vi.hoisted(() => ({
  api: {
    list: vi.fn(),
    get: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
    archive: vi.fn(),
    unarchive: vi.fn(),
  },
  versionApi: {
    listByDocument: vi.fn(),
    get: vi.fn(),
    create: vi.fn(),
  },
  editor: null as any,
  editorOptions: null as any,
  routeGuard: null as null | (() => Promise<boolean> | boolean),
  routerPush: vi.fn(),
}))

vi.mock('@/api/document', () => ({ documentApi: mocks.api }))
vi.mock('@/api/version', () => ({ versionApi: mocks.versionApi }))
vi.mock('vue-router', () => ({
  onBeforeRouteLeave: (guard: () => Promise<boolean> | boolean) => { mocks.routeGuard = guard },
  useRoute: () => ({ params: { id: '17' }, query: {} }),
  useRouter: () => ({ push: mocks.routerPush }),
}))
vi.mock('@tiptap/vue-3', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@tiptap/vue-3')>()
  const vue = await import('vue')
  const ProductionEditor = actual.Editor
  return {
    ...actual,
    useEditor: (options: any) => {
      mocks.editorOptions = options
      mocks.editor = new ProductionEditor(options)
      return vue.shallowRef(mocks.editor)
    },
  }
})
vi.mock('@/components/editor/EditorContent.vue', () => ({ default: { render: () => null } }))
vi.mock('@/components/editor/DocumentOutline.vue', () => ({ default: { render: () => null } }))
vi.mock('@/components/editor/SlashMenu.vue', () => ({ default: { render: () => null } }))
vi.mock('@/components/editor/DocumentSettingsPanel.vue', async () => {
  const vue = await import('vue')
  return {
    default: {
      props: ['draft', 'dirty', 'saving', 'saveError'],
      emits: ['save', 'reset'],
      setup(props: any, { emit }: any) {
        return () => vue.h('div', [
          vue.h('input', {
            'data-testid': 'settings-title',
            value: props.draft.titleCn,
            onInput: (event: Event) => { props.draft.titleCn = (event.target as HTMLInputElement).value },
          }),
          vue.h('button', { 'data-testid': 'settings-save', onClick: () => emit('save') }, '保存设置'),
        ])
      },
    },
  }
})
vi.mock('@/components/version/VersionPanel.vue', async () => {
  const vue = await import('vue')
  return { default: { setup: () => () => vue.h('div', { 'data-testid': 'version-panel' }) } }
})

// ---------- 模拟 EventSource ----------
class FakeEventSource {
  static instances: FakeEventSource[] = []
  readyState = 0
  closeCalls = 0
  private listeners = new Map<string, Array<(event: any) => void>>()
  readonly url: string

  constructor(url: string) {
    this.url = url
    FakeEventSource.instances.push(this)
  }
  addEventListener(type: string, listener: (event: any) => void) {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener])
  }
  close() {
    this.closeCalls += 1
    this.readyState = 2
  }
  private emit(type: string, event: unknown = {}) {
    for (const listener of this.listeners.get(type) ?? []) listener(event)
  }
  open() {
    this.readyState = 1
    this.emit('open')
  }
  push(revision: number, source: 'human' | 'ai' | 'system', client?: string, lifecycle?: 'deleted' | 'restored' | 'archived' | 'unarchived', changes?: Changes) {
    this.emit('document-changed', {
      data: JSON.stringify({ ...changes, documentId: 17, revision, source, ...(client ? { client } : {}), ...(lifecycle ? { lifecycle } : {}), at: '2026-10-13T00:00:00.000Z' }),
    })
  }
}
const sse = () => FakeEventSource.instances[FakeEventSource.instances.length - 1]!

// ---------- 模拟服务端文档 ----------
const baseMeta = {
  standardType: 'national',
  standardNo: 'GB/T 00001—2026',
  titleCn: '外部修改回归',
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

function documentJson(text: string) {
  return {
    type: 'doc',
    attrs: {},
    content: [{
      type: 'coverPage',
      attrs: { nodeId: 'stable-cover', standardType: 'national', titleCn: baseMeta.titleCn },
      content: [{ type: 'paragraph', attrs: { nodeId: 'stable-cover-p' } }],
    }, {
      type: 'foreword',
      attrs: { nodeId: 'stable-foreword' },
      content: [{
        type: 'paragraph',
        attrs: { nodeId: 'stable-foreword-p' },
        content: [{ type: 'text', text }],
      }],
    }],
  }
}

function serverDocument(revision: number, text = '服务端原文', titleCn = baseMeta.titleCn) {
  return {
    id: 17,
    title: titleCn,
    meta: { ...baseMeta, titleCn },
    stage: 'working_draft',
    content: documentJson(text) as Record<string, unknown>,
    revision,
    updatedAt: '',
  }
}

function docWithLandscapeTable(cellText: string) {
  return {
    type: 'doc',
    attrs: {},
    content: [{
      type: 'coverPage',
      attrs: { nodeId: 'stable-cover', standardType: 'national', titleCn: baseMeta.titleCn },
      content: [{ type: 'paragraph', attrs: { nodeId: 'stable-cover-p' } }],
    }, {
      type: 'chapter',
      attrs: { nodeId: 'stable-ch' },
      content: [
        { type: 'chapterTitle', attrs: { nodeId: 'stable-ch-t' }, content: [{ type: 'text', text: '技术要求' }] },
        {
          type: 'stdTable',
          attrs: { nodeId: 'stable-land-tbl', orientation: 'landscape' },
          content: [
            { type: 'tableCaption', content: [{ type: 'text', text: '横表题' }] },
            {
              type: 'table',
              content: [{
                type: 'tableRow',
                attrs: { nodeId: 'stable-row-1' },
                content: [{
                  type: 'tableCell',
                  attrs: { nodeId: 'stable-cell-1' },
                  content: [{ type: 'paragraph', attrs: { nodeId: 'stable-cell-p-1' }, content: [{ type: 'text', text: cellText }] }],
                }],
              }],
            },
          ],
        },
      ],
    }, {
      type: 'paragraph',
      attrs: { nodeId: 'stable-tail-p' },
    }],
  }
}

async function openLandscapeDialog() {
  window.dispatchEvent(new CustomEvent('ses:expand-landscape-table', { detail: { nodeId: 'stable-land-tbl' } }))
  await settle()
  document.querySelectorAll('.el-overlay, .el-overlay-dialog, .el-dialog').forEach((el) => {
    el.dispatchEvent(new Event('transitionend'))
  })
  await settle()
}

const server = { doc: serverDocument(4) }

/** 服务端上有人写入（AI 或其他地方），revision 加 1，返回新 revision */
function serverWrites(text: string, titleCn?: string) {
  server.doc = serverDocument(server.doc.revision + 1, text, titleCn ?? server.doc.meta.titleCn)
  return server.doc.revision
}

function conflictError() {
  return Object.assign(new Error('Request failed with status code 409'), {
    response: { status: 409, data: { statusCode: 409, message: '文档已被修改', revision: server.doc.revision } },
  })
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

async function flushMicrotasks() {
  for (let i = 0; i < 12; i += 1) {
    await Promise.resolve()
    await nextTick()
  }
}

async function settle() {
  await flushMicrotasks()
  if (vi.isFakeTimers()) await vi.advanceTimersByTimeAsync(100)
  await flushMicrotasks()
}

async function mountEditor(initialDoc: ReturnType<typeof serverDocument> & { archivedAt?: string | null } = serverDocument(4)) {
  FakeEventSource.instances = []
  vi.stubGlobal('EventSource', FakeEventSource)
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ htmlToPdf: true }) }))
  server.doc = initialDoc
  for (const fn of Object.values(mocks.api)) fn.mockReset()
  for (const fn of Object.values(mocks.versionApi)) fn.mockReset()
  mocks.api.get.mockImplementation(async () => ({ data: structuredClone(server.doc) }))
  mocks.versionApi.listByDocument.mockResolvedValue({ data: [] })
  mocks.routerPush.mockReset()
  mocks.routeGuard = null
  mocks.editor = null
  mocks.editorOptions = null

  const pinia = createPinia()
  setActivePinia(pinia)
  const root = document.createElement('div')
  document.body.append(root)
  const app = createApp({ render: () => h(EditorView) })
  app.use(pinia).use(ElementPlus).mount(root)
  await flushMicrotasks()
  expect(FakeEventSource.instances).toHaveLength(1)
  // 初次加载读过一次文档；之后的 get 才是外部修改引起的。
  mocks.api.get.mockClear()
  const store = useDocumentStore()
  return {
    root,
    editor: mocks.editor,
    store,
    source: sse(),
    unmount() {
      app.unmount()
      root.remove()
    },
  }
}

type View = Awaited<ReturnType<typeof mountEditor>>

const banner = (view: View) => view.root.querySelector<HTMLElement>('[aria-label="保存冲突提示"]')
const pill = (view: View) => view.root.querySelector('.ses-save-pill')?.textContent ?? ''
const bodyDirtyMark = (view: View) => view.root.querySelector('[aria-label="正文有未保存修改"]')
const conflictDialog = () => document.body.querySelector<HTMLElement>('.ses-conflict-dlg')
const conflictDialogOpen = () => {
  const overlay = conflictDialog()?.closest<HTMLElement>('.el-overlay')
  return Boolean(overlay) && overlay!.style.display !== 'none'
}
function clickButton(container: ParentNode, label: string) {
  const button = [...container.querySelectorAll<HTMLButtonElement>('button')]
    .find((candidate) => candidate.textContent?.trim() === label)
  if (!button) throw new Error(`找不到按钮：${label}`)
  button.click()
}
function foreword(editor: any): string {
  return editor.getJSON().content.find((node: any) => node.type === 'foreword').content[0].content?.[0]?.text ?? ''
}
function typeIntoSettings(view: View, value: string) {
  const input = view.root.querySelector<HTMLInputElement>('[data-testid="settings-title"]')!
  input.value = value
  input.dispatchEvent(new Event('input', { bubbles: true }))
}
const settingsTitle = (view: View) => view.root.querySelector<HTMLInputElement>('[data-testid="settings-title"]')!.value

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  document.body.innerHTML = ''
})

function documentWithLegacyFormula() {
  const document = serverDocument(4)
  const content = document.content as any
  content.content.push({
    type: 'chapter', attrs: { nodeId: 'legacy-chapter' }, content: [
      { type: 'chapterTitle', content: [{ type: 'text', text: '公式' }] },
      { type: 'formula', attrs: { nodeId: 'legacy-formula' }, content: [
        { type: 'formulaContent', content: [{ type: 'text', text: 'A=vt' }] },
        { type: 'formulaDescription', content: [{ type: 'text', text: '式中：A——面积；v——流速。' }] },
      ] },
    ],
  })
  return document
}

async function openLegacyConversion(view: View) {
  let formulaPos = -1
  view.editor.state.doc.descendants((node: any, pos: number) => { if (node.attrs.nodeId === 'legacy-formula') formulaPos = pos })
  expect(formulaPos).toBeGreaterThanOrEqual(0)
  view.editor.commands.setTextSelection(formulaPos + 2)
  await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
  await settle()
  clickButton(view.root, '添加式中')
  await settle()
  const confirm = document.querySelector<HTMLButtonElement>('.where-conv-confirm')
  expect(confirm).not.toBeNull()
  return confirm!
}

it('converts legacy where descriptions while editing is enabled', async () => {
  const view = await mountEditor(documentWithLegacyFormula())
  try {
    const confirm = await openLegacyConversion(view)
    confirm.click()
    await settle()
    expect(JSON.stringify(view.editor.getJSON())).toContain('"type":"whereList"')
  } finally { view.unmount() }
})

it('remote archive blocks a conversion already awaiting confirmation', async () => {
  const initial = documentWithLegacyFormula()
  const view = await mountEditor(initial)
  try {
    const confirm = await openLegacyConversion(view)
    const before = JSON.stringify(view.editor.getJSON())
    server.doc = { ...initial, content: structuredClone(view.editor.getJSON()), revision: 5, archivedAt: '2026-12-04T00:00:00Z' } as any
    view.source.push(5, 'human', undefined, 'archived')
    await settle()
    expect(view.editor.isEditable).toBe(false)
    expect(confirm.disabled).toBe(true)
    confirm.click()
    await settle()
    expect(JSON.stringify(view.editor.getJSON())).toBe(before)
    expect(view.store.currentDocument?.revision).toBe(5)
    expect(mocks.api.update).not.toHaveBeenCalled()

    mocks.api.unarchive.mockResolvedValue({ data: { ...server.doc, revision: 6, archivedAt: null } })
    clickButton(view.root, '取消归档并编辑')
    await settle()
    expect(view.editor.isEditable).toBe(true)
    confirm.click()
    await settle()
    expect(JSON.stringify(view.editor.getJSON())).toBe(before)
    expect(view.store.currentDocument?.revision).toBe(6)
    expect(mocks.api.update).not.toHaveBeenCalled()
  } finally { view.unmount() }
})

function documentWithToolbarParagraph() {
  const initial = serverDocument(4)
  const content = initial.content as any
  content.content.push({ type: 'chapter', attrs: { nodeId: 'toolbar-chapter' }, content: [
    { type: 'chapterTitle', content: [{ type: 'text', text: '测试章' }] },
    { type: 'stdParagraph', attrs: { nodeId: 'toolbar-p' }, content: [{ type: 'text', text: '原有正文' }] },
  ] })
  return initial
}

async function openClauseDropdown(view: View) {
  let pos = -1
  view.editor.state.doc.descendants((node: any, at: number) => { if (node.attrs.nodeId === 'toolbar-p') pos = at })
  expect(pos).toBeGreaterThanOrEqual(0)
  view.editor.commands.setTextSelection(pos + 1)
  await settle()
  view.root.querySelector<HTMLButtonElement>('button[title="将当前段落或条标题设为所选层级的条"]')!.click()
  await settle()
  const item = [...document.querySelectorAll<HTMLElement>('.el-dropdown-menu__item')].find(el => el.textContent?.trim() === '一级条')
  expect(item).toBeTruthy()
  return item!
}

it('converts a paragraph from the clause menu while editing', async () => {
  const view = await mountEditor(documentWithToolbarParagraph())
  try {
    const item = await openClauseDropdown(view)
    item.click()
    await settle()
    expect(JSON.stringify(view.editor.getJSON())).toContain('"type":"clause"')
  } finally { view.unmount() }
})

it('an open clause menu cannot mutate after a remote archive', async () => {
  const initial = documentWithToolbarParagraph()
  const view = await mountEditor(initial)
  try {
    const item = await openClauseDropdown(view)
    const before = JSON.stringify(view.editor.getJSON())
    server.doc = { ...initial, content: structuredClone(view.editor.getJSON()), revision: 5, archivedAt: '2026-12-04T00:00:00Z' } as any
    view.source.push(5, 'human', undefined, 'archived')
    await settle()
    expect(view.editor.isEditable).toBe(false)
    item.click()
    await settle()
    expect(JSON.stringify(view.editor.getJSON())).toBe(before)
    expect(view.store.currentDocument?.revision).toBe(5)
    expect(mocks.api.update).not.toHaveBeenCalled()
  } finally { view.unmount() }
})

it('opens archived documents read only and can unarchive to resume editing', async () => {
  const initial = { ...serverDocument(4), archivedAt: '2026-01-01T00:00:00Z' }
  const view = await mountEditor(initial)
  expect(view.editor.isEditable).toBe(false)
  expect(view.root.textContent).toContain('已归档 · 只读')
  mocks.api.unarchive.mockResolvedValue({ data: { ...initial, archivedAt: null, revision: 5 } })
  const action = [...view.root.querySelectorAll('button')].find(b => b.textContent?.includes('取消归档并编辑'))!
  action.click()
  await settle()
  expect(view.editor.isEditable).toBe(true)
  view.unmount()
})

it('does not render an archive button in the editor header', async () => {
  const view = await mountEditor()
  try {
    expect([...view.root.querySelectorAll('button')].find(b => b.textContent?.trim() === '归档')).toBeUndefined()
  } finally { view.unmount() }
})

it('loads the authoritative archive response before advancing revision when an earlier save event is missing', async () => {
  const view = await mountEditor()
  try {
    const latest = { ...serverDocument(6, '另一页面的新正文', '另一页面的新标题'), archivedAt: '2026-01-01T00:00:00Z' }
    server.doc = latest as any
    view.source.push(6, 'human', undefined, 'archived')
    await settle()
    expect(view.store.currentDocument?.revision).toBe(6)
    expect(foreword(view.editor)).toBe('另一页面的新正文')
    expect(view.root.textContent).toContain('另一页面的新标题')
    expect(view.editor.isEditable).toBe(false)
  } finally { view.unmount() }
})

it('loads the authoritative unarchive response before allowing a subsequent save', async () => {
  const initial = { ...serverDocument(4), archivedAt: '2026-01-01T00:00:00Z' }
  const view = await mountEditor(initial)
  try {
    const latest = { ...serverDocument(7, '归档前的远端正文', '远端设置'), archivedAt: null }
    mocks.api.unarchive.mockResolvedValue({ data: latest })
    const button = [...view.root.querySelectorAll('button')].find(b => b.textContent?.includes('取消归档并编辑'))!
    button.click()
    await settle()
    expect(foreword(view.editor)).toBe('归档前的远端正文')
    expect(view.store.currentDocument?.revision).toBe(7)
    view.source.push(6, 'human')
    await settle()
    expect(view.editor.isEditable).toBe(true)
    vi.useFakeTimers()
    view.editor.commands.insertContent('后续编辑')
    mocks.api.update.mockImplementation(async (_id, payload) => ({ data: { ...latest, revision: 8, content: payload.content } }))
    await vi.advanceTimersByTimeAsync(3000)
    await flushMicrotasks()
    expect(JSON.stringify(mocks.api.update.mock.calls[0]![1].content).replace('后续编辑', '')).toContain('归档前的远端正文')
    expect(mocks.api.update.mock.calls[0]![1].baseRevision).toBe(7)
  } finally { view.unmount() }
})

it('keeps the editor locked and revision unchanged if an unarchive response cannot be installed', async () => {
  const view = await mountEditor({ ...serverDocument(4), archivedAt: '2026-01-01T00:00:00Z' })
  try {
    mocks.api.unarchive.mockResolvedValue({ data: { ...serverDocument(5), content: { type: 'invalid-node' }, archivedAt: null } })
    ;[...view.root.querySelectorAll('button')].find(b => b.textContent?.includes('取消归档并编辑'))!.click()
    await settle()
    expect(view.store.currentDocument?.revision).toBe(4)
    expect(view.editor.isEditable).toBe(false)
    expect(banner(view)).not.toBeNull()
  } finally { view.unmount() }
})

it('does not unlock a remote unarchive whose content fails schema validation', async () => {
  const view = await mountEditor({ ...serverDocument(4), archivedAt: '2026-01-01T00:00:00Z' })
  try {
    server.doc = { ...serverDocument(5), content: { type: 'invalid-node' }, archivedAt: null } as any
    view.source.push(5, 'human', undefined, 'unarchived')
    await settle()
    expect(view.store.currentDocument?.revision).toBe(4)
    expect(view.editor.isEditable).toBe(false)
  } finally { view.unmount() }
})

it('unarchive preserves a parked draft and does not adopt a newer revision', async () => {
  const view = await mountEditor()
  try {
    view.editor.commands.insertContent('本地草稿')
    const archived = { ...serverDocument(5, '远端定稿'), archivedAt: '2026-01-01T00:00:00Z' }
    server.doc = archived as any
    view.source.push(5, 'human', undefined, 'archived')
    await settle()
    expect(banner(view)).not.toBeNull()
    mocks.api.unarchive.mockResolvedValue({ data: { ...archived, revision: 6, archivedAt: null } })
    ;[...view.root.querySelectorAll('button')].find(b => b.textContent?.includes('取消归档并编辑'))!.click()
    await settle()
    expect(foreword(view.editor)).toContain('本地草稿')
    expect(view.store.currentDocument?.revision).toBe(4)
    expect(view.editor.isEditable).toBe(false)
    expect(mocks.api.update).not.toHaveBeenCalled()
  } finally { view.unmount() }
})

it('does not expose stale content after a remote archive response fails validation', async () => {
  const view = await mountEditor()
  try {
    server.doc = { ...serverDocument(5), content: { type: 'invalid-node' }, archivedAt: '2026-01-01T00:00:00Z' } as any
    view.source.push(5, 'human', undefined, 'archived')
    await settle()
    expect(view.store.currentDocument?.revision).toBe(4)
    expect(view.editor.isEditable).toBe(false)
    expect(banner(view)).not.toBeNull()
    expect(view.root.querySelector<HTMLButtonElement>('button[title^="查看文档源码"]')?.disabled).toBe(true)
  } finally { view.unmount() }
})

it('does not treat invalid remote archive content as a readable committed snapshot when a draft exists', async () => {
  const view = await mountEditor()
  try {
    view.editor.commands.insertContent('保留草稿')
    server.doc = { ...serverDocument(5), content: { type: 'invalid-node' }, archivedAt: '2026-01-01T00:00:00Z' } as any
    view.source.push(5, 'human', undefined, 'archived')
    await settle()
    expect(foreword(view.editor)).toContain('保留草稿')
    expect(view.root.querySelector<HTMLButtonElement>('button[title^="查看文档源码"]')?.disabled).toBe(true)
    expect(banner(view)).not.toBeNull()
  } finally { view.unmount() }
})

it('does not expose an invalid committed snapshot after an archived save conflict', async () => {
  const view = await mountEditor()
  try {
    vi.useFakeTimers()
    server.doc = { ...serverDocument(5), content: { type: 'invalid-node' }, archivedAt: '2026-01-01T00:00:00Z' } as any
    mocks.api.update.mockRejectedValue({ response: { status: 409, data: { code: 'document-archived' } } })
    view.editor.commands.insertContent('保留草稿')
    await vi.advanceTimersByTimeAsync(3000)
    await flushMicrotasks()
    expect(view.editor.isEditable).toBe(false)
    expect(view.root.querySelector<HTMLButtonElement>('button[title^="查看文档源码"]')?.disabled).toBe(true)
  } finally { view.unmount() }
})

it('disables source, export and validation while an unarchive response is pending', async () => {
  const view = await mountEditor({ ...serverDocument(4), archivedAt: '2026-01-01T00:00:00Z' })
  try {
    const pending = deferred<{ data: unknown }>()
    mocks.api.unarchive.mockReturnValue(pending.promise as never)
    ;[...view.root.querySelectorAll('button')].find(b => b.textContent?.includes('取消归档并编辑'))!.click()
    await flushMicrotasks()
    expect(view.root.querySelector<HTMLButtonElement>('[aria-label="导出"]')?.disabled).toBe(true)
    expect(view.root.querySelector<HTMLButtonElement>('button[title^="查看文档源码"]')?.disabled).toBe(true)
    expect(view.root.querySelector<HTMLButtonElement>('[data-testid="editor-validation-run"]')?.disabled).toBe(true)
    pending.resolve({ data: { ...serverDocument(5), archivedAt: null } })
    await settle()
    expect(view.editor.isEditable).toBe(true)
    expect(view.root.querySelector<HTMLButtonElement>('[aria-label="导出"]')?.disabled).toBe(false)
    expect(view.root.querySelector<HTMLButtonElement>('button[title^="查看文档源码"]')?.disabled).toBe(false)
  } finally { view.unmount() }
})

it('handles its own unarchive event before the transition response without deadlocking', async () => {
  const view = await mountEditor({ ...serverDocument(4), archivedAt: '2026-01-01T00:00:00Z' })
  try {
    const latest = { ...serverDocument(5, '服务端提交正文'), archivedAt: null }
    mocks.api.unarchive.mockImplementation(async () => {
      server.doc = latest as any
      view.source.push(5, 'human', undefined, 'unarchived')
      return { data: latest }
    })
    ;[...view.root.querySelectorAll('button')].find(b => b.textContent?.includes('取消归档并编辑'))!.click()
    await settle()
    expect(view.store.currentDocument?.revision).toBe(5)
    expect(foreword(view.editor)).toBe('服务端提交正文')
    expect(view.editor.isEditable).toBe(true)
  } finally { view.unmount() }
})

it('remote archive immediately locks and preserves an unsaved draft', async () => {
  const view = await mountEditor()
  view.editor.commands.insertContent('本地草稿')
  await flushMicrotasks()
  server.doc = { ...server.doc, revision: 5, archivedAt: '2026-01-01T00:00:00Z' } as any
  view.source.push(5, 'human', undefined, 'archived')
  expect(view.editor.isEditable).toBe(false)
  await settle()
  expect(view.editor.getText()).toContain('本地草稿')
  expect(banner(view)).not.toBeNull()
  expect(mocks.api.update).not.toHaveBeenCalled()
  view.unmount()
})

describe('无未保存修改：自动载入', () => {
  it('删除事件冻结干净编辑器时不把程序性冻结标成正文修改', async () => {
    const view = await mountEditor()
    const confirm = vi.spyOn(ElMessageBox, 'confirm')
    try {
      const localRevision = view.store.currentDocument!.revision
      view.source.push(localRevision + 1, 'human', undefined, 'deleted')
      await settle()

      expect(view.editor.isEditable).toBe(false)
      expect(view.store.currentDocument?.revision).toBe(localRevision)
      expect(bodyDirtyMark(view)).toBeNull()
      expect(await mocks.routeGuard?.()).toBe(true)
      expect(confirm).not.toHaveBeenCalled()
    } finally {
      view.unmount()
    }
  })

  it('删除事件保留本地正文草稿、冻结编辑器并停止后续自动保存与卸载兜底写入', async () => {
    const view = await mountEditor()
    try {
      vi.useFakeTimers()
      view.editor.commands.insertContent('未保存草稿')
      const localRevision = view.store.currentDocument!.revision
      view.source.push(localRevision + 1, 'human', undefined, 'deleted')
      await settle()

      expect(view.root.querySelector('[aria-label="文档已不可用"]')?.textContent).toContain('已移入回收站')
      expect(foreword(view.editor)).toContain('未保存草稿')
      expect(view.editor.isEditable).toBe(false)
      expect(view.root.querySelector('.ed-toolbar')?.hasAttribute('inert')).toBe(true)
      expect(view.root.querySelector('.settings-host')?.hasAttribute('inert')).toBe(true)
      expect(view.store.currentDocument?.revision).toBe(localRevision)

      // An already-open asynchronous menu can still dispatch a command. Keep that new local text dirty,
      // but do not schedule a write while the document is unavailable.
      view.editor.commands.insertContent('异步菜单草稿')
      await flushMicrotasks()
      expect(foreword(view.editor)).toContain('异步菜单草稿')
      expect(bodyDirtyMark(view)).not.toBeNull()

      await vi.advanceTimersByTimeAsync(30_000)
      const shortcut = new KeyboardEvent('keydown', { key: 's', ctrlKey: true, bubbles: true, cancelable: true })
      view.editor.view.dom.dispatchEvent(shortcut)
      await flushMicrotasks()
      expect(mocks.api.update).not.toHaveBeenCalled()
      view.unmount()
      expect(mocks.api.update).not.toHaveBeenCalled()
    } finally {
      if (view.root.isConnected) view.unmount()
    }
  })

  it('变更读取返回 404 时进入不可用状态，不前移 revision', async () => {
    const view = await mountEditor()
    try {
      const notFound = Object.assign(new Error('missing'), { response: { status: 404 } })
      mocks.api.get.mockRejectedValueOnce(notFound)
      view.source.push(5, 'human')
      await settle()
      expect(view.root.querySelector('[aria-label="文档已不可用"]')?.textContent).toContain('已移入回收站')
      expect(view.store.currentDocument?.revision).toBe(4)
      expect(foreword(view.editor)).toBe('服务端原文')
      expect(view.source.closeCalls).toBeGreaterThan(0)
    } finally {
      view.unmount()
    }
  })

  const located = { changedNodeIds: ['stable-foreword-p'], versionId: 123 }
  const highlighted = (view: View) => Array.from(
    view.editor.view.dom.querySelectorAll('.ses-ai-change') as NodeListOf<HTMLElement>,
    element => element.dataset.nodeId,
  )

  it('only highlight the exact applied AI revision', async () => {
    const view = await mountEditor(serverDocument(7))
    const info = vi.spyOn(ElMessage, 'info')
    try {
      vi.useFakeTimers()
      view.editor.commands.setTextSelection(7)
      const selection = view.editor.state.selection.toJSON()
      view.source.push(serverWrites('精确匹配'), 'ai', 'ses', undefined, { ...located, deletedNodeIds: ['old'] })
      await flushMicrotasks()
      expect(view.store.currentDocument?.revision).toBe(8)
      expect(highlighted(view)).toEqual(['stable-foreword-p'])
      expect(view.editor.state.selection.toJSON()).toEqual(selection)
      expect(view.editor.can().undo()).toBe(false)
      vi.advanceTimersByTime(3000)
      expect(highlighted(view)).toEqual([])
      expect(mocks.api.update).not.toHaveBeenCalled()

      view.source.push(9, 'ai', 'ses', undefined, located)
      server.doc = serverDocument(10, '读取时已经跳版')
      await settle()
      expect(view.store.currentDocument?.revision).toBe(10)
      expect(highlighted(view)).toEqual([])
      expect(info).toHaveBeenLastCalledWith(expect.objectContaining({ message: '文档已在其他地方更新，已载入最新内容' }))
    } finally { view.unmount() }
  })

  it('内嵌卡片替换节点只高亮新 ID，纯删除仅提示', async () => {
    const uid = 'card-document'
    const port = { addEventListener: vi.fn(), removeEventListener: vi.fn(), postMessage: vi.fn() } as unknown as MessagePort
    vi.spyOn(handshake, 'isEmbedded').mockReturnValue(true)
    vi.spyOn(handshake, 'getEmbedSession').mockReturnValue({ ref: { documentId: 17, uid }, port })
    vi.spyOn(drafts, 'probeDraftStorage').mockResolvedValue()
    vi.spyOn(drafts, 'restore').mockResolvedValue([])
    const view = await mountEditor(Object.assign(serverDocument(4), { uid }))
    const info = vi.spyOn(ElMessage, 'info')
    try {
      expect(view.root.querySelector('.is-embedded')).not.toBeNull()
      const content = documentJson('替换后的节点')
      content.content[1]!.content[0]!.attrs.nodeId = 'new-paragraph'
      server.doc = Object.assign(serverDocument(5), { uid, content })
      view.source.push(5, 'ai', 'ses', undefined, {
        changedNodeIds: ['new-paragraph'], deletedNodeIds: ['stable-foreword-p'],
      })
      await settle()
      expect(highlighted(view)).toEqual(['new-paragraph'])

      content.content.pop()
      server.doc = { ...server.doc, revision: 6 }
      view.source.push(6, 'ai', 'ses', undefined, { deletedNodeIds: ['stable-foreword', 'new-paragraph'] })
      await settle()
      expect(view.store.currentDocument?.revision).toBe(6)
      expect(highlighted(view)).toEqual([])
      expect(info).toHaveBeenCalledTimes(2)
      expect(mocks.api.update).not.toHaveBeenCalled()
    } finally { view.unmount() }
  })

  it('store 单独推进版本时清除旧装饰，不改编辑器正文', async () => {
    const view = await mountEditor()
    try {
      vi.useFakeTimers()
      view.source.push(serverWrites('AI 更新'), 'ai', 'ses', undefined, located)
      await settle()
      expect(highlighted(view)).toEqual(['stable-foreword-p'])
      const before = view.editor.state.doc
      view.store.adoptRevision(17, 6)
      expect(highlighted(view)).toEqual([])
      expect(view.editor.state.doc).toBe(before)
    } finally { view.unmount() }
  })

  it.each(['mixed', 'gap', 'human', 'system', 'reconnect', 'archive'])('clears stale decorations on %s', async mode => {
    const view = await mountEditor()
    const info = vi.spyOn(ElMessage, 'info')
    try {
      vi.useFakeTimers()
      view.source.push(serverWrites('第一次'), 'ai', 'ses', undefined, located)
      await settle()
      expect(highlighted(view)).toEqual(['stable-foreword-p'])
      info.mockClear()
      if (mode === 'mixed') view.source.push(serverWrites('人工修改'), 'human')
      if (mode === 'gap') serverWrites('漏掉一次')
      const revision = serverWrites('最新内容')
      if (mode === 'reconnect') view.source.open()
      else if (mode === 'archive') {
        Object.assign(server.doc, { archivedAt: '2026-12-04T00:00:00Z' })
        view.source.push(revision, 'human', undefined, 'archived')
      } else view.source.push(revision, mode === 'system' || mode === 'human' ? mode : 'ai', 'ses', undefined, located)
      await settle()
      expect(view.store.currentDocument?.revision).toBe(revision)
      expect(highlighted(view)).toEqual([])
      if (mode === 'system') expect(info).not.toHaveBeenCalled()
      else expect(info).toHaveBeenCalledWith(expect.objectContaining({ message: '文档已在其他地方更新，已载入最新内容' }))
    } finally { view.unmount() }
  })

  it('AI 写入：无需刷新就载入最新内容与设置，提示来源，不进入撤销历史，也不触发保存', async () => {
    const view = await mountEditor()
    const info = vi.spyOn(ElMessage, 'info')
    try {
      vi.useFakeTimers()
      const revision = serverWrites('AI 刚写入的内容', '服务端最新题名')
      view.source.push(revision, 'ai', 'playwright')
      await settle()

      expect(mocks.api.get).toHaveBeenCalledTimes(1)
      expect(foreword(view.editor)).toBe('AI 刚写入的内容')
      expect(settingsTitle(view)).toBe('服务端最新题名')
      expect(view.store.currentDocument?.revision).toBe(5)
      expect(info).toHaveBeenCalledTimes(1)
      expect(info.mock.calls[0]![0]).toMatchObject({ message: 'AI（playwright）已更新文档，已载入最新内容' })
      // 没有冲突，也没有被标成未保存
      expect(banner(view)).toBeNull()
      expect(conflictDialog()).toBeNull()
      expect(bodyDirtyMark(view)).toBeNull()
      expect(pill(view)).not.toContain('待保存')
      // 载入本身不会触发自动保存
      await vi.advanceTimersByTimeAsync(30_000)
      expect(mocks.api.update).not.toHaveBeenCalled()
      // 不进入撤销历史：Ctrl+Z 不会把旧内容带回来，也不会产生多余的改动和自动保存
      view.editor.commands.undo()
      expect(foreword(view.editor)).toBe('AI 刚写入的内容')
      await vi.advanceTimersByTimeAsync(30_000)
      expect(mocks.api.update).not.toHaveBeenCalled()
    } finally {
      view.unmount()
    }
  })

  it('载入后继续编辑，自动保存带上新的 revision', async () => {
    const view = await mountEditor()
    try {
      vi.useFakeTimers()
      view.source.push(serverWrites('AI 写入'), 'ai', 'playwright')
      await settle()

      mocks.api.update.mockImplementation(async (_id: number, body: any) => ({
        data: { ...serverDocument(body.baseRevision + 1), content: body.content },
      }))
      view.editor.commands.insertContent('接着写')
      await vi.advanceTimersByTimeAsync(3000)
      await flushMicrotasks()

      expect(mocks.api.update).toHaveBeenCalledTimes(1)
      expect(mocks.api.update.mock.calls[0]![1].baseRevision).toBe(5)
    } finally {
      view.unmount()
    }
  })

  it('其他地方（人）的修改：提示「文档已在其他地方更新」；AI 没有 client 名时不带括号', async () => {
    const view = await mountEditor()
    const info = vi.spyOn(ElMessage, 'info')
    try {
      view.source.push(serverWrites('别处改的'), 'human')
      await settle()
      expect(foreword(view.editor)).toBe('别处改的')
      expect(info.mock.calls[0]![0]).toMatchObject({ message: '文档已在其他地方更新，已载入最新内容' })

      view.source.push(serverWrites('AI 又改了'), 'ai')
      await settle()
      expect(foreword(view.editor)).toBe('AI 又改了')
      expect(info.mock.calls[1]![0]).toMatchObject({ message: 'AI 已更新文档，已载入最新内容' })
    } finally {
      view.unmount()
    }
  })

  it('连续两次写入合并为一次载入，直接得到最新内容', async () => {
    const view = await mountEditor()
    const info = vi.spyOn(ElMessage, 'info')
    try {
      const first = serverWrites('第一次')
      const second = serverWrites('第二次')
      view.source.push(first, 'ai', 'playwright', undefined, located)
      view.source.push(second, 'ai', 'playwright', undefined, located)
      await settle()
      expect(highlighted(view)).toEqual([])
      expect(info).toHaveBeenCalledWith(expect.objectContaining({ message: '文档已在其他地方更新，已载入最新内容' }))
      expect(foreword(view.editor)).toBe('第二次')
      expect(view.store.currentDocument?.revision).toBe(second)
      expect(info).toHaveBeenCalledTimes(1)
      expect(mocks.api.get).toHaveBeenCalledTimes(1)
    } finally {
      view.unmount()
    }
  })

  it('system 事件（只补齐 nodeId）：静默追上 revision，不读取内容、不提示，编辑器与光标不动', async () => {
    const view = await mountEditor()
    const info = vi.spyOn(ElMessage, 'info')
    try {
      view.source.push(5, 'system')
      await settle()
      expect(mocks.api.get).not.toHaveBeenCalled()
      expect(info).not.toHaveBeenCalled()
      expect(view.store.currentDocument?.revision).toBe(5)
      expect(foreword(view.editor)).toBe('服务端原文')

      // 之后的保存使用追上后的 revision，不会无谓地 409
      vi.useFakeTimers()
      mocks.api.update.mockImplementation(async (_id: number, body: any) => ({
        data: { ...serverDocument(body.baseRevision + 1), content: body.content },
      }))
      view.editor.commands.insertContent('继续写')
      await vi.advanceTimersByTimeAsync(3000)
      await flushMicrotasks()
      expect(mocks.api.update.mock.calls[0]![1].baseRevision).toBe(5)
    } finally {
      view.unmount()
    }
  })

  it('system 事件到达时本地有未保存修改：同样只追上 revision，不进入冲突', async () => {
    const view = await mountEditor()
    try {
      vi.useFakeTimers()
      view.editor.commands.insertContent('正在输入')
      view.source.push(5, 'system')
      await settle()
      expect(banner(view)).toBeNull()
      expect(conflictDialog()).toBeNull()
      expect(view.store.currentDocument?.revision).toBe(5)
      expect(foreword(view.editor)).toContain('正在输入')
    } finally {
      view.unmount()
    }
  })

  it('读取最新内容失败：提示一次，本页内容与 revision 不变；下一次事件会重试', async () => {
    const view = await mountEditor()
    const warning = vi.spyOn(ElMessage, 'warning').mockImplementation(() => undefined as any)
    try {
      const revision = serverWrites('AI 写入')
      mocks.api.get.mockRejectedValueOnce(new Error('offline'))
      view.source.push(revision, 'ai', 'playwright')
      await settle()
      expect(warning).toHaveBeenCalledTimes(1)
      expect(String((warning.mock.calls[0]![0] as any).message)).toContain('读取最新内容失败')
      expect(foreword(view.editor)).toBe('服务端原文')
      expect(view.store.currentDocument?.revision).toBe(4)

      // 同一 revision 的事件再次到达（或重连）时重试成功
      view.source.push(revision, 'ai', 'playwright')
      await settle()
      expect(foreword(view.editor)).toBe('AI 写入')
      expect(view.store.currentDocument?.revision).toBe(revision)
    } finally {
      view.unmount()
    }
  })

  it('最新内容不符合编辑器 schema：不载入、不前移 revision（避免之后的保存静默覆盖），提示错误', async () => {
    const view = await mountEditor()
    const error = vi.spyOn(ElMessage, 'error').mockImplementation(() => undefined as any)
    try {
      const revision = serverWrites('将被破坏')
      server.doc.content = { type: 'doc', content: [{ type: 'not-a-production-node' }] } as any
      view.source.push(revision, 'ai', 'playwright')
      await settle()
      expect(String((error.mock.calls[0]![0] as any).message)).toContain('无法载入编辑器')
      expect(foreword(view.editor)).toBe('服务端原文')
      expect(view.store.currentDocument?.revision).toBe(4)
      expect(banner(view)).toBeNull()
    } finally {
      view.unmount()
    }
  })
})

describe('有未保存修改：直接进入冲突', () => {
  it('未保存的正文：立即出现冲突提示并说明是 AI 修改，本地输入不丢，自动保存暂停', async () => {
    const view = await mountEditor()
    const info = vi.spyOn(ElMessage, 'info')
    try {
      vi.useFakeTimers()
      view.editor.commands.insertContent('我正在输入')
      await flushMicrotasks()
      expect(bodyDirtyMark(view)).not.toBeNull()

      view.source.push(serverWrites('AI 写入的内容'), 'ai', 'playwright', undefined, { changedNodeIds: ['stable-foreword-p'] })
      await settle()
      expect(view.editor.view.dom.querySelector('.ses-ai-change')).toBeNull()

      expect(conflictDialogOpen()).toBe(true)
      expect(conflictDialog()!.textContent).toContain('AI 已修改此文档')
      expect(conflictDialog()!.textContent).toContain('AI（playwright）在你编辑期间修改了这份文档')
      expect(conflictDialog()!.textContent).toContain('重新加载')
      expect(conflictDialog()!.textContent).toContain('另存为副本')
      expect(banner(view)!.textContent).toContain('AI（playwright）已修改此文档，当前内容未保存；自动保存已暂停')
      expect(pill(view)).toContain('存在冲突')
      // 没有读取内容、没有载入、没有提示「已更新」
      expect(mocks.api.get).not.toHaveBeenCalled()
      expect(info).not.toHaveBeenCalled()
      expect(foreword(view.editor)).toContain('我正在输入')
      expect(bodyDirtyMark(view)).not.toBeNull()
      expect(view.store.currentDocument?.revision).toBe(4)

      // 自动保存与手动保存都暂停：不会发出带过期 revision 的请求
      view.editor.commands.insertContent('冲突后的又一次编辑')
      await vi.advanceTimersByTimeAsync(30_000)
      expect(mocks.api.update).not.toHaveBeenCalled()
    } finally {
      view.unmount()
    }
  })

  it('他处（非 AI）修改沿用原有文案', async () => {
    const view = await mountEditor()
    try {
      vi.useFakeTimers()
      view.editor.commands.insertContent('我正在输入')
      view.source.push(serverWrites('别处改的'), 'human')
      await settle()
      expect(conflictDialog()!.textContent).toContain('文档已在其他地方被修改')
      expect(conflictDialog()!.textContent).toContain('这份文档在你编辑期间被其他地方修改')
      expect(banner(view)!.textContent).toContain('文档已在其他地方被修改，当前内容未保存')
    } finally {
      view.unmount()
    }
  })

  it('选择「重新加载」后显示 AI 的内容，冲突与未保存标记消失，之后的编辑可正常保存', async () => {
    const view = await mountEditor()
    const confirm = vi.spyOn(ElMessageBox, 'confirm').mockResolvedValue(undefined as any)
    try {
      vi.useFakeTimers()
      view.editor.commands.insertContent('我正在输入')
      view.source.push(serverWrites('AI 写入的内容'), 'ai', 'playwright')
      await settle()
      expect(conflictDialogOpen()).toBe(true)

      clickButton(conflictDialog()!, '重新加载')
      await settle()
      expect(confirm).toHaveBeenCalledOnce()
      expect(foreword(view.editor)).toBe('AI 写入的内容')
      expect(banner(view)).toBeNull()
      expect(conflictDialogOpen()).toBe(false)
      expect(bodyDirtyMark(view)).toBeNull()
      expect(view.store.currentDocument?.revision).toBe(5)

      mocks.api.update.mockImplementation(async (_id: number, body: any) => ({
        data: { ...serverDocument(body.baseRevision + 1), content: body.content },
      }))
      view.editor.commands.insertContent('解决冲突后继续写')
      await vi.advanceTimersByTimeAsync(3000)
      await flushMicrotasks()
      expect(mocks.api.update.mock.calls[0]![1].baseRevision).toBe(5)
    } finally {
      view.unmount()
    }
  })

  it('未保存的文件设置草稿同样进入冲突，并提示设置草稿仍保留', async () => {
    const view = await mountEditor()
    try {
      typeIntoSettings(view, '未保存的新题名')
      await flushMicrotasks()
      view.source.push(serverWrites('AI 写入的内容'), 'ai', 'playwright')
      await settle()

      expect(conflictDialogOpen()).toBe(true)
      expect(conflictDialog()!.textContent).toContain('文件设置的修改也尚未保存')
      expect(settingsTitle(view)).toBe('未保存的新题名')
      expect(foreword(view.editor)).toBe('服务端原文')
      expect(mocks.api.get).not.toHaveBeenCalled()
    } finally {
      view.unmount()
    }
  })

  it('已处于冲突状态：关闭提示后不会因后续事件再次弹窗，但横幅补上 AI 原因', async () => {
    const view = await mountEditor()
    try {
      vi.useFakeTimers()
      view.editor.commands.insertContent('我正在输入')
      view.source.push(serverWrites('别处改的'), 'human')
      await settle()
      clickButton(conflictDialog()!, '稍后处理')
      await settle()
      expect(conflictDialogOpen()).toBe(false)
      expect(banner(view)!.textContent).toContain('文档已在其他地方被修改')

      view.source.push(serverWrites('AI 又写了'), 'ai', 'playwright')
      await settle()
      expect(conflictDialogOpen()).toBe(false)
      expect(banner(view)!.textContent).toContain('AI（playwright）已修改此文档')
    } finally {
      view.unmount()
    }
  })

  it('读取内容期间用户开始输入：以读取完成时的状态为准，进入冲突而不是覆盖输入', async () => {
    const view = await mountEditor()
    try {
      vi.useFakeTimers()
      const read = deferred<{ data: unknown }>()
      mocks.api.get.mockImplementationOnce(() => read.promise as never)
      const revision = serverWrites('AI 写入的内容')
      view.source.push(revision, 'ai', 'playwright')
      await settle()
      expect(mocks.api.get).toHaveBeenCalledTimes(1)

      view.editor.commands.insertContent('读取期间输入')
      read.resolve({ data: structuredClone(server.doc) })
      await settle()

      expect(conflictDialogOpen()).toBe(true)
      expect(foreword(view.editor)).toContain('读取期间输入')
      expect(view.store.currentDocument?.revision).toBe(4)
    } finally {
      view.unmount()
    }
  })
})

describe('保存进行中收到事件', () => {
  it('successful in-flight save followed by archive leaves a clean readable archive', async () => {
    const view = await mountEditor()
    try {
      vi.useFakeTimers()
      const put = deferred<{ data: unknown }>()
      mocks.api.update.mockImplementationOnce(() => put.promise as never)
      view.editor.commands.insertContent('保存内容')
      await vi.advanceTimersByTimeAsync(3000)
      await flushMicrotasks()
      const saved = { ...serverDocument(5), content: mocks.api.update.mock.calls[0]![1].content }
      server.doc = { ...saved, revision: 6, archivedAt: '2026-01-01T00:00:00Z' } as any
      view.source.push(6, 'human', undefined, 'archived')
      expect(view.editor.isEditable).toBe(false)
      put.resolve({ data: saved })
      await settle()
      expect(view.store.currentDocument?.revision).toBe(6)
      expect(banner(view)).toBeNull()
      expect(view.root.textContent).toContain('已归档 · 只读')
      const source = [...view.root.querySelectorAll('button')].find(b => b.title.includes('查看文档源码'))!
      expect(source.disabled).toBe(false)
    } finally { view.unmount() }
  })

  it('自己保存产生的事件先于保存响应到达：不当作外部修改，不读取、不提示、不冲突', async () => {
    const view = await mountEditor()
    const info = vi.spyOn(ElMessage, 'info')
    try {
      vi.useFakeTimers()
      const put = deferred<{ data: unknown }>()
      mocks.api.update.mockImplementationOnce(() => put.promise as never)
      view.editor.commands.insertContent('我保存的内容')
      await vi.advanceTimersByTimeAsync(3000)
      await flushMicrotasks()
      expect(mocks.api.update).toHaveBeenCalledTimes(1)
      expect(pill(view)).toContain('保存中')

      // 服务端已提交（revision 5）并推送 human 事件，保存响应还没回来
      view.source.push(5, 'human')
      await settle()
      expect(mocks.api.get).not.toHaveBeenCalled()
      expect(conflictDialog()).toBeNull()

      // 响应到达：revision 追平，事件被忽略
      put.resolve({ data: { ...serverDocument(5), content: mocks.api.update.mock.calls[0]![1].content } })
      await settle()
      expect(view.store.currentDocument?.revision).toBe(5)
      expect(mocks.api.get).not.toHaveBeenCalled()
      expect(info).not.toHaveBeenCalled()
      expect(banner(view)).toBeNull()
      expect(foreword(view.editor)).toContain('我保存的内容')
      expect(bodyDirtyMark(view)).toBeNull()
    } finally {
      view.unmount()
    }
  })

  it('保存期间 AI 又写了一次（revision 更大）：保存成功后载入 AI 的最新内容', async () => {
    const view = await mountEditor()
    const info = vi.spyOn(ElMessage, 'info')
    try {
      vi.useFakeTimers()
      const put = deferred<{ data: unknown }>()
      mocks.api.update.mockImplementationOnce(() => put.promise as never)
      view.editor.commands.insertContent('我保存的内容')
      await vi.advanceTimersByTimeAsync(3000)
      await flushMicrotasks()

      view.source.push(5, 'human')
      server.doc = serverDocument(6, '我保存的内容之后 AI 又写了')
      view.source.push(6, 'ai', 'playwright')
      await settle()
      expect(mocks.api.get).not.toHaveBeenCalled()

      put.resolve({ data: { ...serverDocument(5), content: mocks.api.update.mock.calls[0]![1].content } })
      await settle()
      expect(mocks.api.get).toHaveBeenCalledTimes(1)
      expect(foreword(view.editor)).toBe('我保存的内容之后 AI 又写了')
      expect(view.store.currentDocument?.revision).toBe(6)
      expect(info.mock.calls[0]![0]).toMatchObject({ message: 'AI（playwright）已更新文档，已载入最新内容' })
      expect(banner(view)).toBeNull()
    } finally {
      view.unmount()
    }
  })

  it('保存因 AI 抢先写入而 409：走既有冲突路径，提示补上 AI 原因，只弹一次', async () => {
    const view = await mountEditor()
    try {
      vi.useFakeTimers()
      const put = deferred<{ data: unknown }>()
      mocks.api.update.mockImplementationOnce(() => put.promise as never)
      view.editor.commands.insertContent('我保存的内容')
      await vi.advanceTimersByTimeAsync(3000)
      await flushMicrotasks()

      const revision = serverWrites('AI 抢先写入')
      view.source.push(revision, 'ai', 'playwright')
      await settle()
      // 保存还没结束：不在这时判断
      expect(conflictDialog()).toBeNull()

      put.reject(conflictError())
      await settle()
      expect(conflictDialogOpen()).toBe(true)
      expect(conflictDialog()!.textContent).toContain('AI（playwright）在你编辑期间修改了这份文档')
      expect(banner(view)!.textContent).toContain('AI（playwright）已修改此文档')
      expect(foreword(view.editor)).toContain('我保存的内容')
      expect(mocks.api.get).not.toHaveBeenCalled()
      expect(mocks.api.update).toHaveBeenCalledTimes(1)
    } finally {
      view.unmount()
    }
  })

  it('保存因其他原因失败（非 409）：保存期间收到的外部修改在保存结束后按未保存修改处理，进入冲突', async () => {
    const view = await mountEditor()
    const error = vi.spyOn(ElMessage, 'error').mockImplementation(() => undefined as any)
    try {
      vi.useFakeTimers()
      const put = deferred<{ data: unknown }>()
      mocks.api.update.mockImplementationOnce(() => put.promise as never)
      view.editor.commands.insertContent('我保存的内容')
      await vi.advanceTimersByTimeAsync(3000)
      await flushMicrotasks()

      view.source.push(serverWrites('AI 写入'), 'ai', 'playwright')
      put.reject(Object.assign(new Error('boom'), { response: { status: 500 } }))
      await settle()

      expect(error).toHaveBeenCalledWith('保存失败；正文仍保留在编辑器中')
      expect(conflictDialogOpen()).toBe(true)
      expect(conflictDialog()!.textContent).toContain('AI（playwright）在你编辑期间修改了这份文档')
      expect(foreword(view.editor)).toContain('我保存的内容')
    } finally {
      view.unmount()
    }
  })

  it('版本面板的保存（不经过编辑器的保存流程）产生的事件同样被识别为自己的', async () => {
    const view = await mountEditor()
    try {
      const put = deferred<{ data: unknown }>()
      mocks.api.update.mockImplementationOnce(() => put.promise as never)
      // 版本面板直接调用 store.updateDocument
      const saving = view.store.updateDocument(17, { content: documentJson('版本面板保存') })
      view.source.push(5, 'human')
      await settle()
      expect(mocks.api.get).not.toHaveBeenCalled()

      put.resolve({ data: { ...serverDocument(5, '版本面板保存') } })
      await saving
      await settle()
      expect(mocks.api.get).not.toHaveBeenCalled()
      expect(view.store.currentDocument?.revision).toBe(5)
      expect(banner(view)).toBeNull()
    } finally {
      view.unmount()
    }
  })
})

describe('重连后比较', () => {
  it('连接建立后读取 revision：与本地相同不打扰', async () => {
    const view = await mountEditor()
    const info = vi.spyOn(ElMessage, 'info')
    try {
      view.source.open()
      await settle()
      expect(mocks.api.get).toHaveBeenCalledTimes(1)
      expect(info).not.toHaveBeenCalled()
      expect(banner(view)).toBeNull()
    } finally {
      view.unmount()
    }
  })

  it('断线期间文档被改（事件不会补发）：重连后发现 revision 更大，自动载入并按「其他地方」提示', async () => {
    const view = await mountEditor()
    const info = vi.spyOn(ElMessage, 'info')
    try {
      view.source.open()
      await settle()
      serverWrites('断线期间 AI 写的')
      view.source.open() // 浏览器自动重连成功
      await settle()
      expect(foreword(view.editor)).toBe('断线期间 AI 写的')
      expect(info.mock.calls[0]![0]).toMatchObject({ message: '文档已在其他地方更新，已载入最新内容' })
    } finally {
      view.unmount()
    }
  })

  it('断线期间文档被改且本地有未保存修改：重连后进入冲突，用「其他地方」文案', async () => {
    const view = await mountEditor()
    try {
      vi.useFakeTimers()
      view.editor.commands.insertContent('我正在输入')
      serverWrites('断线期间别处改的')
      view.source.open()
      await settle()
      expect(conflictDialogOpen()).toBe(true)
      expect(conflictDialog()!.textContent).toContain('文档已在其他地方被修改')
      expect(foreword(view.editor)).toContain('我正在输入')
    } finally {
      view.unmount()
    }
  })

  it('连接失败不影响编辑，也不弹窗', async () => {
    const view = await mountEditor()
    const error = vi.spyOn(ElMessage, 'error')
    const warning = vi.spyOn(ElMessage, 'warning')
    try {
      vi.useFakeTimers()
      view.editor.commands.insertContent('离线时输入')
      mocks.api.update.mockImplementation(async (_id: number, body: any) => ({
        data: { ...serverDocument(body.baseRevision + 1), content: body.content },
      }))
      await vi.advanceTimersByTimeAsync(3000)
      await flushMicrotasks()
      expect(mocks.api.update).toHaveBeenCalledTimes(1)
      expect(error).not.toHaveBeenCalled()
      expect(warning).not.toHaveBeenCalled()
      expect(conflictDialog()).toBeNull()
    } finally {
      view.unmount()
    }
  })
})

describe('版本面板与清理', () => {
  it('版本面板打开时收到 AI 事件刷新版本列表；面板关闭或非 AI 事件不刷新', async () => {
    const view = await mountEditor()
    try {
      // 面板关闭：不刷新
      view.source.push(serverWrites('AI 写入 1'), 'ai', 'playwright')
      await settle()
      expect(mocks.versionApi.listByDocument).not.toHaveBeenCalled()

      clickButton(view.root, '版本历史')
      await settle()
      expect(view.root.querySelector('[data-testid="version-panel"]')).not.toBeNull()

      // 面板打开：human 事件不刷新，ai 事件刷新（不论编辑器当前如何处理这次修改）
      view.source.push(serverWrites('别处改的'), 'human')
      await settle()
      expect(mocks.versionApi.listByDocument).not.toHaveBeenCalled()

      view.source.push(serverWrites('AI 写入 2'), 'ai', 'playwright')
      await settle()
      expect(mocks.versionApi.listByDocument).toHaveBeenCalledTimes(1)
      expect(mocks.versionApi.listByDocument).toHaveBeenCalledWith(17)
    } finally {
      view.unmount()
    }
  })

  it('有未保存修改而进入冲突时，版本面板仍会刷新（AI 版本已经生成）', async () => {
    const view = await mountEditor()
    try {
      vi.useFakeTimers()
      clickButton(view.root, '版本历史')
      await settle()
      view.editor.commands.insertContent('我正在输入')
      view.source.push(serverWrites('AI 写入'), 'ai', 'playwright')
      await settle()
      expect(conflictDialogOpen()).toBe(true)
      expect(mocks.versionApi.listByDocument).toHaveBeenCalledTimes(1)
    } finally {
      view.unmount()
    }
  })

  it('离开页面时关闭连接；之后到达的事件不再有任何影响', async () => {
    const view = await mountEditor()
    const source = view.source
    const info = vi.spyOn(ElMessage, 'info')
    view.unmount()
    expect(source.closeCalls).toBeGreaterThanOrEqual(1)
    source.push(serverWrites('卸载后的写入'), 'ai', 'playwright')
    source.open()
    await flushMicrotasks()
    expect(mocks.api.get).not.toHaveBeenCalled()
    expect(info).not.toHaveBeenCalled()
  })

  it('保存进行中离开页面：等待保存的订阅逻辑被释放，不留下挂起的等待', async () => {
    const view = await mountEditor()
    vi.useFakeTimers()
    const put = deferred<{ data: unknown }>()
    mocks.api.update.mockImplementationOnce(() => put.promise as never)
    view.editor.commands.insertContent('我保存的内容')
    await vi.advanceTimersByTimeAsync(3000)
    await flushMicrotasks()
    view.source.push(5, 'human')
    await flushMicrotasks()
    view.unmount()
    put.resolve({ data: { ...serverDocument(5) } })
    await flushMicrotasks()
    expect(mocks.api.get).not.toHaveBeenCalled()
  })

  it('只有横页表格弹窗有未应用修改时，刷新和路由离开都要求确认', async () => {
    const confirm = vi.spyOn(ElMessageBox, 'confirm')
    const view = await mountEditor({ ...serverDocument(4), content: docWithLandscapeTable('原始值') })
    const beforeUnload = () => window.dispatchEvent(new Event('beforeunload', { cancelable: true }))
    try {
      await openLandscapeDialog()
      expect(beforeUnload()).toBe(true)
      expect(await mocks.routeGuard?.()).toBe(true)
      expect(confirm).not.toHaveBeenCalled()

      document.querySelector<HTMLButtonElement>('[data-testid="lt-even-width-btn"]')!.click()
      await settle()
      expect(bodyDirtyMark(view)).toBeNull()
      expect(beforeUnload()).toBe(false)

      confirm.mockRejectedValueOnce('cancel')
      expect(await mocks.routeGuard?.()).toBe(false)
      expect(confirm).toHaveBeenCalledWith(expect.stringContaining('横页表格'), expect.any(String), expect.any(Object))
      expect(document.querySelector('.lt-editor-content .ProseMirror')).not.toBeNull()

      confirm.mockResolvedValueOnce('confirm' as Awaited<ReturnType<typeof ElMessageBox.confirm>>)
      expect(await mocks.routeGuard?.()).toBe(true)
      expect(mocks.api.update).not.toHaveBeenCalled()
    } finally {
      view.unmount()
    }
  })

  it('横页表格弹窗有未应用改动时收到外部修订，应进入冲突提示而不是静默替换主文档', async () => {
    const view = await mountEditor({ ...serverDocument(4), content: docWithLandscapeTable('原始值') })
    try {
      await openLandscapeDialog()

      // 在弹窗内修改列宽，使弹窗处于未应用改动状态（主编辑器本身仍 clean）
      document.querySelector<HTMLButtonElement>('[data-testid="lt-even-width-btn"]')!.click()
      await settle()

      // 此时服务端被外部更新：应识别弹窗内未落定改动，进入保存冲突，不静默替换主文档
      server.doc = { ...serverDocument(5), content: docWithLandscapeTable('外部新值') }
      view.source.push(5, 'ai', 'playwright')
      await settle()

      expect(conflictDialogOpen()).toBe(true)
      expect(JSON.stringify(view.editor.getJSON())).toContain('原始值')
      expect(JSON.stringify(view.editor.getJSON())).not.toContain('外部新值')
    } finally {
      view.unmount()
    }
  })

  it('横页表格弹窗打开期间外部修订更新了该表格，后续再点「完成并应用」应拒绝覆盖最新内容', async () => {
    const warn = vi.spyOn(ElMessage, 'warning')
    const view = await mountEditor({ ...serverDocument(4), content: docWithLandscapeTable('原始值') })
    try {
      await openLandscapeDialog()

      // 弹窗尚未修改时，外部修订到达并载入主文档（主文档该表内容变为「外部新值」）
      server.doc = { ...serverDocument(5), content: docWithLandscapeTable('外部新值') }
      view.source.push(5, 'ai', 'playwright')
      await settle()
      expect(JSON.stringify(view.editor.getJSON())).toContain('外部新值')

      // 用户之后在旧弹窗中修改并点击「完成并应用」：应被拒绝，不覆盖「外部新值」，且弹窗保持打开
      document.querySelector<HTMLButtonElement>('[data-testid="lt-even-width-btn"]')!.click()
      await settle()
      document.querySelector<HTMLButtonElement>('[data-testid="lt-apply-btn"]')!.click()
      await settle()

      expect(warn).toHaveBeenCalledWith(expect.stringContaining('已被更新'))
      expect(JSON.stringify(view.editor.getJSON())).toContain('外部新值')
      expect(JSON.stringify(view.editor.getJSON())).not.toContain('原始值')
      expect(document.querySelector('.lt-editor-content .ProseMirror')).not.toBeNull()
    } finally {
      view.unmount()
    }
  })
})
