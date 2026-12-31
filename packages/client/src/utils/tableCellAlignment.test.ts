// @vitest-environment happy-dom
import { Editor } from '@tiptap/core'
import { NodeSelection, TextSelection } from '@tiptap/pm/state'
import { CellSelection, setCellAttr } from '@tiptap/pm/tables'
import { afterEach, describe, expect, it } from 'vitest'
import type { PMJsonNode } from '@ses/shared'
import { createEditorExtensions } from '@/extensions/editorExtensions'
import {
  collectSelectedEditableTableCells,
  getTableCellAlignmentState,
} from './tableCellAlignment'

const editors: Editor[] = []
const hosts: HTMLElement[] = []

afterEach(() => {
  while (editors.length) editors.pop()!.destroy()
  while (hosts.length) hosts.pop()!.remove()
})

function createEditor(content: PMJsonNode, editable = true): { editor: Editor; host: HTMLElement } {
  const host = document.createElement('div')
  document.body.append(host)
  hosts.push(host)
  const editor = new Editor({
    element: host,
    editable,
    extensions: createEditorExtensions({ landscapeTablePreview: false }),
    content: content as never,
  })
  editors.push(editor)
  return { editor, host }
}

function makeRichTableDoc(): PMJsonNode {
  return {
    type: 'doc',
    content: [
      { type: 'stdParagraph', attrs: { nodeId: 'p-before' }, content: [{ type: 'text', text: '正文段落' }] },
      {
        type: 'stdTable',
        attrs: { nodeId: 'tbl-1' },
        content: [
          { type: 'tableCaption', content: [{ type: 'text', text: '对齐测试表' }] },
          {
            type: 'table',
            content: [
              {
                type: 'tableRow',
                content: [
                  {
                    type: 'tableHeader',
                    attrs: { nodeId: 'h0', unit: 'mm' },
                    content: [{ type: 'paragraph', content: [{ type: 'text', text: '序号' }] }],
                  },
                  {
                    type: 'tableHeader',
                    attrs: { nodeId: 'h1', colspan: 2 },
                    content: [{ type: 'paragraph', content: [{ type: 'text', text: '合并表头' }] }],
                  },
                ],
              },
              {
                type: 'tableRow',
                content: [
                  {
                    type: 'tableCell',
                    attrs: {
                      nodeId: 'c10',
                      rowspan: 2,
                      colwidth: [120],
                      borderTop: 2,
                      borderTopUnit: 'px',
                      borderTopStyle: 'dashed',
                      unit: 'kg',
                    },
                    content: [
                      { type: 'paragraph', content: [{ type: 'text', text: '第一段文字' }] },
                      { type: 'paragraph', content: [{ type: 'text', text: '第二段文字' }] },
                    ],
                  },
                  {
                    type: 'tableCell',
                    attrs: { nodeId: 'c11', colwidth: [150] },
                    content: [{ type: 'paragraph', content: [{ type: 'text', text: '左格' }] }],
                  },
                  {
                    type: 'tableCell',
                    attrs: { nodeId: 'c12', colwidth: [150] },
                    content: [{ type: 'paragraph', content: [{ type: 'text', text: '12.5' }] }],
                  },
                ],
              },
              {
                type: 'tableRow',
                content: [
                  {
                    type: 'tableCell',
                    attrs: { nodeId: 'c21', colwidth: [150] },
                    content: [{ type: 'paragraph', content: [{ type: 'text', text: '底左' }] }],
                  },
                  {
                    type: 'tableCell',
                    attrs: { nodeId: 'c22', colwidth: [150] },
                    content: [{ type: 'paragraph', content: [{ type: 'text', text: '底右' }] }],
                  },
                ],
              },
            ],
          },
          {
            type: 'tableNoteRow',
            content: [{ type: 'note', attrs: { nodeId: 'n1' }, content: [{ type: 'text', text: '表注' }] }],
          },
          {
            type: 'tableFootnoteRow',
            content: [{ type: 'tableFootnoteEntry', attrs: { nodeId: 'fn1' }, content: [{ type: 'text', text: '脚注' }] }],
          },
        ],
      },
    ],
  }
}

function findCellByNodeId(editor: Editor, nodeId: string): { pos: number; attrs: Record<string, unknown> } {
  let found: { pos: number; attrs: Record<string, unknown> } | null = null
  editor.state.doc.descendants((node, pos) => {
    if ((node.type.name === 'tableCell' || node.type.name === 'tableHeader') && node.attrs.nodeId === nodeId) {
      found = { pos, attrs: { ...node.attrs } }
      return false
    }
    return true
  })
  if (!found) throw new Error(`Cell not found: ${nodeId}`)
  return found
}

