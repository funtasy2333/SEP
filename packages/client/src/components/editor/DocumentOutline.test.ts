// @vitest-environment happy-dom
import { Editor } from '@tiptap/vue-3'
import { createApp, h, nextTick, ref } from 'vue'
import ElementPlus, { ElMessage, ElMessageBox } from 'element-plus'
import { afterEach, expect, it, vi } from 'vitest'
import type { PMJsonNode } from '@ses/shared'
import DocumentOutline from './DocumentOutline.vue'
import { createEditorExtensions } from '@/extensions/editorExtensions'
import { replaceEditorDocument } from '@/utils/editorDocument'

// 两章内容等长：互换位置后，旧位置上的节点大小不变
const chapter = (id: string, title: string): PMJsonNode => ({
  type: 'chapter', attrs: { nodeId: id }, content: [
    { type: 'chapterTitle', content: [{ type: 'text', text: title }] },
    { type: 'stdParagraph', attrs: { nodeId: `${id}-p` }, content: [{ type: 'text', text: `${title}正文` }] },
  ],
})
const doc = (...chapters: PMJsonNode[]): PMJsonNode & Record<string, unknown> => ({ type: 'doc', content: chapters })

function mountOutline(content: PMJsonNode) {
  const editor = new Editor({ extensions: createEditorExtensions(), content })
  const canvas = document.createElement('div')
  canvas.className = 'editor-content-wrapper'
  editor.mount(canvas.appendChild(document.createElement('div')))
  const root = document.createElement('div')
  document.body.append(root, canvas)
  const readOnly = ref(false)
  const app = createApp({ render: () => h(DocumentOutline, { editor, readOnly: readOnly.value }) })
  app.use(ElementPlus).mount(root)
  return {
    editor,
    readOnly,
    root,
    canvas,
    chapterIds: () => (editor.getJSON().content ?? []).filter(node => node.type === 'chapter').map(node => node.attrs?.nodeId),
    clickDelete(title: string) {
      const item = [...root.querySelectorAll<HTMLElement>('.outline-item')].find(element => element.textContent?.includes(title))!
      item.querySelector<HTMLElement>('.outline-item-delete')!.click()
    },
    destroy() { app.unmount(); root.remove(); canvas.remove(); editor.destroy() },
  }
}

function deferredConfirm() {
  let settle!: (confirmed: boolean) => void
  vi.spyOn(ElMessageBox, 'confirm').mockImplementation(() => new Promise((resolve, reject) => {
    settle = confirmed => confirmed ? resolve('confirm' as never) : reject('cancel')
  }))
  return (confirmed: boolean) => settle(confirmed)
}

afterEach(() => vi.restoreAllMocks())

it('does not delete a section when editing is locked while confirmation is open', async () => {
  const view = mountOutline(doc(chapter('a', '甲'), chapter('b', '乙')))
  const settle = deferredConfirm()
  try {
    await nextTick()
    view.clickDelete('甲')
    view.editor.setEditable(false)
    settle(true)
    await new Promise(resolve => setTimeout(resolve))
    expect(view.chapterIds()).toEqual(['a', 'b'])
  } finally { view.destroy() }
})

it('honors the read-only prop if a confirmation resolves before editor editability changes', async () => {
  const view = mountOutline(doc(chapter('a', '甲'), chapter('b', '乙')))
  const settle = deferredConfirm()
  try {
    await nextTick()
    view.clickDelete('甲')
    view.readOnly.value = true
    await nextTick()
    settle(true)
    await new Promise(resolve => setTimeout(resolve))
    expect(view.chapterIds()).toEqual(['a', 'b'])
  } finally { view.destroy() }
})

