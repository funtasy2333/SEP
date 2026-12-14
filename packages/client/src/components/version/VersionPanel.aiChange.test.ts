// @vitest-environment happy-dom
import { createApp, h, nextTick, reactive } from 'vue'
import ElementPlus, { ElMessage, ElMessageBox } from 'element-plus'
import { afterEach, describe, expect, it, vi } from 'vitest'
import VersionPanel from './VersionPanel.vue'

const mocks = vi.hoisted(() => ({
  versionStore: null as any,
  documentStore: {
    currentDocument: { stage: 'working_draft' },
    updateDocument: vi.fn(),
  },
}))

vi.mock('@/stores/version', () => ({ useVersionStore: () => mocks.versionStore }))
vi.mock('@/stores/document', () => ({ useDocumentStore: () => mocks.documentStore }))

async function flushMicrotasks() {
  for (let index = 0; index < 12; index += 1) {
    await Promise.resolve()
    await nextTick()
  }
}

/** 前言里依次排列的若干段落，足以在差异里区分「修改处」与「未变内容」。 */
function docWith(...texts: string[]) {
  return {
    type: 'doc',
    content: [{
      type: 'foreword',
      content: texts.map((text) => ({ type: 'paragraph', content: [{ type: 'text', text }] })),
    }],
  }
}

const paragraphs = Array.from({ length: 10 }, (_, index) => `原有第${index + 1}段`)
const baseContent = docWith(...paragraphs)
const afterAi = docWith(...paragraphs.slice(0, 5), 'AI 新增的一条', ...paragraphs.slice(5))

const listItem = (id: number, extra: Record<string, unknown> = {}) => ({
  id,
  documentId: 17,
  versionNo: `1.${id}`,
  stage: 'working_draft',
  createdAt: '2026-10-07T00:00:00.000Z',
  content: docWith(`版本${id}`),
  source: 'human',
  client: null,
  ...extra,
})

interface MountOptions {
  versions?: any[]
  details?: Record<number, any>
  setContent?: (content: Record<string, unknown>) => void
  onClose?: () => void
  readOnly?: boolean
}

async function mountPanel(options: MountOptions = {}) {
  const versions = options.versions ?? [
    listItem(3, { source: 'ai', client: 'claude-code', note: 'AI 修改：插入 1 处' }),
    listItem(2),
  ]
  const details: Record<number, any> = options.details ?? {
    3: { ...versions[0], content: afterAi, baseContent },
  }
  mocks.versionStore = reactive({
    loading: false,
    sortedVersions: versions,
    versions: [...versions],
    fetchVersions: vi.fn().mockResolvedValue(undefined),
    fetchVersion: vi.fn(async (id: number) => {
      if (!(id in details)) throw new Error(`no detail ${id}`)
      return details[id]
    }),
    getNextVersionNo: vi.fn(() => '1.4'),
    createVersion: vi.fn(),
  })
  const setContent = options.setContent ?? vi.fn()
  const root = document.createElement('div')
  document.body.append(root)
  const app = createApp({
    render: () => h(VersionPanel, {
      documentId: 17,
      getContent: () => ({ type: 'doc', content: [] }),
      getDoc: () => null,
      setContent,
      onClose: options.onClose,
      readOnly: options.readOnly,
    }),
  })
  app.use(ElementPlus).mount(root)
  await flushMicrotasks()
  return {
    root,
    setContent: setContent as ReturnType<typeof vi.fn>,
    store: mocks.versionStore,
    unmount() {
      app.unmount()
      root.remove()
    },
  }
}

type Panel = Awaited<ReturnType<typeof mountPanel>>

const items = (panel: Panel) => [...panel.root.querySelectorAll<HTMLElement>('.version-item')]
const itemFor = (panel: Panel, versionNo: string) =>
  items(panel).find((item) => item.querySelector('.version-no')?.textContent?.trim() === `v${versionNo}`)!
const buttonLabels = (item: HTMLElement) =>
  [...item.querySelectorAll('.version-actions button')].map((button) => button.textContent?.trim())
const diffDialog = () => document.body.querySelector<HTMLElement>('.diff-dialog')
function clickIn(container: ParentNode, label: string) {
  const button = [...container.querySelectorAll<HTMLButtonElement>('button')]
    .find((candidate) => candidate.textContent?.trim() === label)
  if (!button) throw new Error(`找不到按钮：${label}`)
  button.click()
}

afterEach(() => {
  vi.restoreAllMocks()
  document.body.innerHTML = ''
})

