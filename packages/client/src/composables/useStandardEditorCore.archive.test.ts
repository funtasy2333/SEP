// @vitest-environment happy-dom
import { createApp, h, nextTick, ref } from 'vue'
import { expect, it } from 'vitest'
import { useStandardEditorCore, type StandardEditorCore } from './useStandardEditorCore'

it('rejects conversion immediately when unavailable before editor editability changes', async () => {
  const unavailable = ref(false)
  let core!: StandardEditorCore
  const root = document.createElement('div')
  document.body.append(root)
  const app = createApp({ setup() { core = useStandardEditorCore({ getUnavailable: () => unavailable.value }); return () => h('div') } })
  app.mount(root)
  try {
    await nextTick()
    const editor = core.editor.value!
    editor.commands.setContent({ type: 'doc', content: [{ type: 'chapter', content: [
      { type: 'chapterTitle', content: [{ type: 'text', text: '公式' }] },
      { type: 'formula', attrs: { nodeId: 'formula' }, content: [
        { type: 'formulaContent', content: [{ type: 'text', text: 'A=vt' }] },
        { type: 'formulaDescription', content: [{ type: 'text', text: '式中：A——面积；' }] },
      ] },
    ] }] })
    let pos = -1
    editor.state.doc.descendants((node, at) => { if (node.attrs.nodeId === 'formula') pos = at })
    editor.commands.setTextSelection(pos + 2)
    core.handleAddWhereItem()
    expect(core.whereConversion.value).not.toBeNull()
    const before = JSON.stringify(editor.getJSON())
    unavailable.value = true
    expect(editor.isEditable).toBe(true)
    core.applyWhereConversion()
    expect(JSON.stringify(editor.getJSON())).toBe(before)
    expect(core.whereConversion.value).toBeNull()
    core.handleAddWhereItem()
    expect(core.whereConversion.value).toBeNull()
    unavailable.value = false
    core.handleAddWhereItem()
    expect(core.whereConversion.value).not.toBeNull()
    editor.setEditable(false)
    core.applyWhereConversion()
    expect(JSON.stringify(editor.getJSON())).toBe(before)
  } finally { app.unmount(); root.remove() }
})


it('rejects pending math confirmation when the document becomes unavailable before editor editability changes', async () => {
  const unavailable = ref(false)
  let core!: StandardEditorCore
  const root = document.createElement('div')
  document.body.append(root)
  const app = createApp({ setup() { core = useStandardEditorCore({ getUnavailable: () => unavailable.value }); return () => h('div') } })
  app.mount(root)
  try {
    await nextTick()
    const editor = core.editor.value!
    editor.commands.setContent({ type: 'doc', content: [{ type: 'chapter', content: [
      { type: 'chapterTitle', content: [{ type: 'text', text: '公式' }] },
      { type: 'formula', attrs: { nodeId: 'formula' }, content: [{ type: 'formulaContent', content: [{ type: 'text', text: 'A=vt' }] }] },
    ] }] })
    let pos = -1
    editor.state.doc.descendants((node, at) => { if (node.attrs.nodeId === 'formula') pos = at })
    core.handleBlockFormulaEvent(new CustomEvent('formula', { detail: { mode: 'block-edit', pos, latex: 'A=vt' } }))
    expect(core.showMathDialog.value).toBe(true)
    const before = JSON.stringify(editor.getJSON())
    unavailable.value = true
    expect(editor.isEditable).toBe(true)
    core.handleMathConfirm('B=2')
    expect(JSON.stringify(editor.getJSON())).toBe(before)
  } finally { app.unmount(); root.remove() }
})

it('rejects editing menu commands immediately when unavailable, before editability changes', async () => {
  const unavailable = ref(false)
  let core!: StandardEditorCore
  const root = document.createElement('div')
  document.body.append(root)
  const app = createApp({ setup() { core = useStandardEditorCore({ getUnavailable: () => unavailable.value }); return () => h('div') } })
  app.mount(root)
  try {
    await nextTick()
    const editor = core.editor.value!
    editor.commands.setContent({ type: 'doc', content: [{ type: 'chapter', attrs: { nodeId: 'chapter' }, content: [
      { type: 'chapterTitle', content: [{ type: 'text', text: '测试章' }] },
      { type: 'stdParagraph', attrs: { nodeId: 'paragraph' }, content: [{ type: 'text', text: '正文' }] },
    ] }] })
    let pos = -1
    editor.state.doc.descendants((node, at) => { if (node.attrs.nodeId === 'paragraph') pos = at })
    editor.commands.setTextSelection(pos + 1)
    const before = JSON.stringify(editor.getJSON())
    unavailable.value = true
    expect(editor.isEditable).toBe(true)
    const actions = [
      () => core.handleInsertClause('1'),
      () => core.handleInsertClauseNoTitle('1'),
      () => core.handleInsertList('dash'),
      () => core.handleInsertNote('note'),
      () => core.handleInsertTermDef('1'),
      () => core.handleTableCommand('insert'),
      () => core.handleAddStructure('appendixNorm'),
    ]
    for (const apply of actions) {
      apply()
      expect(JSON.stringify(editor.getJSON())).toBe(before)
    }
    unavailable.value = false
    editor.setEditable(false)
    for (const apply of actions) {
      apply()
      expect(JSON.stringify(editor.getJSON())).toBe(before)
    }
  } finally { app.unmount(); root.remove() }
})
