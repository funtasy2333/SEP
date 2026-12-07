// @vitest-environment happy-dom
import { createApp, h, nextTick } from 'vue'
import ElementPlus, { ElMessage } from 'element-plus'
import { afterEach, expect, it, vi } from 'vitest'
import VersionPanel from './VersionPanel.vue'

const mocks = vi.hoisted(() => ({
  versionStore: {
    loading: false,
    sortedVersions: [] as any[],
    versions: [] as any[],
    fetchVersions: vi.fn(),
    fetchVersion: vi.fn(),
    getNextVersionNo: vi.fn(() => '1.3'),
    createVersion: vi.fn(),
  },
  getContent: vi.fn(),
  documentStore: {
    currentDocument: { stage: 'working_draft', meta: { titleCn: '版本测试文档' } },
    updateDocument: vi.fn(),
    // 与真实 store 一致：task 通过传入的 put 写文档（这里 put 就是 updateDocument，方便断言写入内容）。
    runDocumentWrite: vi.fn(),
  },
}))

vi.mock('@/stores/version', () => ({ useVersionStore: () => mocks.versionStore }))
vi.mock('@/stores/document', () => ({ useDocumentStore: () => mocks.documentStore }))

async function flushMicrotasks() {
  for (let index = 0; index < 8; index += 1) {
    await new Promise((resolve) => setTimeout(resolve, 10))
    await nextTick()
  }
}

const version = (id: number, extra: Record<string, unknown> = {}) => ({
  id,
  versionNo: `1.${id}`,
  stage: 'working_draft',
  createdAt: '2026-10-07T00:00:00.000Z',
  content: { type: 'doc', content: [] },
  ...extra,
})

const makeDoc = (text = '正文') => ({
  type: 'doc',
  content: [{
    type: 'chapter',
    attrs: { nodeId: 'ch-1' },
    content: [
      { type: 'chapterTitle', content: [{ type: 'text', text: '范围' }] },
      { type: 'stdParagraph', attrs: { nodeId: 'p-1' }, content: [{ type: 'text', text }] },
    ],
  }],
})

async function mountPanel(onConflict = vi.fn()) {
  mocks.versionStore.loading = false
  mocks.versionStore.sortedVersions = [
    version(3, { source: 'import', client: null }),
    version(2, { source: 'ai', client: 'claude-code', note: 'AI 写入前的快照' }),
    version(1, { source: 'human', client: null }),
    version(0), // 旧数据：没有 source 字段
  ]
  mocks.versionStore.versions = [...mocks.versionStore.sortedVersions]
  mocks.versionStore.fetchVersions.mockReset().mockResolvedValue(undefined)
  mocks.versionStore.createVersion.mockReset().mockResolvedValue({})
  mocks.getContent.mockReset().mockReturnValue(makeDoc())
  mocks.documentStore.updateDocument.mockReset()
  mocks.documentStore.runDocumentWrite.mockReset().mockImplementation(
    (id: number, task: (put: (doc: unknown) => unknown) => unknown) =>
      task((doc) => mocks.documentStore.updateDocument(id, doc)),
  )

  const root = document.createElement('div')
  document.body.append(root)
  const app = createApp({
    render: () => h(VersionPanel, {
      documentId: 17,
      getContent: mocks.getContent,
      getDoc: () => null,
      setContent: vi.fn(),
      onConflict,
    }),
  })
  app.use(ElementPlus).mount(root)
  await flushMicrotasks()
  return {
    root,
    unmount() {
      app.unmount()
      root.remove()
    },
  }
}

afterEach(() => {
  vi.restoreAllMocks()
  document.body.innerHTML = ''
})

it('非人工来源的版本显示来源标签（AI / 导入），人工与旧数据不显示', async () => {
  const view = await mountPanel()
  try {
    const items = [...view.root.querySelectorAll<HTMLElement>('.version-item')]
    expect(items).toHaveLength(4)
    const tagOf = (item: HTMLElement) => item.querySelector('.version-source-tag')?.textContent?.trim() ?? null
    expect(tagOf(items[0]!)).toBe('导入 .ses')
    expect(tagOf(items[1]!)).toBe('AI 修改')
    expect(items[1]!.querySelector('.version-source-tag')!.getAttribute('title')).toBe('写入方：claude-code')
    expect(tagOf(items[2]!)).toBeNull()
    expect(tagOf(items[3]!)).toBeNull()
  } finally {
    view.unmount()
  }
})

it('创建版本时传 source=human，并在写文档成功后正常结束', async () => {
  const onConflict = vi.fn()
  const view = await mountPanel(onConflict)
  const success = vi.spyOn(ElMessage, 'success').mockImplementation(() => undefined as any)
  try {
    mocks.documentStore.updateDocument.mockResolvedValue({})
    view.root.querySelector<HTMLButtonElement>('.header-actions button')!.click()
    await flushMicrotasks()
    const confirm = [...document.body.querySelectorAll<HTMLButtonElement>('.el-dialog__footer button')]
      .find((button) => button.textContent?.replace(/\s/g, '') === '确定')!
    // 版本号来自 getNextVersionNo，已在 mounted 后填入
    confirm.click()
    await flushMicrotasks()

    expect(mocks.versionStore.createVersion).toHaveBeenCalledOnce()
    expect(mocks.versionStore.createVersion.mock.calls[0]![0]).toMatchObject({
      documentId: 17,
      source: 'human',
    })
    expect(mocks.documentStore.updateDocument).toHaveBeenCalledWith(17, { content: makeDoc() })
    expect(success).toHaveBeenCalledWith('版本保存成功')
    expect(onConflict).not.toHaveBeenCalled()
  } finally {
    view.unmount()
  }
})

