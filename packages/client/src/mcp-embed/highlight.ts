import type { Changes } from '@ses/shared'
import { Extension, type Editor } from '@tiptap/core'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view'

type Highlight = { revision: number; decorations: DecorationSet } | null
const key = new PluginKey<Highlight>('sesAiChange')

function setHighlight(view: EditorView, value: Highlight) {
  view.dispatch(view.state.tr.setMeta(key, value).setMeta('addToHistory', false).setMeta('preventUpdate', true))
}

export const AiChangeHighlight = Extension.create({
  name: 'sesAiChange',
  addProseMirrorPlugins() {
    return [new Plugin<Highlight>({
      key,
      state: {
        init: () => null,
        apply(tr, previous) {
          // 装饰只对原快照有效，本地输入、撤销、整篇重载都立即清除。
          if (tr.docChanged) return null
          const next = tr.getMeta(key)
          return next === undefined ? previous : next
        },
      },
      props: { decorations: state => key.getState(state)?.decorations },
      view() {
        let timer: ReturnType<typeof setTimeout> | undefined
        return {
          update(view, previous) {
            const active = key.getState(view.state)
            if (active === key.getState(previous)) return
            clearTimeout(timer)
            if (!active) return
            timer = setTimeout(() => {
              if (!view.isDestroyed && key.getState(view.state)?.revision === active.revision) setHighlight(view, null)
            }, 3000)
          },
          destroy() { clearTimeout(timer) },
        }
      },
    })]
  },
})

export function createChangeHighlighter(getEditor: () => Editor | undefined) {
  function clear() {
    const editor = getEditor()
    if (editor && !editor.isDestroyed && key.getState(editor.state)) setHighlight(editor.view, null)
  }

  function highlight(changes: Changes, revision: number): void {
    const editor = getEditor()
    if (!editor || editor.isDestroyed || key.getState(editor.state) === undefined) return
    const ids = new Set(changes.changedNodeIds)
    if (!ids.size) return clear()
    const { doc } = editor.state
    const nodes: Decoration[] = []
    doc.descendants((node, pos) => {
      if (ids.has(node.attrs.nodeId)) {
        nodes.push(Decoration.node(pos, pos + node.nodeSize, { class: 'ses-ai-change' }))
      }
    })
    if (!nodes.length) return clear()
    setHighlight(editor.view, { revision, decorations: DecorationSet.create(doc, nodes) })
  }

  return { highlight, clear }
}