it('does not reorder sections if editing is locked before drop', async () => {
  const view = mountOutline(doc(chapter('a', '甲'), chapter('b', '乙')))
  try {
    await nextTick()
    const items = view.root.querySelectorAll<HTMLElement>('.outline-item')
    items[0]!.dispatchEvent(new Event('dragstart', { bubbles: true, cancelable: true }))
    view.editor.setEditable(false)
    items[1]!.dispatchEvent(new Event('drop', { bubbles: true, cancelable: true }))
    expect(view.chapterIds()).toEqual(['a', 'b'])
  } finally { view.destroy() }
})

it('hides editing controls in read-only mode while retaining outline navigation', async () => {
  const view = mountOutline(doc(chapter('a', '甲'), chapter('b', '乙')))
  try {
    view.readOnly.value = true
    await nextTick()
    const items = view.root.querySelectorAll<HTMLElement>('.outline-item')
    expect(items[0]!.getAttribute('draggable')).toBe('false')
    expect(view.root.querySelector('.outline-item-delete')).toBeNull()
    items[1]!.click()
    await nextTick()
    expect(view.editor.state.selection.$from.parent.textContent).toBe('乙')
  } finally { view.destroy() }
})

it('点击大纲中的章时将正确的标题居中，并将光标移到该标题', async () => {
  const view = mountOutline(doc(chapter('a', '甲'), chapter('b', '乙')))
  try {
    const bounds = HTMLElement.prototype.getBoundingClientRect
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      return this.matches('[data-node-id="b"] > .std-chapter-title')
        ? new DOMRect(0, 700, 600, 40)
        : bounds.call(this)
    })
    vi.spyOn(view.canvas, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 100, 600, 400))
    vi.spyOn(view.canvas, 'clientHeight', 'get').mockReturnValue(400)
    view.canvas.scrollTop = 300
    const scroll = vi.spyOn(view.canvas, 'scrollTo')
    const item = [...view.root.querySelectorAll<HTMLElement>('.outline-item')].find(element => element.textContent?.includes('乙'))!
    item.click()
    await nextTick()

    expect(view.editor.state.selection.$from.parent.textContent).toBe('乙')
    expect(scroll).toHaveBeenCalledWith({ top: 720 })
  } finally {
    view.destroy()
  }
})

it('确认删除后删掉对话框里点名的那一章', async () => {
  const view = mountOutline(doc(chapter('a', '甲'), chapter('b', '乙')))
  const settle = deferredConfirm()
  await nextTick()
  view.clickDelete('甲')
  settle(true)
  await vi.waitFor(() => expect(view.chapterIds()).toEqual(['b']))
  view.destroy()
})

it('取消确认不改动文档', async () => {
  const view = mountOutline(doc(chapter('a', '甲'), chapter('b', '乙')))
  const settle = deferredConfirm()
  await nextTick()
  view.clickDelete('甲')
  settle(false)
  await new Promise(resolve => setTimeout(resolve))
  expect(view.chapterIds()).toEqual(['a', 'b'])
  view.destroy()
})

it('确认期间外部修订把等长的两章互换位置，仍删除原先点名的那一章', async () => {
  const view = mountOutline(doc(chapter('a', '甲'), chapter('b', '乙')))
  const settle = deferredConfirm()
  await nextTick()
  view.clickDelete('甲')
  replaceEditorDocument(view.editor, doc(chapter('b', '乙'), chapter('a', '甲')))
  settle(true)
  await vi.waitFor(() => expect(view.chapterIds()).toEqual(['b']))
  view.destroy()
})

it('确认期间原章已被外部删除时不删任何内容并提示', async () => {
  const view = mountOutline(doc(chapter('a', '甲'), chapter('b', '乙')))
  const settle = deferredConfirm()
  const warning = vi.spyOn(ElMessage, 'warning').mockImplementation(() => ({ close() {} }) as never)
  await nextTick()
  view.clickDelete('甲')
  replaceEditorDocument(view.editor, doc(chapter('b', '乙'), chapter('c', '丙')))
  settle(true)
  await vi.waitFor(() => expect(warning).toHaveBeenCalled())
  expect(view.chapterIds()).toEqual(['b', 'c'])
  view.destroy()
})
