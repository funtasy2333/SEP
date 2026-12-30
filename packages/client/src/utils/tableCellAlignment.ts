import {
  isCellTextAlign,
  isCellVerticalAlign,
  type CellTextAlign,
  type CellVerticalAlign,
} from '@ses/shared'
import type { Node as PMNode, ResolvedPos } from '@tiptap/pm/model'
import { NodeSelection, type EditorState, type Transaction } from '@tiptap/pm/state'
import { CellSelection } from '@tiptap/pm/tables'

export type TableCellAlignAttr = 'textAlign' | 'verticalAlign'

export interface TableCellAlignmentState {
  enabled: boolean
  textAlign: CellTextAlign | null
  verticalAlign: CellVerticalAlign | null
}

interface LocatedCell {
  node: PMNode
  pos: number
}

function isTableCellNode(node: PMNode | null | undefined): boolean {
  return Boolean(node && (node.type.name === 'tableCell' || node.type.name === 'tableHeader'))
}

function findEnclosingCell($pos: ResolvedPos): LocatedCell | null {
  for (let depth = $pos.depth; depth > 0; depth -= 1) {
    const node = $pos.node(depth)
    if (isTableCellNode(node)) return { node, pos: $pos.before(depth) }
    if (node.type.name === 'table' || node.type.name === 'stdTable') return null
  }
  return null
}

function findEnclosingTable($pos: ResolvedPos): { node: PMNode; pos: number } | null {
  for (let depth = $pos.depth; depth > 0; depth -= 1) {
    const node = $pos.node(depth)
    if (node.type.name === 'table') return { node, pos: $pos.before(depth) }
    if (node.type.name === 'stdTable') return null
  }
  return null
}

function isValidAlignValue(attr: TableCellAlignAttr, value: unknown): value is CellTextAlign | CellVerticalAlign {
  return attr === 'textAlign' ? isCellTextAlign(value) : isCellVerticalAlign(value)
}

/**
 * 收集当前选区命中的所有单元格（合并单元格按位置去重，仅处理一次）：
 * - CellSelection：使用 forEachCell 遍历全部选中格；
 * - NodeSelection：选中单元格本身，或选中单元格内部原子节点（图/公式/脚注标等）；
 * - TextSelection 等：同格返回该格（光标/部分文字/多段均作用于整格）；跨格时限定同一 table 内重叠选区的单元格。
 * 表题、表注、表脚注、正文段落或选中整张表格时返回空数组。
 */
export function collectSelectedEditableTableCells(state: EditorState): LocatedCell[] {
  const { selection } = state
  const seen = new Set<number>()
  const cells: LocatedCell[] = []
  const push = (node: PMNode, pos: number) => {
    if (!isTableCellNode(node) || seen.has(pos)) return
    seen.add(pos)
    cells.push({ node, pos })
  }

  if (selection instanceof CellSelection) {
    selection.forEachCell((node, pos) => {
      push(node, pos)
    })
    return cells
  }

  if (selection instanceof NodeSelection) {
    if (isTableCellNode(selection.node)) {
      push(selection.node, selection.from)
      return cells
    }
    const enclosing = findEnclosingCell(selection.$from)
    if (enclosing) push(enclosing.node, enclosing.pos)
    return cells
  }

  const fromCell = findEnclosingCell(selection.$from)
  const toCell = findEnclosingCell(selection.$to)
  if (!fromCell || !toCell) return []
  if (fromCell.pos === toCell.pos) return [fromCell]

  const fromTable = findEnclosingTable(selection.$from)
  const toTable = findEnclosingTable(selection.$to)
  if (!fromTable || !toTable || fromTable.pos !== toTable.pos) return []

  const tableStart = fromTable.pos + 1
  fromTable.node.descendants((node, offset) => {
    if (!isTableCellNode(node)) return true
    const pos = tableStart + offset
    const end = pos + node.nodeSize
    if (pos < selection.to && end > selection.from) {
      push(node, pos)
    }
    return false
  })
  return cells
}

