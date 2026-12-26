// @vitest-environment happy-dom
import { Editor } from '@tiptap/core'
import { afterEach, expect, it, vi } from 'vitest'
import { createEditorExtensions } from '@/extensions/editorExtensions'
import { AiChangeHighlight, createChangeHighlighter } from './highlight'

function setup() {
  vi.useFakeTimers()
  const onUpdate = vi.fn()
  const editor = new Editor({
    extensions: [...createEditorExtensions(), AiChangeHighlight],
    content: { type: 'doc', content: [{ type: 'chapter', attrs: { nodeId: 'ch' }, content: [
      { type: 'chapterTitle', content: [{ type: 'text', text: '标题' }] },
      { type: 'stdParagraph', attrs: { nodeId: 'cl-2' }, content: [{ type: 'text', text: '正文' }] },
    ] }, { type: 'paragraph', attrs: { nodeId: 'tail' } }] },
    onUpdate,
  })
  const highlighted = () => Array.from(editor.view.dom.querySelectorAll<HTMLElement>('.ses-ai-change'), el => el.dataset.nodeId)
  return { editor, highlighted, onUpdate, ...createChangeHighlighter(() => editor) }
}

afterEach(() => { vi.useRealTimers() })

it('only highlight the exact applied AI revision', () => {
  const { editor, highlight, highlighted, onUpdate } = setup()
  try {
    const before = editor.getJSON()
    highlight({ changedNodeIds: ['cl-2', 'missing'] }, 8)
    expect(highlighted()).toEqual(['cl-2'])
    vi.advanceTimersByTime(2000)
    highlight({ changedNodeIds: ['ch'] }, 9)
    vi.advanceTimersByTime(1000)
    expect(highlighted()).toEqual(['ch'])
    vi.advanceTimersByTime(2000)
    expect(highlighted()).toEqual([])
    expect(editor.getJSON()).toEqual(before)
    expect(onUpdate).not.toHaveBeenCalled()
    expect(editor.can().undo()).toBe(false)
  } finally { editor.destroy() }
})

it('清除本地编辑前的装饰，销毁时取消定时器', () => {
  const { editor, highlight, highlighted } = setup()
  vi.advanceTimersByTime(100)
  highlight({ changedNodeIds: ['cl-2'] }, 8)
  editor.commands.insertContent('修改')
  expect(highlighted()).toEqual([])
  highlight({ changedNodeIds: ['cl-2'] }, 9)
  const timers = vi.getTimerCount()
  editor.destroy()
  expect(vi.getTimerCount()).toBeLessThan(timers)
})