it('版本已创建但写文档遇到 409：提示并通知编辑器进入冲突状态', async () => {
  const onConflict = vi.fn()
  const view = await mountPanel(onConflict)
  const warning = vi.spyOn(ElMessage, 'warning').mockImplementation(() => undefined as any)
  const error = vi.spyOn(ElMessage, 'error').mockImplementation(() => undefined as any)
  try {
    mocks.documentStore.updateDocument.mockRejectedValue(
      Object.assign(new Error('Request failed with status code 409'), { response: { status: 409 } }),
    )
    view.root.querySelector<HTMLButtonElement>('.header-actions button')!.click()
    await flushMicrotasks()
    const confirm = [...document.body.querySelectorAll<HTMLButtonElement>('.el-dialog__footer button')]
      .find((button) => button.textContent?.replace(/\s/g, '') === '确定')!
    confirm.click()
    await flushMicrotasks()

    expect(mocks.versionStore.createVersion).toHaveBeenCalledOnce()
    expect(onConflict).toHaveBeenCalledOnce()
    expect(String(warning.mock.calls[0]?.[0])).toContain('版本已保存')
    expect(error).not.toHaveBeenCalled()
  } finally {
    view.unmount()
  }
})

function openCreateDialogAndConfirm(root: HTMLElement) {
  root.querySelector<HTMLButtonElement>('.header-actions button')!.click()
  return flushMicrotasks().then(() => {
    const confirm = [...document.body.querySelectorAll<HTMLButtonElement>('.el-dialog__footer button')]
      .find((button) => button.textContent?.replace(/\s/g, '') === '确定')!
    confirm.click()
    return flushMicrotasks()
  })
}

it('保存版本整个流程登记为文档的一次写入：排到这次写入时才取编辑器内容，快照与写回文档的是同一份', async () => {
  const view = await mountPanel()
  vi.spyOn(ElMessage, 'success').mockImplementation(() => undefined as any)
  try {
    // 写入队列里前面还有别的写入：任务尚未开始
    let startTask: () => unknown = () => undefined
    mocks.documentStore.runDocumentWrite.mockImplementation(
      (id: number, task: (put: (doc: unknown) => unknown) => unknown) =>
        new Promise((resolve) => {
          startTask = () => resolve(task((doc) => mocks.documentStore.updateDocument(id, doc)))
        }),
    )
    mocks.documentStore.updateDocument.mockResolvedValue({})

    await openCreateDialogAndConfirm(view.root)
    expect(mocks.documentStore.runDocumentWrite).toHaveBeenCalledWith(17, expect.any(Function))
    expect(mocks.getContent).not.toHaveBeenCalled()
    expect(mocks.versionStore.createVersion).not.toHaveBeenCalled()

    // 排队期间编辑器内容又变了：快照取的是轮到这次写入时的内容
    const latest = makeDoc('最新输入')
    mocks.getContent.mockReturnValue(latest)
    startTask()
    await flushMicrotasks()

    expect(mocks.getContent).toHaveBeenCalledOnce()
    expect(mocks.versionStore.createVersion.mock.calls[0]![0].content).toBe(latest)
    expect(mocks.documentStore.updateDocument).toHaveBeenCalledWith(17, { content: latest })
  } finally {
    view.unmount()
  }
})

it('版本创建失败：不写文档，提示失败', async () => {
  const view = await mountPanel()
  const error = vi.spyOn(ElMessage, 'error').mockImplementation(() => undefined as any)
  try {
    mocks.versionStore.createVersion.mockRejectedValue(new Error('network unavailable'))
    await openCreateDialogAndConfirm(view.root)
    expect(mocks.documentStore.updateDocument).not.toHaveBeenCalled()
    expect(String(error.mock.calls[0]?.[0])).toContain('版本保存失败')
  } finally {
    view.unmount()
  }
})

it('打开时同步文档阶段，阶段变化更新自动建议但保留手动输入', async () => {
  mocks.versionStore.getNextVersionNo.mockImplementation((stage?: string) => stage === 'review_draft' ? '2.0' : '1.3')
  const view = await mountPanel()
  try {
    mocks.documentStore.currentDocument.stage = 'review_draft'
    view.root.querySelector<HTMLButtonElement>('.header-actions button')!.click()
    await flushMicrotasks()
    const dialog = document.body.querySelector<HTMLElement>('.el-dialog')!
    const input = dialog.querySelector<HTMLInputElement>('.el-input input')!
    expect(input.value).toBe('2.0')
    expect(mocks.versionStore.getNextVersionNo).toHaveBeenLastCalledWith('review_draft')
    const selectStage = async (label: string) => {
      dialog.querySelector<HTMLElement>('.el-select')!.click()
      await flushMicrotasks()
      const option = [...document.body.querySelectorAll<HTMLElement>('.el-select-dropdown__item')]
        .find(item => item.textContent?.trim() === label)!
      option.click()
      await flushMicrotasks()
    }
    await selectStage('工作草案')
    expect(input.value).toBe('1.3')
    input.value = '7.7'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await flushMicrotasks()
    await selectStage('送审稿')
    expect(input.value).toBe('7.7')
  } finally {
    mocks.documentStore.currentDocument.stage = 'working_draft'
    mocks.versionStore.getNextVersionNo.mockImplementation(() => '1.3')
    view.unmount()
  }
})