describe('版本历史的修改与回退', () => {
  it('除首个版本外显示修改操作，无预览或详情预取', async () => {
    const panel = await mountPanel()
    try {
      expect(buttonLabels(itemFor(panel, '1.3'))).toEqual(['查看本次修改', '回退'])
      expect(buttonLabels(itemFor(panel, '1.2'))).toEqual(['回退'])
      expect(panel.store.fetchVersion).not.toHaveBeenCalled()
    } finally { panel.unmount() }
  })

  it('AI 使用存储的 baseContent，并允许回退到不同于上一快照的修改前正文', async () => {
    vi.spyOn(ElMessageBox, 'confirm').mockResolvedValue(undefined as any)
    const panel = await mountPanel()
    try {
      clickIn(itemFor(panel, '1.3'), '查看本次修改')
      await flushMicrotasks()
      const dialog = diffDialog()!
      expect(dialog.textContent).toContain('本次 AI 修改')
      expect(dialog.querySelector('.diff-line.added')!.textContent).toContain('AI 新增的一条')
      expect(dialog.querySelectorAll('.diff-line.removed')).toHaveLength(0)
      expect(dialog.querySelectorAll('.diff-line.skipped').length).toBeGreaterThan(0)
      clickIn(dialog, '回退到本次修改前')
      await flushMicrotasks()
      expect(panel.setContent).toHaveBeenCalledWith(baseContent)
    } finally { panel.unmount() }
  })

  it('旧 AI 记录缺少 baseContent 时比较上一版本', async () => {
    const panel = await mountPanel({ details: { 3: { ...listItem(3, { source: 'ai' }), content: afterAi, baseContent: null } } })
    try {
      clickIn(itemFor(panel, '1.3'), '查看本次修改')
      await flushMicrotasks()
      expect(diffDialog()!.textContent).toContain('上一版本 v1.2')
      expect(diffDialog()!.textContent).not.toContain('回退到本次修改前')
    } finally { panel.unmount() }
  })

  it('人工版本比较前一快照并提供上下文开关', async () => {
    const panel = await mountPanel({ versions: [listItem(3), listItem(2)] })
    try {
      clickIn(itemFor(panel, '1.3'), '查看本次修改')
      await flushMicrotasks()
      expect(diffDialog()!.textContent).toContain('本次修改（人工保存）')
      expect(diffDialog()!.textContent).toContain('上一版本 v1.2')
      expect(diffDialog()!.textContent).toContain('仅显示修改处及上下文')
    } finally { panel.unmount() }
  })

  it('两版本比较不保留此前的精确回退按钮', async () => {
    const panel = await mountPanel()
    try {
      clickIn(itemFor(panel, '1.3'), '查看本次修改')
      await flushMicrotasks()
      expect(diffDialog()!.textContent).toContain('回退到本次修改前')
      const [first, second] = items(panel)
      first!.querySelector<HTMLInputElement>('.el-checkbox input')!.click()
      second!.querySelector<HTMLInputElement>('.el-checkbox input')!.click()
      await flushMicrotasks()
      clickIn(panel.root, '比对选中的两个版本')
      await flushMicrotasks()
      expect(diffDialog()!.textContent).toContain('版本差异比对')
      expect(diffDialog()!.textContent).not.toContain('回退到本次修改前')
    } finally { panel.unmount() }
  })

  it('首个 AI 版本可选择回退到保存内容或修改前，取消不更改内容', async () => {
    const version = listItem(3, { source: 'ai' })
    const panel = await mountPanel({ versions: [version], details: { 3: { ...version, baseContent } } })
    try {
      clickIn(itemFor(panel, '1.3'), '回退')
      await flushMicrotasks()
      const dialog = [...document.body.querySelectorAll<HTMLElement>('.el-dialog')].find(el => el.textContent?.includes('请选择要回退'))!
      clickIn(dialog, '取消')
      await flushMicrotasks()
      expect(panel.setContent).not.toHaveBeenCalled()
      clickIn(itemFor(panel, '1.3'), '回退')
      await flushMicrotasks()
      clickIn(document.body, '回退到本次修改前')
      await flushMicrotasks()
      expect(panel.setContent).toHaveBeenCalledWith(baseContent)
    } finally { panel.unmount() }
  })
  it('结构相同但键顺序不同的 baseContent 不提供精确回退', async () => {
    const previous = listItem(2, { content: { type: 'doc', attrs: { a: 1, b: 2 }, content: [] } })
    const current = listItem(3, { source: 'import' })
    const panel = await mountPanel({ versions: [current, previous], details: { 3: { ...current, baseContent: { content: [], attrs: { b: 2, a: 1 }, type: 'doc' } } } })
    try {
      clickIn(itemFor(panel, '1.3'), '查看本次修改')
      await flushMicrotasks()
      expect(diffDialog()!.textContent).toContain('本次导入修改')
      expect(diffDialog()!.textContent).not.toContain('回退到本次修改前')
    } finally { panel.unmount() }
  })

  it('精确回退支持取消、只读及正文设置失败', async () => {
    const error = vi.spyOn(ElMessage, 'error').mockImplementation(() => undefined as any)
    const confirm = vi.spyOn(ElMessageBox, 'confirm').mockRejectedValueOnce('cancel').mockResolvedValueOnce(undefined as any)
    const panel = await mountPanel({ setContent: () => { throw new Error('invalid content') } })
    try {
      clickIn(itemFor(panel, '1.3'), '查看本次修改')
      await flushMicrotasks()
      clickIn(diffDialog()!, '回退到本次修改前')
      await flushMicrotasks()
      expect(error).not.toHaveBeenCalled()
      clickIn(diffDialog()!, '回退到本次修改前')
      await flushMicrotasks()
      expect(String(error.mock.calls[0]?.[0])).toContain('invalid content')
      expect(confirm).toHaveBeenCalledTimes(2)
    } finally { panel.unmount() }
    const readOnly = await mountPanel({ readOnly: true })
    try {
      clickIn(itemFor(readOnly, '1.3'), '查看本次修改')
      await flushMicrotasks()
      const button = [...diffDialog()!.querySelectorAll<HTMLButtonElement>('button')].find(b => b.textContent?.trim() === '回退到本次修改前')!
      expect(button.disabled).toBe(true)
      button.click()
      expect(readOnly.setContent).not.toHaveBeenCalled()
    } finally { readOnly.unmount() }
  })

  it('首个 AI 版本详情加载失败时仍可回退列表中保存的正文', async () => {
    vi.spyOn(ElMessageBox, 'confirm').mockResolvedValue(undefined as any)
    const item = listItem(3, { source: 'ai' })
    const panel = await mountPanel({ versions: [item], details: {} })
    try {
      clickIn(itemFor(panel, '1.3'), '回退')
      await flushMicrotasks()
      expect(panel.setContent).toHaveBeenCalledWith(item.content)
    } finally { panel.unmount() }
  })

  it('较早发出的详情请求后返回时不会覆盖新打开的差异', async () => {
    const newest = listItem(4, { source: 'ai' })
    const older = listItem(3, { source: 'ai' })
    let resolveFirst!: (value: any) => void
    const first = new Promise<any>(resolve => { resolveFirst = resolve })
    const panel = await mountPanel({ versions: [newest, older, listItem(2)] })
    try {
      panel.store.fetchVersion.mockImplementation((id: number) => id === 4 ? first : Promise.resolve({ ...older, baseContent }))
      clickIn(itemFor(panel, '1.4'), '查看本次修改')
      clickIn(itemFor(panel, '1.3'), '查看本次修改')
      await flushMicrotasks()
      resolveFirst({ ...newest, baseContent })
      await flushMicrotasks()
      expect(diffDialog()!.querySelector('[data-testid="ai-change-header"]')!.textContent).toContain('v1.3')
    } finally { panel.unmount() }
  })

  it('导入版本使用保存的修改前正文，并在确认后回退到该正文', async () => {
    const confirm = vi.spyOn(ElMessageBox, 'confirm').mockResolvedValue(undefined as any)
    const imported = listItem(4, { source: 'import' })
    const previous = listItem(2)
    const panel = await mountPanel({
      versions: [imported, previous],
      details: { 4: { ...imported, content: afterAi, baseContent } },
    })
    try {
      clickIn(itemFor(panel, '1.4'), '查看本次修改')
      await flushMicrotasks()
      const dialog = diffDialog()!
      expect(dialog.textContent).toContain('本次导入修改')
      expect(dialog.textContent).toContain('导入前的本地正文')
      expect(dialog.querySelector('.diff-line.added')!.textContent).toContain('AI 新增的一条')
      clickIn(dialog, '回退到本次修改前')
      await flushMicrotasks()
      expect(confirm).toHaveBeenCalledOnce()
      expect(panel.setContent).toHaveBeenCalledWith(baseContent)
    } finally { panel.unmount() }
  })

})
