// @vitest-environment happy-dom
import { Editor } from '@tiptap/core'
import { columnResizingPluginKey } from '@tiptap/pm/tables'
import { describe, expect, it } from 'vitest'
import { createEditorExtensions, createLandscapeTableModalExtensions } from '../editorExtensions'
import { LANDSCAPE_TARGET_WIDTH_PX, PORTRAIT_TARGET_WIDTH_PX } from '../../utils/landscapeTable'

function mountHost() {
  const element = document.createElement('div')
  document.body.appendChild(element)
  return element
}

function makeTableDocContent(options?: {
  orientation?: 'portrait' | 'landscape'
  inLandscapeAppendix?: boolean
  colwidth?: [number, number]
  headerRowCount?: number
  cell2Attrs?: Record<string, unknown>
}) {
  const colwidth = options?.colwidth ?? [300, 324]
  const cellAttrs = (colIdx: 0 | 1, extra: Record<string, unknown> = {}) => ({
    colwidth: [colwidth[colIdx]],
    ...extra,
  })
  const stdTable = {
    type: 'stdTable',
    attrs: {
      nodeId: 'tbl-1',
      orientation: options?.orientation ?? 'portrait',
      ...(options?.headerRowCount !== undefined ? { headerRowCount: options.headerRowCount } : {}),
      columns: [
        { width: 45, widthUnit: '%' },
        { width: 55, widthUnit: '%' },
      ],
    },
    content: [
      { type: 'tableCaption', content: [{ type: 'text', text: '测试表' }] },
      {
        type: 'table',
        content: [
          {
            type: 'tableRow',
            content: [
              { type: 'tableHeader', attrs: cellAttrs(0), content: [{ type: 'stdParagraph', content: [{ type: 'text', text: '100' }] }] },
              { type: 'tableHeader', attrs: cellAttrs(1), content: [{ type: 'stdParagraph', content: [{ type: 'text', text: '说明' }] }] },
            ],
          },
          {
            type: 'tableRow',
            content: [
              { type: 'tableCell', attrs: cellAttrs(0), content: [{ type: 'stdParagraph', content: [{ type: 'text', text: '12.5 ± 0.5' }] }] },
              { type: 'tableCell', attrs: cellAttrs(1, options?.cell2Attrs), content: [{ type: 'stdParagraph', content: [{ type: 'text', text: '纯文本单元格' }] }] },
            ],
          },
          {
            type: 'tableRow',
            content: [
              { type: 'tableCell', attrs: cellAttrs(0, { textAlign: 'right' }), content: [{ type: 'stdParagraph', content: [{ type: 'text', text: '99' }] }] },
              {
                type: 'tableCell',
                attrs: cellAttrs(1),
                content: [
                  {
                    type: 'stdParagraph',
                    content: [
                      { type: 'text', text: '42' },
                      { type: 'formulaInline', attrs: { latex: 'x' } },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      },
    ],
  }

  if (options?.inLandscapeAppendix) {
    return {
      type: 'doc',
      content: [
        {
          type: 'appendix',
          attrs: { nodeId: 'app-land', orientation: 'landscape' },
          content: [
            { type: 'appendixLabel', content: [{ type: 'text', text: '附录A' }] },
            { type: 'appendixTitle', content: [{ type: 'text', text: '横向附录' }] },
            stdTable,
          ],
        },
      ],
    }
  }
  return { type: 'doc', content: [stdTable] }
}

function findCellPos(editor: Editor, textNeedles: string): number {
  let found = -1
  editor.state.doc.descendants((node, pos) => {
    if (found >= 0) return false
    if (node.type.name === 'tableHeader' || node.type.name === 'tableCell') {
      if (node.textContent === textNeedles) {
        found = pos
        return false
      }
    }
    return true
  })
  return found
}

function getColWidths(editor: Editor): Array<number[] | null> {
  const firstRow = (() => {
    let row: any = null
    editor.state.doc.descendants((node) => {
      if (!row && node.type.name === 'tableRow') {
        row = node
        return false
      }
      return true
    })
    return row
  })()
  if (!firstRow) return []
  return Array.from({ length: firstRow.childCount }, (_, idx) => firstRow.child(idx).attrs.colwidth)
}

function mockDrag(editor: Editor, handleCellPos: number, startX: number, deltaX: number) {
  editor.view.dispatch(
    editor.state.tr.setMeta(columnResizingPluginKey, { setHandle: handleCellPos }),
  )
  const targetCell = editor.view.nodeDOM(handleCellPos) as HTMLElement | null
  const mousedown = new MouseEvent('mousedown', {
    bubbles: true,
    cancelable: true,
    button: 0,
    clientX: startX,
    clientY: 10,
  })
  Object.defineProperty(mousedown, 'target', { value: targetCell ?? editor.view.dom })
  editor.view.dom.dispatchEvent(mousedown)

  window.dispatchEvent(new MouseEvent('mousemove', { clientX: startX + deltaX, buttons: 1 }))
  window.dispatchEvent(new MouseEvent('mouseup', { clientX: startX + deltaX, buttons: 0 }))
}

describe('EditorTable 有界列宽拖拽与对齐修饰 (#116)', () => {
  it('纵表相邻列重分配总宽恒为 624px，极右外边框不可拖，保留名义 columns 且支持单步撤销', () => {
    const host = mountHost()
    const editor = new Editor({
      element: host,
      extensions: createEditorExtensions(),
      content: makeTableDocContent(),
    })

    try {
      const col0Pos = findCellPos(editor, '100')
      const col1Pos = findCellPos(editor, '说明')
      expect(col0Pos).toBeGreaterThan(-1)
      expect(col1Pos).toBeGreaterThan(-1)

      // 1. 拖第 1 列与第 2 列边界 +50px -> [350, 274]
      mockDrag(editor, col0Pos, 300, 50)
      expect(getColWidths(editor)).toEqual([[350], [274]])
      expect(editor.getJSON().content![0]!.attrs?.columns).toEqual([
        { width: 45, widthUnit: '%' },
        { width: 55, widthUnit: '%' },
      ])

      // 2. 强行触发最后一列（col 1）右外边框 mousedown：被拦截，列宽不变
      mockDrag(editor, col1Pos, 624, 100)
      expect(getColWidths(editor)).toEqual([[350], [274]])

      // 3. 单步撤销恢复到初始 [300, 324]
      expect(editor.commands.undo()).toBe(true)
      expect(getColWidths(editor)).toEqual([[300], [324]])

      // 4. 非数字/数字/显式对齐/表头/inline renderCell 校验
      const domHtml = editor.view.dom.innerHTML
      // 表头 '100' 是 tableHeader，不加 ses-table-cell-numeric
      const th0 = host.querySelectorAll('th')[0]!
      expect(th0.classList.contains('ses-table-cell-numeric')).toBe(false)

      // row 1 col 0: '12.5 ± 0.5' -> ses-table-cell-numeric
      const bodyRows = host.querySelectorAll('tbody tr, tr')
      const row1Cells = bodyRows[1]!.querySelectorAll('td')
      expect(row1Cells[0]!.classList.contains('ses-table-cell-numeric')).toBe(true)
      // row 1 col 1: 纯文本不居中
      expect(row1Cells[1]!.classList.contains('ses-table-cell-numeric')).toBe(false)

      // row 2 col 0: '99' 显式设置了 textAlign: 'right' -> 跳过 numeric 类，且 renderCell 内联 text-align: right
      const row2Cells = bodyRows[2]!.querySelectorAll('td')
      expect(row2Cells[0]!.classList.contains('ses-table-cell-numeric')).toBe(false)
      expect(row2Cells[0]!.getAttribute('style')).toContain('text-align: right')

      // row 2 col 1: 含 formulaInline -> 跳过 numeric 类
      expect(row2Cells[1]!.classList.contains('ses-table-cell-numeric')).toBe(false)
      expect(domHtml.length).toBeGreaterThan(0)
    } finally {
      editor.destroy()
      host.remove()
    }
  })

  it('横向表格弹窗子编辑器即使收到无 orientation 属性或纵向表上下文也强制使用 952px 横页预算，且历史超宽表首次拖拽收敛回版心', () => {
    const host = mountHost()
    const oversizedDoc = makeTableDocContent({
      orientation: 'portrait',
      colwidth: [700, 400],
      cell2Attrs: { verticalAlign: 'bottom' },
    })
    const stdTableOnly = { type: 'doc', content: [{ ...oversizedDoc.content![0]!, content: [oversizedDoc.content![0]!.content![1]!] }] }
    const editor = new Editor({
      element: host,
      extensions: createLandscapeTableModalExtensions(),
      content: stdTableOnly,
    })

    try {
      const col0Pos = findCellPos(editor, '100')
      mockDrag(editor, col0Pos, 500, 20)
      const widths = getColWidths(editor).map(w => w?.[0] ?? 0)
      expect(widths.reduce((a, b) => a + b, 0)).toBe(LANDSCAPE_TARGET_WIDTH_PX)
      // 原 [700, 400] 按 952 收敛为 [606, 346]，再右拖 +20 -> [626, 326]
      expect(widths).toEqual([626, 326])

      // explicit verticalAlign inline style emitted by semantic.ts renderCell
      const td1 = host.querySelectorAll('td')[1]!
      expect(td1.getAttribute('style')).toContain('vertical-align: bottom')
    } finally {
      editor.destroy()
      host.remove()
    }
  })

  it('主编辑器中处于横向附录内且自身 orientation=portrait 的表，不经缩放直接拖时也按 952px 收敛', () => {
    const host = mountHost()
    const editor = new Editor({
      element: host,
      extensions: createEditorExtensions({ landscapeTablePreview: false }),
      content: makeTableDocContent({ inLandscapeAppendix: true, colwidth: [500, 500] }),
    })

    try {
      const col0Pos = findCellPos(editor, '100')
      mockDrag(editor, col0Pos, 500, 26)
      const widths = getColWidths(editor).map(w => w?.[0] ?? 0)
      expect(widths).toEqual([502, 450])
      expect(widths.reduce((a, b) => a + b, 0)).toBe(LANDSCAPE_TARGET_WIDTH_PX)
      expect(LANDSCAPE_TARGET_WIDTH_PX).toBeGreaterThan(PORTRAIT_TARGET_WIDTH_PX)
    } finally {
      editor.destroy()
      host.remove()
    }
  })
})