function readUniformAlignment<T extends CellTextAlign | CellVerticalAlign>(
  cells: readonly LocatedCell[],
  attr: TableCellAlignAttr,
  guard: (value: unknown) => value is T,
): T | null {
  if (cells.length === 0) return null
  const first = cells[0]!.node.attrs[attr]
  if (!guard(first)) return null
  for (let i = 1; i < cells.length; i += 1) {
    if (cells[i]!.node.attrs[attr] !== first) return null
  }
  return first
}

/** 计算当前选区的对齐工具栏状态；仅在可编辑的单元格选区内启用，方向一致才返回高亮值，混合或默认返回 null。 */
export function getTableCellAlignmentState(state: EditorState, isEditable = true): TableCellAlignmentState {
  if (!isEditable) {
    return { enabled: false, textAlign: null, verticalAlign: null }
  }
  const cells = collectSelectedEditableTableCells(state)
  if (cells.length === 0) {
    return { enabled: false, textAlign: null, verticalAlign: null }
  }
  return {
    enabled: true,
    textAlign: readUniformAlignment(cells, 'textAlign', isCellTextAlign),
    verticalAlign: readUniformAlignment(cells, 'verticalAlign', isCellVerticalAlign),
  }
}

/**
 * 构建批量设置或清除单元格对齐属性的单一事务。
 * 显式遍历全部选中格而非依赖基准格（避免 prosemirror-tables setCellAttr 在基准格已等于目标值时提前返回 false）。
 */
export function buildTableCellAlignmentTransaction(
  state: EditorState,
  attr: 'textAlign',
  value: CellTextAlign | null,
): Transaction | null
export function buildTableCellAlignmentTransaction(
  state: EditorState,
  attr: 'verticalAlign',
  value: CellVerticalAlign | null,
): Transaction | null
export function buildTableCellAlignmentTransaction(
  state: EditorState,
  attr: TableCellAlignAttr,
  value: CellTextAlign | CellVerticalAlign | null,
): Transaction | null
export function buildTableCellAlignmentTransaction(
  state: EditorState,
  attr: TableCellAlignAttr,
  value: CellTextAlign | CellVerticalAlign | null,
): Transaction | null {
  if (value !== null && !isValidAlignValue(attr, value)) return null
  const cells = collectSelectedEditableTableCells(state)
  if (cells.length === 0) return null
  const tr = state.tr
  for (const { node, pos } of cells) {
    const current = node.attrs[attr] ?? null
    if (current !== value) {
      tr.setNodeAttribute(pos, attr, value)
    }
  }
  return tr.docChanged ? tr : null
}

/**
 * 构建对齐切换事务（方案 B）：若选区内全部单元格都已显式设为目标值则统一清除为 null，否则统一设为目标值。
 */
export function buildToggleTableCellAlignmentTransaction(
  state: EditorState,
  attr: 'textAlign',
  value: CellTextAlign,
): Transaction | null
export function buildToggleTableCellAlignmentTransaction(
  state: EditorState,
  attr: 'verticalAlign',
  value: CellVerticalAlign,
): Transaction | null
export function buildToggleTableCellAlignmentTransaction(
  state: EditorState,
  attr: TableCellAlignAttr,
  value: CellTextAlign | CellVerticalAlign,
): Transaction | null
export function buildToggleTableCellAlignmentTransaction(
  state: EditorState,
  attr: TableCellAlignAttr,
  value: CellTextAlign | CellVerticalAlign,
): Transaction | null {
  if (!isValidAlignValue(attr, value)) return null
  const cells = collectSelectedEditableTableCells(state)
  if (cells.length === 0) return null
  const allMatch = cells.every(({ node }) => node.attrs[attr] === value)
  return buildTableCellAlignmentTransaction(state, attr, allMatch ? null : value)
}
