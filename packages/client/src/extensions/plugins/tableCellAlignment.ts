import { Extension } from '@tiptap/core'
import { isNumericTableCellText } from '@ses/shared'
import type { Node as PMNode } from '@tiptap/pm/model'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'

const tableCellAlignmentPluginKey = new PluginKey<DecorationSet>('tableCellAlignment')

function resolveHeaderRowCount(stdTableNode: PMNode | null, tableNode: PMNode): number {
  const rowCount = tableNode.childCount
  const explicit = stdTableNode?.attrs?.headerRowCount
  if (typeof explicit === 'number' && Number.isInteger(explicit) && explicit >= 0 && explicit <= rowCount) {
    return explicit
  }
  let count = 0
  for (let r = 0; r < rowCount; r += 1) {
    const row = tableNode.child(r)
    if (row.type.name !== 'tableRow' || row.childCount === 0) break
    let allHeader = true
    for (let c = 0; c < row.childCount; c += 1) {
      if (row.child(c).type.name !== 'tableHeader') {
        allHeader = false
        break
      }
    }
    if (!allHeader) break
    count += 1
  }
  return count
}

function isNumericOnlyCellNode(cell: PMNode): boolean {
  if (cell.type.name !== 'tableCell') return false
  if (typeof cell.attrs.textAlign === 'string' && cell.attrs.textAlign.length > 0) return false
  if (cell.childCount !== 1) return false
  const block = cell.firstChild
  if (!block || (block.type.name !== 'stdParagraph' && block.type.name !== 'paragraph')) return false
  let text = ''
  let hasDisallowedAtom = false
  block.forEach((child) => {
    if (hasDisallowedAtom) return
    if (child.isText) {
      text += child.text ?? ''
    } else if (child.type.name !== 'tableFootnoteRef') {
      hasDisallowedAtom = true
    }
  })
  if (hasDisallowedAtom) return false
  return isNumericTableCellText(text)
}

function collectNumericCellDecorations(doc: PMNode): DecorationSet {
  const result: Decoration[] = []

  const scanTable = (tableNode: PMNode, tablePos: number, stdTableNode: PMNode | null) => {
    const headerRowCount = resolveHeaderRowCount(stdTableNode, tableNode)
    let rowOffset = tablePos + 1
    for (let r = 0; r < tableNode.childCount; r += 1) {
      const row = tableNode.child(r)
      if (row.type.name === 'tableRow' && r >= headerRowCount) {
        let cellOffset = rowOffset + 1
        for (let c = 0; c < row.childCount; c += 1) {
          const cell = row.child(c)
          if (isNumericOnlyCellNode(cell)) {
            result.push(Decoration.node(cellOffset, cellOffset + cell.nodeSize, { class: 'ses-table-cell-numeric' }))
          }
          cellOffset += cell.nodeSize
        }
      }
      rowOffset += row.nodeSize
    }
  }

  doc.descendants((node, pos) => {
    if (node.type.name === 'stdTable') {
      let childOffset = pos + 1
      for (let i = 0; i < node.childCount; i += 1) {
        const child = node.child(i)
        if (child.type.name === 'table') {
          scanTable(child, childOffset, node)
          break
        }
        childOffset += child.nodeSize
      }
      return false
    }
    if (node.type.name === 'table') {
      scanTable(node, pos, null)
      return false
    }
    return true
  })

  return DecorationSet.create(doc, result)
}

/**
 * 纯客户端视图修饰插件：按与 DOCX 导出（SesTableCenter / isNumericTableCellText）相同的判定规则，
 * 为纯数字普通单元格挂上 `ses-table-cell-numeric` 类，实现编辑态与导出态居中对齐一致而不污染持久化文档。
 */
export const TableCellAlignment = Extension.create({
  name: 'tableCellAlignment',

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: tableCellAlignmentPluginKey,
        state: {
          init: (_config, state) => collectNumericCellDecorations(state.doc),
          apply: (tr, previous) => (tr.docChanged ? collectNumericCellDecorations(tr.doc) : previous),
        },
        props: {
          decorations: state => tableCellAlignmentPluginKey.getState(state) ?? null,
        },
      }),
    ]
  },
})