function findNodePosByType(editor: Editor, typeName: string): number {
  let found = -1
  editor.state.doc.descendants((node, pos) => {
    if (found < 0 && node.type.name === typeName) {
      found = pos
      return false
    }
    return true
  })
  if (found < 0) throw new Error(`Node not found: ${typeName}`)
  return found
}

function selectCellRange(editor: Editor, anchorId: string, headId: string): void {
  const anchorPos = findCellByNodeId(editor, anchorId).pos
  const headPos = findCellByNodeId(editor, headId).pos
  const sel = CellSelection.create(editor.state.doc, anchorPos, headPos)
  editor.view.dispatch(editor.state.tr.setSelection(sel))
}

function selectTextInside(editor: Editor, text: string, startOffset = 0, endOffset = 0): void {
  let targetPos = -1
  editor.state.doc.descendants((node, pos) => {
    if (targetPos < 0 && node.isText && node.text?.includes(text)) {
      targetPos = pos + node.text.indexOf(text)
      return false
    }
    return true
  })
  if (targetPos < 0) throw new Error(`Text not found: ${text}`)
  const sel = TextSelection.create(editor.state.doc, targetPos + startOffset, targetPos + endOffset)
  editor.view.dispatch(editor.state.tr.setSelection(sel))
}

describe('tableCellAlignment selection and commands', () => {
  it('表头、普通格、多段落及合并格支持 4 种水平和 3 种垂直对齐，互不干扰并保留跨度/列宽/边框/单位', () => {
    const { editor } = createEditor(makeRichTableDoc())

    // 表头：单格光标
    selectTextInside(editor, '序号', 1, 1)
    for (const align of ['left', 'center', 'right', 'justify'] as const) {
      expect(editor.commands.setCellTextAlign(align)).toBe(true)
      expect(findCellByNodeId(editor, 'h0').attrs.textAlign).toBe(align)
      expect(getTableCellAlignmentState(editor.state)).toEqual({
        enabled: true,
        textAlign: align,
        verticalAlign: null,
      })
    }
    for (const valign of ['top', 'middle', 'bottom'] as const) {
      expect(editor.commands.setCellVerticalAlign(valign)).toBe(true)
      expect(findCellByNodeId(editor, 'h0').attrs.verticalAlign).toBe(valign)
      expect(findCellByNodeId(editor, 'h0').attrs.textAlign).toBe('justify')
    }
    // 再次点击当前垂直居中状态以外的已激活项 -> 清除垂直方向，水平方向保持不变
    expect(editor.commands.toggleCellVerticalAlign('bottom')).toBe(true)
    expect(findCellByNodeId(editor, 'h0').attrs).toMatchObject({
      textAlign: 'justify',
      verticalAlign: null,
      unit: 'mm',
    })

    // 合并表头 colspan=2：仅选中部分文字也作用于整格
    selectTextInside(editor, '合并表头', 0, 2)
    expect(editor.commands.toggleCellTextAlign('center')).toBe(true)
    expect(findCellByNodeId(editor, 'h1').attrs).toMatchObject({
      colspan: 2,
      textAlign: 'center',
      verticalAlign: null,
    })

    // 多段跨行合并格 c10：选中其中部分文字仍整格生效，且保留全部既有属性
    selectTextInside(editor, '第二段文字', 0, 3)
    expect(editor.commands.setCellTextAlign('right')).toBe(true)
    expect(editor.commands.setCellVerticalAlign('bottom')).toBe(true)
    expect(findCellByNodeId(editor, 'c10').attrs).toMatchObject({
      rowspan: 2,
      colwidth: [120],
      borderTop: 2,
      borderTopUnit: 'px',
      borderTopStyle: 'dashed',
      unit: 'kg',
      textAlign: 'right',
      verticalAlign: 'bottom',
    })

    // 修改文字后保留对齐属性
    selectTextInside(editor, '第一段文字', 5, 5)
    editor.commands.insertContent('补充')
    expect(findCellByNodeId(editor, 'c10').attrs).toMatchObject({
      textAlign: 'right',
      verticalAlign: 'bottom',
    })

    // JSON 保存重开保留设置
    const saved = editor.getJSON() as PMJsonNode
    const { editor: reopened } = createEditor(saved)
    expect(findCellByNodeId(reopened, 'h0').attrs).toMatchObject({
      textAlign: 'justify',
      verticalAlign: null,
    })
    expect(findCellByNodeId(reopened, 'c10').attrs).toMatchObject({
      textAlign: 'right',
      verticalAlign: 'bottom',
    })
  })

  it('纯数字单元格设置显式 textAlign 时让出自动居中修饰，清除为 null 后恢复且不持久化 center', () => {
    const { editor, host } = createEditor(makeRichTableDoc())
    const numericTd = () => Array.from(host.querySelectorAll('td')).find(td => td.textContent?.includes('12.5'))!

    expect(numericTd().classList.contains('ses-table-cell-numeric')).toBe(true)
    expect(findCellByNodeId(editor, 'c12').attrs.textAlign).toBeNull()

    selectTextInside(editor, '12.5', 1, 1)
    expect(editor.commands.toggleCellTextAlign('right')).toBe(true)
    expect(numericTd().classList.contains('ses-table-cell-numeric')).toBe(false)
    expect(numericTd().getAttribute('style')).toContain('text-align: right')

    // 再次点击 right 清除为 null，重新跟随数字默认居中规则
    expect(editor.commands.toggleCellTextAlign('right')).toBe(true)
    expect(findCellByNodeId(editor, 'c12').attrs.textAlign).toBeNull()
    expect(numericTd().classList.contains('ses-table-cell-numeric')).toBe(true)
    expect(numericTd().getAttribute('style') ?? '').not.toContain('text-align')
  })

  it('避开 prosemirror-tables@1.8.5 多选陷阱：正反向框选混合区域（含基准格已是目标值）均全量生效、合并格去重、保留选区并可一次撤销重做', () => {
    const { editor } = createEditor(makeRichTableDoc())

    // 先构造 c11=left, c12=center, c21=bottom, c22=null
    selectTextInside(editor, '左格')
    editor.commands.setCellTextAlign('left')
    selectTextInside(editor, '12.5')
    editor.commands.setCellTextAlign('center')
    selectTextInside(editor, '底左')
    editor.commands.setCellVerticalAlign('bottom')

    // 正向框选 c11(left) -> c12(center)，基准格 c12? 在 prosemirror-tables 中 anchor=c11, head=c12，而 setCellAttr 读 head!
    selectCellRange(editor, 'c11', 'c12')
    // 验证官方 setCellAttr 确实会在基准格等于目标值时返回 false（复现陷阱）
    expect(setCellAttr('textAlign', 'center')(editor.state)).toBe(false)
    // 混合区域不高亮
    expect(getTableCellAlignmentState(editor.state)).toEqual({
      enabled: true,
      textAlign: null,
      verticalAlign: null,
    })

    // 我们的命令正向统一设为 center
    expect(editor.commands.toggleCellTextAlign('center')).toBe(true)
    expect(editor.state.selection).toBeInstanceOf(CellSelection)
    expect(findCellByNodeId(editor, 'c11').attrs.textAlign).toBe('center')
    expect(findCellByNodeId(editor, 'c12').attrs.textAlign).toBe('center')
    // 选区外不受影响
    expect(findCellByNodeId(editor, 'c21').attrs.textAlign).toBeNull()
    expect(findCellByNodeId(editor, 'c21').attrs.verticalAlign).toBe('bottom')
    expect(getTableCellAlignmentState(editor.state)).toEqual({
      enabled: true,
      textAlign: 'center',
      verticalAlign: null,
    })

    // 一次撤销还原全部选中格，一次重做再次生效
    expect(editor.commands.undo()).toBe(true)
    expect(findCellByNodeId(editor, 'c11').attrs.textAlign).toBe('left')
    expect(findCellByNodeId(editor, 'c12').attrs.textAlign).toBe('center')
    expect(editor.commands.redo()).toBe(true)
    expect(findCellByNodeId(editor, 'c11').attrs.textAlign).toBe('center')
    expect(findCellByNodeId(editor, 'c12').attrs.textAlign).toBe('center')

    // 反向框选 c12(center) -> c11(left)（先重置 c11）
    selectTextInside(editor, '左格')
    editor.commands.setCellTextAlign('left')
    selectCellRange(editor, 'c12', 'c11')
    expect(editor.commands.setCellTextAlign('center')).toBe(true)
    expect(findCellByNodeId(editor, 'c11').attrs.textAlign).toBe('center')
    expect(findCellByNodeId(editor, 'c12').attrs.textAlign).toBe('center')

    // 混合选区显式清除 setCellTextAlign(null) 即使其中一格已是 null 也必须全量清除
    selectTextInside(editor, '底左')
    editor.commands.setCellTextAlign('right')
    selectCellRange(editor, 'c21', 'c22') // c21=right, c22=null
    expect(editor.commands.setCellTextAlign(null)).toBe(true)
    expect(findCellByNodeId(editor, 'c21').attrs.textAlign).toBeNull()
    expect(findCellByNodeId(editor, 'c22').attrs.textAlign).toBeNull()

    // 框选包含跨行合并格 c10 时合并格只处理一次
    selectCellRange(editor, 'c10', 'c22')
    const collected = collectSelectedEditableTableCells(editor.state)
    const ids = collected.map(item => item.node.attrs.nodeId)
    expect(ids.filter(id => id === 'c10')).toHaveLength(1)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it.each(['stdTable', 'table'])('整选嵌套 %s 时不修改外层单元格，进入内表后只修改内格', (type) => {
    const inner = makeRichTableDoc().content!.find(node => node.type === 'stdTable')!
    const nested = type === 'stdTable' ? inner : inner.content!.find(node => node.type === 'table')!
    const { editor } = createEditor({
      type: 'doc',
      content: [{
        type: 'table',
        content: [{
          type: 'tableRow',
          content: [{ type: 'tableCell', attrs: { nodeId: 'outer' }, content: [nested] }],
        }],
      }],
    })
    const innerPos = findCellByNodeId(editor, 'outer').pos + 1
    editor.view.dispatch(editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, innerPos)))
    expect(getTableCellAlignmentState(editor.state).enabled).toBe(false)
    expect(editor.commands.toggleCellTextAlign('right')).toBe(false)
    selectTextInside(editor, '左格')
    expect(editor.commands.toggleCellTextAlign('right')).toBe(true)
    expect(findCellByNodeId(editor, 'c11').attrs.textAlign).toBe('right')
    expect(findCellByNodeId(editor, 'outer').attrs.textAlign).toBeNull()
  })

  it('组合命令内的 can() 检查不向共享事务写入对齐步骤', () => {
    const { editor } = createEditor(makeRichTableDoc())
    selectCellRange(editor, 'c11', 'c12')
    const before = editor.state.doc
    editor.commands.command(({ can, tr }) => {
      expect(can().setCellTextAlign('right')).toBe(true)
      expect(can().toggleCellTextAlign('center')).toBe(true)
      expect(can().setCellVerticalAlign('bottom')).toBe(true)
      expect(can().toggleCellVerticalAlign('top')).toBe(true)
      expect(tr.steps).toHaveLength(0)
      return true
    })
    expect(editor.state.doc.eq(before)).toBe(true)
    expect(editor.chain().setCellTextAlign('right').command(({ can }) =>
      !can().setCellTextAlign('right') && can().toggleCellTextAlign('right'),
    ).run()).toBe(true)
    expect(getTableCellAlignmentState(editor.state).textAlign).toBe('right')
  })

  it('在表题、表注、表脚注、正文、整表选中或只读态下禁用，且兼容无显式对齐属性的旧表格', () => {
    const { editor } = createEditor(makeRichTableDoc())

    for (const outsideText of ['正文段落', '对齐测试表', '表注', '脚注']) {
      selectTextInside(editor, outsideText, 0, 0)
      expect(getTableCellAlignmentState(editor.state), outsideText).toEqual({
        enabled: false,
        textAlign: null,
        verticalAlign: null,
      })
      expect(editor.commands.toggleCellTextAlign('center')).toBe(false)
    }

    const stdTablePos = findNodePosByType(editor, 'stdTable')
    editor.view.dispatch(editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, stdTablePos)))
    expect(getTableCellAlignmentState(editor.state).enabled).toBe(false)

    // 只读编辑器禁用
    const { editor: readonlyEditor } = createEditor(makeRichTableDoc(), false)
    selectTextInside(readonlyEditor, '左格')
    expect(getTableCellAlignmentState(readonlyEditor.state, readonlyEditor.isEditable).enabled).toBe(false)
    expect(readonlyEditor.commands.toggleCellTextAlign('right')).toBe(false)
  })
})
