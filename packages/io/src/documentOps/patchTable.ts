/**
 * 局部表格补丁执行器与表格布局摘要（issue #115）。
 *
 * 在保持外层 `stdTable` 唯一寻址与事务原子性的前提下，直接操作生产 PM JSON 中的
 * 单元格、行、表注（`tableNoteRow`/`tableFootnote`）、表脚注（`tableFootnoteRow`）、
 * 表题与单位，完整保留未改动格的 `colwidth`、`colspan`/`rowspan`、`style` 与 `columns`。
 *
 * 同构纯 TypeScript：不引用浏览器或 Node 专有 API，不修改入参。
 */

import katex from 'katex'
import {
  irBlocksToPm,
  irInlinesToPm,
  IRToPmError,
  normalizeAuthoringInlines,
  normalizeAuthoringTableCellContent,
  normalizeAuthoringTableRowCell,
  unsupportedFootnoteContent,
  type IRInline,
  type IRTable,
  type PMJsonNode,
} from '@ses/shared'
import { collectPmNodeIds } from './locator'
import type {
  DocumentOperationIssue,
  DocumentOperationIssueCode,
  ReadTableCellLayout,
  ReadTableLayout,
  ReadTableRowLayout,
  TablePatch,
} from './types'

export interface PmTableOriginSlot {
  kind: 'origin'
  row: number
  col: number
  cellIndex: number
  colspan: number
  rowspan: number
  cellNode: PMJsonNode
}

export interface PmTableCoveredSlot {
  kind: 'covered'
  row: number
  col: number
  originRow: number
  originCol: number
}

export type PmTableSlot = PmTableOriginSlot | PmTableCoveredSlot

export interface PmTableGrid {
  rowCount: number
  colCount: number
  rows: Array<Array<PmTableSlot | undefined>>
  colWidths: Array<number | null>
}

function issueOf(
  opIndex: number, path: string, code: DocumentOperationIssueCode, reason: string, nodeId?: string,
): DocumentOperationIssue {
  return { operationIndex: opIndex, path, code, reason, ...(nodeId ? { nodeId } : {}) }
}

/**
 * 行内公式（式中符号）的 LaTeX 必须能被 KaTeX 解析：导出端的 PDF 预渲染与 DOCX OMML 转换都基于 KaTeX，
 * 写入时拦截，避免坏符号进入文档后才在出件时降级。
 */
export function inlineFormulaLatexIssues(nodes: unknown, rootPath: string): { path: string; reason: string; nodeId?: string }[] {
  const issues: { path: string; reason: string; nodeId?: string }[] = []
  const visit = (value: unknown, path: string): void => {
    if (Array.isArray(value)) {
      value.forEach((item, index) => visit(item, `${path}[${index}]`))
      return
    }
    if (value === null || typeof value !== 'object') return
    const record = value as Record<string, unknown>
    const formula = record.formula as { id?: unknown; latex?: unknown } | undefined
    if (typeof record.text === 'string' && formula && typeof formula === 'object' && typeof formula.latex === 'string') {
      try {
        katex.renderToString(formula.latex, { displayMode: false, throwOnError: true, strict: 'ignore' })
      } catch (error) {
        const detail = error instanceof Error ? error.message.replace(/^KaTeX parse error:\s*/, '') : String(error)
        issues.push({
          path: `${path}.formula.latex`,
          reason: `行内公式的 LaTeX 无法被 KaTeX 解析：${detail}`,
          ...(typeof formula.id === 'string' ? { nodeId: formula.id } : {}),
        })
      }
      return
    }
    for (const [key, child] of Object.entries(record)) visit(child, `${path}.${key}`)
  }
  visit(nodes, rootPath)
  return issues
}

function positiveSpan(raw: unknown): number {
  return typeof raw === 'number' && Number.isInteger(raw) && raw >= 1 ? raw : 1
}

/** 根据 PM `table` 网格节点展开 0-based 逻辑坐标与合并覆盖关系。 */
export function buildPmTableGrid(tableNode: PMJsonNode): PmTableGrid {
  const pmRows = tableNode.content ?? []
  const rowCount = pmRows.length
  const rows: Array<Array<PmTableSlot | undefined>> = Array.from({ length: rowCount }, () => [])
  let colCount = 0

  for (let r = 0; r < rowCount; r += 1) {
    const pmRow = pmRows[r]!
    let col = 0
    const cells = pmRow.content ?? []
    for (let cellIndex = 0; cellIndex < cells.length; cellIndex += 1) {
      const cellNode = cells[cellIndex]!
      while (rows[r]![col]) col += 1
      const colspan = positiveSpan(cellNode.attrs?.colspan)
      const rowspan = positiveSpan(cellNode.attrs?.rowspan)

      rows[r]![col] = {
        kind: 'origin',
        row: r,
        col,
        cellIndex,
        colspan,
        rowspan,
        cellNode,
      }

      for (let rr = r; rr < r + rowspan; rr += 1) {
        if (!rows[rr]) continue
        for (let cc = col; cc < col + colspan; cc += 1) {
          if (rr === r && cc === col) continue
          if (!rows[rr]![cc]) {
            rows[rr]![cc] = {
              kind: 'covered',
              row: rr,
              col: cc,
              originRow: r,
              originCol: col,
            }
          }
        }
      }
      colCount = Math.max(colCount, col + colspan)
      col += colspan
    }
  }

  for (let r = 0; r < rowCount; r += 1) {
    colCount = Math.max(colCount, rows[r]!.length)
  }

  const colWidths: Array<number | null> = Array(colCount).fill(null)
  for (let r = 0; r < rowCount; r += 1) {
    for (let c = 0; c < colCount; c += 1) {
      const slot = rows[r]![c]
      if (!slot || slot.kind !== 'origin') continue
      const colwidth = slot.cellNode.attrs?.colwidth
      if (!Array.isArray(colwidth)) continue
      for (let offset = 0; offset < slot.colspan; offset += 1) {
        const w = colwidth[offset]
        if (typeof w === 'number' && Number.isFinite(w) && w > 0 && colWidths[c + offset] === null) {
          colWidths[c + offset] = w
        }
      }
    }
  }

  return { rowCount, colCount, rows, colWidths }
}

/** 计算有效表头行数（显式 `attrs.headerRowCount` 优先，否则按顶部全 `tableHeader` 行推算）。 */
export function resolveHeaderRowCount(stdTable: PMJsonNode, tableNode: PMJsonNode): number {
  const pmRows = tableNode.content ?? []
  const explicit = stdTable.attrs?.headerRowCount
  if (typeof explicit === 'number' && Number.isInteger(explicit) && explicit >= 0 && explicit <= pmRows.length) {
    return explicit
  }
  let count = 0
  for (const row of pmRows) {
    const cells = row.content ?? []
    if (cells.length === 0 || cells.some(c => c.type !== 'tableHeader')) break
    count += 1
  }
  return count
}

function collectNodePlainText(
  node: PMJsonNode,
  labels?: Record<string, { label?: string; refText?: string }>,
): string {
  if (node.type === 'text') return node.text ?? ''
  if (node.type === 'hardBreak') return '\n'
  if (node.type === 'formulaInline') return typeof node.attrs?.latex === 'string' ? node.attrs.latex : ''
  if (node.type === 'tableFootnoteRef') {
    const targetId = typeof node.attrs?.targetId === 'string' ? node.attrs.targetId : undefined
    const refText = targetId ? labels?.[targetId]?.refText : undefined
    return refText ? `[${refText}]` : ''
  }
  if (node.type === 'stdParagraph' || node.type === 'paragraph') {
    return (node.content ?? []).map(child => collectNodePlainText(child, labels)).join('')
  }
  if (node.type === 'stdList') {
    return (node.content ?? []).map(child => collectNodePlainText(child, labels)).join('\n')
  }
  return (node.content ?? []).map(child => collectNodePlainText(child, labels)).join('')
}

function extractCellPlainText(
  cellNode: PMJsonNode,
  labels?: Record<string, { label?: string; refText?: string }>,
): string {
  return (cellNode.content ?? [])
    .map(block => collectNodePlainText(block, labels))
    .join('\n')
}

function collectFootnoteRefOrderAndCounts(stdTable: PMJsonNode): {
  order: string[]
  counts: Map<string, number>
} {
  const order: string[] = []
  const seen = new Set<string>()
  const counts = new Map<string, number>()

  const visit = (node: PMJsonNode) => {
    if (node.type === 'tableFootnoteRow' || node.type === 'stdTable') return
    if (node.type === 'tableFootnoteRef') {
      const targetId = typeof node.attrs?.targetId === 'string' ? node.attrs.targetId : ''
      if (targetId) {
        counts.set(targetId, (counts.get(targetId) ?? 0) + 1)
        if (!seen.has(targetId)) {
          seen.add(targetId)
          order.push(targetId)
        }
      }
      return
    }
    for (const child of node.content ?? []) visit(child)
  }

  for (const child of stdTable.content ?? []) visit(child)
  return { order, counts }
}

/** 为 `readNode` 构建只读 `tableLayout`，显式回显 0-based 坐标、合并覆盖映射、表注与表脚注。 */
export function buildTableLayout(
  stdTable: PMJsonNode,
  irTable: IRTable,
  labels: Record<string, { label?: string; refText?: string }>,
): ReadTableLayout | undefined {
  const tableNode = stdTable.content?.find(child => child.type === 'table')
  if (!tableNode) return undefined
  const grid = buildPmTableGrid(tableNode)
  const headerRowCount = resolveHeaderRowCount(stdTable, tableNode)
  const { counts } = collectFootnoteRefOrderAndCounts(stdTable)

  const rows: ReadTableRowLayout[] = []
  for (let r = 0; r < grid.rowCount; r += 1) {
    const cells: ReadTableCellLayout[] = []
    for (let c = 0; c < grid.colCount; c += 1) {
      const slot = grid.rows[r]![c]
      if (!slot) continue
      if (slot.kind === 'origin') {
        cells.push({
          col: c,
          colspan: slot.colspan,
          rowspan: slot.rowspan,
          header: slot.cellNode.type === 'tableHeader',
          text: extractCellPlainText(slot.cellNode, labels),
        })
      } else {
        cells.push({
          col: c,
          coveredBy: { row: slot.originRow, col: slot.originCol },
        })
      }
    }
    rows.push({ row: r, cells })
  }

function irInlinePlainText(
  run: IRInline,
  labels?: Record<string, { label?: string; refText?: string }>,
): string {
  const formula = run.formula?.latex ?? ''
  const refMarks = (run.marks ?? [])
    .filter((mark): mark is Extract<NonNullable<IRInline['marks']>[number], { type: 'tableFootnoteRef' }> =>
      mark.type === 'tableFootnoteRef')
    .map(mark => {
      const refText = labels?.[mark.targetId]?.refText
      return refText ? `[${refText}]` : ''
    })
    .join('')
  return `${run.text}${formula}${refMarks}`
}

function irInlinesPlainText(
  inlines: readonly IRInline[],
  labels?: Record<string, { label?: string; refText?: string }>,
): string {
  return inlines.map(run => irInlinePlainText(run, labels)).join('')
}

  const notes = irTable.notes.map((noteItem, index) => ({
    index,
    id: noteItem.id,
    text: noteItem.content
      .map(block => block.kind === 'paragraph' ? irInlinesPlainText(block.content, labels) : '')
      .join('\n'),
  }))

  const footnotes = (irTable.footnotes ?? []).map(fn => {
    const resolved = labels[fn.id]
    const label = resolved?.refText ?? resolved?.label
    return {
      footnoteId: fn.id,
      ...(label ? { label } : {}),
      refCount: counts.get(fn.id) ?? 0,
      text: irInlinesPlainText(fn.content, labels),
    }
  })

  return {
    rowCount: grid.rowCount,
    colCount: grid.colCount,
    headerRowCount,
    rows,
    notes,
    footnotes,
  }
}

function getTableFootnoteIdSet(stdTable: PMJsonNode): Set<string> {
  const ids = new Set<string>()
  const footnoteRow = stdTable.content?.find(child => child.type === 'tableFootnoteRow')
  if (!footnoteRow) return ids
  for (const entry of footnoteRow.content ?? []) {
    if (entry.type === 'tableFootnoteEntry' && typeof entry.attrs?.nodeId === 'string' && entry.attrs.nodeId) {
      ids.add(entry.attrs.nodeId)
    }
  }
  return ids
}

function freshId(generateId: () => string, taken: ReadonlySet<string>): string {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const id = generateId()
    if (typeof id === 'string' && id.length > 0 && !taken.has(id)) return id
  }
  throw new Error('无法生成不冲突的 nodeId：id 生成器连续返回重复或空值')
}

function stripFootnoteRefs(node: PMJsonNode, footnoteId: string, freedIds: string[]): PMJsonNode {
  if (node.type === 'tableFootnoteRow' || node.type === 'stdTable') return node
  if (!node.content) return node
  let changed = false
  const nextContent: PMJsonNode[] = []
  for (const child of node.content) {
    if (child.type === 'tableFootnoteRef' && child.attrs?.targetId === footnoteId) {
      changed = true
      if (typeof child.attrs.nodeId === 'string' && child.attrs.nodeId) {
        freedIds.push(child.attrs.nodeId)
      }
      continue
    }
    const updated = stripFootnoteRefs(child, footnoteId, freedIds)
    if (updated !== child) changed = true
    nextContent.push(updated)
  }
  return changed ? { ...node, content: nextContent } : node
}

function reorderTableFootnoteEntries(stdTable: PMJsonNode): void {
  const children = stdTable.content
  if (!children) return
  const footnoteRow = children.find(child => child.type === 'tableFootnoteRow')
  if (!footnoteRow || !footnoteRow.content || footnoteRow.content.length < 2) return
  const { order } = collectFootnoteRefOrderAndCounts(stdTable)
  const orderMap = new Map(order.map((id, idx) => [id, idx]))
  footnoteRow.content = footnoteRow.content
    .map((entry, idx) => ({
      entry,
      idx,
      rank: typeof entry.attrs?.nodeId === 'string' ? orderMap.get(entry.attrs.nodeId) : undefined,
    }))
    .sort((a, b) => {
      if (a.rank === undefined) return b.rank === undefined ? a.idx - b.idx : 1
      if (b.rank === undefined) return -1
      return a.rank - b.rank || a.idx - b.idx
    })
    .map(item => item.entry)
}

function collectUsedIdsInPm(node: PMJsonNode, target: Set<string>): void {
  collectPmNodeIds(node, target)
}

export interface ExecuteTablePatchesOptions {
  opIndex: number
  nodeId: string
  usedIds: Set<string>
  reservedIds: ReadonlySet<string>
  generateId: () => string
}

export type ExecuteTablePatchesResult =
  | { ok: true; stdTable: PMJsonNode; addedFootnoteIds: string[] }
  | { ok: false; issues: DocumentOperationIssue[] }

/**
 * 按顺序在一份克隆的 `stdTable` 上执行补丁列表；全部成功时返回新节点与新增表脚注 ID。
 */
export function executeTablePatches(
  stdTable: PMJsonNode,
  patches: readonly TablePatch[],
  options: ExecuteTablePatchesOptions,
): ExecuteTablePatchesResult {
  const { opIndex, nodeId, reservedIds, generateId } = options
  const working = JSON.parse(JSON.stringify(stdTable)) as PMJsonNode
  working.content ??= []
  const usedIds = new Set(options.usedIds)
  const initialDocIds = new Set(options.usedIds)
  const addedFootnoteIds: string[] = []

  for (let patchIdx = 0; patchIdx < patches.length; patchIdx += 1) {
    const patch = patches[patchIdx]!
    const patchPath = `operations[${opIndex}].patches[${patchIdx}]`
    const children: PMJsonNode[] = working.content!
    const tableIdx = children.findIndex(child => child.type === 'table')
    const tableNode = tableIdx >= 0 ? children[tableIdx]! : undefined

    switch (patch.action) {
      case 'set_cell': {
        if (!tableNode) {
          return { ok: false, issues: [issueOf(opIndex, patchPath, 'invalid-table-state', `表格「${nodeId}」缺少 table 网格`, nodeId)] }
        }
        const grid = buildPmTableGrid(tableNode)
        if (patch.row < 0 || patch.row >= grid.rowCount) {
          return {
            ok: false,
            issues: [issueOf(opIndex, `${patchPath}.row`, 'row-out-of-range',
              `行索引 ${patch.row} 越界（表格共 ${grid.rowCount} 行，合法范围 0~${Math.max(0, grid.rowCount - 1)}）`, nodeId)],
          }
        }
        if (patch.col < 0 || patch.col >= grid.colCount) {
          return {
            ok: false,
            issues: [issueOf(opIndex, `${patchPath}.col`, 'col-out-of-range',
              `列索引 ${patch.col} 越界（表格共 ${grid.colCount} 列，合法范围 0~${Math.max(0, grid.colCount - 1)}）`, nodeId)],
          }
        }
        const slot = grid.rows[patch.row]![patch.col]
        if (!slot) {
          return {
            ok: false,
            issues: [issueOf(opIndex, patchPath, 'col-out-of-range',
              `目标单元格 (${patch.row}, ${patch.col}) 在表格网格中不存在`, nodeId)],
          }
        }
        if (slot.kind === 'covered') {
          return {
            ok: false,
            issues: [issueOf(opIndex, patchPath, 'merged-cell-covered',
              `目标单元格 (${patch.row}, ${patch.col}) 被合并单元格主格 (${slot.originRow}, ${slot.originCol}) 覆盖，请改为操作主格 (${slot.originRow}, ${slot.originCol})`, nodeId)],
          }
        }

        const oldContentIds = new Set<string>()
        for (const child of slot.cellNode.content ?? []) collectPmNodeIds(child, oldContentIds)
        const scopedIds = new Set(usedIds)
        for (const id of oldContentIds) scopedIds.delete(id)

        const normalized = normalizeAuthoringTableCellContent(patch.content, {
          existingIds: scopedIds,
          reservedIds,
          generateId,
          rootPath: `${patchPath}.content`,
          tableFootnoteIds: getTableFootnoteIdSet(working),
        })
        if (!normalized.ok) {
          return {
            ok: false,
            issues: normalized.issues.map(item => issueOf(opIndex, item.path, item.code, item.reason, item.nodeId)),
          }
        }
        const formulaIssues = inlineFormulaLatexIssues(normalized.blocks, `${patchPath}.content`)
        if (formulaIssues.length > 0) {
          return {
            ok: false,
            issues: formulaIssues.map(item => issueOf(opIndex, item.path, 'invalid-value', item.reason, item.nodeId)),
          }
        }
        let pmBlocks: PMJsonNode[]
        try {
          pmBlocks = irBlocksToPm(normalized.blocks, `${patchPath}.content`)
        } catch (error) {
          if (!(error instanceof IRToPmError)) throw error
          return {
            ok: false,
            issues: error.diagnostics.map(item => issueOf(opIndex, item.path, 'projection-failed', item.reason, item.nodeId)),
          }
        }
        slot.cellNode.content = pmBlocks
        for (const id of oldContentIds) usedIds.delete(id)
        for (const block of pmBlocks) collectUsedIdsInPm(block, usedIds)
        break
      }

      case 'insert_row': {
        if (!tableNode) {
          return { ok: false, issues: [issueOf(opIndex, patchPath, 'invalid-table-state', `表格「${nodeId}」缺少 table 网格`, nodeId)] }
        }
        tableNode.content ??= []
        const grid = buildPmTableGrid(tableNode)
        const insertIndex = patch.at === 'end' ? grid.rowCount : patch.at
        if (insertIndex < 0 || insertIndex > grid.rowCount) {
          return {
            ok: false,
            issues: [issueOf(opIndex, `${patchPath}.at`, 'row-out-of-range',
              `插入行位置 ${insertIndex} 越界（当前共 ${grid.rowCount} 行，合法范围 0~${grid.rowCount} 或 "end"）`, nodeId)],
          }
        }
        if (insertIndex > 0 && insertIndex < grid.rowCount) {
          const blocking = grid.rows[insertIndex]!.find(
            (slot): slot is PmTableCoveredSlot => slot?.kind === 'covered' && slot.originRow < insertIndex,
          )
          if (blocking) {
            return {
              ok: false,
              issues: [issueOf(opIndex, `${patchPath}.at`, 'span-conflict',
                `在第 ${insertIndex} 行插入会穿过跨行合并单元格 (${blocking.originRow}, ${blocking.originCol})，无法插入`, nodeId)],
            }
          }
        }

        const headerCount = resolveHeaderRowCount(working, tableNode)
        const hasExplicitHeaderCount = typeof working.attrs?.headerRowCount === 'number'
          && Number.isInteger(working.attrs.headerRowCount)
        const defaultHeader = insertIndex < headerCount
        const isHeader = patch.header ?? defaultHeader
        if (patch.header === false && insertIndex < headerCount) {
          return {
            ok: false,
            issues: [issueOf(opIndex, `${patchPath}.header`, 'invalid-table-state',
              `索引 ${insertIndex} 位于表头区内（当前表头行数 ${headerCount}），不能插入非表头行`, nodeId)],
          }
        }
        if (patch.header === true && insertIndex > headerCount) {
          return {
            ok: false,
            issues: [issueOf(opIndex, `${patchPath}.header`, 'invalid-table-state',
              `表头行必须连续位于表格顶部，不能在索引 ${insertIndex} 处插入表头行（当前表头行数 ${headerCount}）`, nodeId)],
          }
        }

        const tableFootnoteIds = getTableFootnoteIdSet(working)
        const parsedCells: Array<{
          id: string
          colspan: number
          rowspan: number
          header: boolean
          pmBlocks: PMJsonNode[]
        }> = []
        const tempUsedIds = new Set(usedIds)

        for (let ci = 0; ci < patch.cells.length; ci += 1) {
          const cellPath = `${patchPath}.cells[${ci}]`
          const normalized = normalizeAuthoringTableRowCell(patch.cells[ci], {
            defaultHeader: isHeader,
            tableFootnoteIds,
            existingIds: tempUsedIds,
            reservedIds,
            generateId,
            rootPath: cellPath,
          })
          if (!normalized.ok) {
            return {
              ok: false,
              issues: normalized.issues.map(item => issueOf(opIndex, item.path, item.code, item.reason, item.nodeId)),
            }
          }
          const irCell = normalized.cell
          if (irCell.rowspan > 1) {
            return {
              ok: false,
              issues: [issueOf(opIndex, `${cellPath}.rowspan`, 'span-conflict',
                `insert_row 每次只插入单行，单元格 rowspan 必须为 1（收到 ${irCell.rowspan}）`, irCell.id)],
            }
          }
          const formulaIssues = inlineFormulaLatexIssues(irCell.content, `${cellPath}.content`)
          if (formulaIssues.length > 0) {
            return {
              ok: false,
              issues: formulaIssues.map(item => issueOf(opIndex, item.path, 'invalid-value', item.reason, item.nodeId)),
            }
          }
          let pmBlocks: PMJsonNode[]
          try {
            pmBlocks = irBlocksToPm(irCell.content, `${cellPath}.content`)
          } catch (error) {
            if (!(error instanceof IRToPmError)) throw error
            return {
              ok: false,
              issues: error.diagnostics.map(item => issueOf(opIndex, item.path, 'projection-failed', item.reason, item.nodeId)),
            }
          }
          tempUsedIds.add(irCell.id)
          for (const block of pmBlocks) collectUsedIdsInPm(block, tempUsedIds)
          parsedCells.push({
            id: irCell.id,
            colspan: irCell.colspan,
            rowspan: 1,
            header: irCell.header,
            pmBlocks,
          })
        }

        const totalCols = parsedCells.reduce((sum, cell) => sum + cell.colspan, 0)
        if (grid.colCount > 0 && totalCols !== grid.colCount) {
          return {
            ok: false,
            issues: [issueOf(opIndex, `${patchPath}.cells`, 'span-conflict',
              `新行共占 ${totalCols} 列，与表格网格的 ${grid.colCount} 列不一致`, nodeId)],
          }
        }

        let colCursor = 0
        const pmCells: PMJsonNode[] = parsedCells.map(cell => {
          const slice = grid.colWidths.slice(colCursor, colCursor + cell.colspan)
          const hasExplicitWidth = slice.length === cell.colspan && slice.some(w => typeof w === 'number' && w > 0)
          const colwidth = hasExplicitWidth
            ? slice.map(w => (typeof w === 'number' && w > 0 ? w : 0))
            : null
          colCursor += cell.colspan
          return {
            type: cell.header ? 'tableHeader' : 'tableCell',
            attrs: {
              nodeId: cell.id,
              colspan: cell.colspan,
              rowspan: 1,
              colwidth,
            },
            content: cell.pmBlocks,
          }
        })

        const rowId = freshId(generateId, tempUsedIds)
        tempUsedIds.add(rowId)
        const pmRow: PMJsonNode = {
          type: 'tableRow',
          attrs: { nodeId: rowId },
          content: pmCells,
        }
        tableNode.content.splice(insertIndex, 0, pmRow)
        for (const id of tempUsedIds) usedIds.add(id)

        if (hasExplicitHeaderCount && (insertIndex < headerCount || (insertIndex === headerCount && isHeader))) {
          working.attrs = { ...working.attrs, headerRowCount: headerCount + 1 }
        }
        break
      }

      case 'delete_row': {
        if (!tableNode) {
          return { ok: false, issues: [issueOf(opIndex, patchPath, 'invalid-table-state', `表格「${nodeId}」缺少 table 网格`, nodeId)] }
        }
        tableNode.content ??= []
        const grid = buildPmTableGrid(tableNode)
        if (patch.row < 0 || patch.row >= grid.rowCount) {
          return {
            ok: false,
            issues: [issueOf(opIndex, `${patchPath}.row`, 'row-out-of-range',
              `行索引 ${patch.row} 越界（表格共 ${grid.rowCount} 行，合法范围 0~${Math.max(0, grid.rowCount - 1)}）`, nodeId)],
          }
        }
        if (grid.rowCount <= 1) {
          return {
            ok: false,
            issues: [issueOf(opIndex, `${patchPath}.row`, 'invalid-table-state',
              `表格「${nodeId}」仅剩 1 行，无法继续删除行（如需删表请使用 delete 操作）`, nodeId)],
          }
        }
        const rowSlots = grid.rows[patch.row]!
        const covered = rowSlots.find(
          (slot): slot is PmTableCoveredSlot => slot?.kind === 'covered' && slot.originRow < patch.row,
        )
        if (covered) {
          return {
            ok: false,
            issues: [issueOf(opIndex, `${patchPath}.row`, 'span-conflict',
              `第 ${patch.row} 行包含被上方合并单元格 (${covered.originRow}, ${covered.originCol}) 覆盖的单元格，无法直接删除`, nodeId)],
          }
        }
        const spanningOrigin = rowSlots.find(
          (slot): slot is PmTableOriginSlot => slot?.kind === 'origin' && slot.rowspan > 1,
        )
        if (spanningOrigin) {
          return {
            ok: false,
            issues: [issueOf(opIndex, `${patchPath}.row`, 'span-conflict',
              `第 ${patch.row} 行包含跨行合并单元格 (${spanningOrigin.row}, ${spanningOrigin.col})（rowspan=${spanningOrigin.rowspan}），无法直接删除`, nodeId)],
          }
        }

        const [removedRow] = tableNode.content.splice(patch.row, 1)
        if (removedRow) {
          for (const id of collectPmNodeIds(removedRow)) usedIds.delete(id)
        }
        if (typeof working.attrs?.headerRowCount === 'number' && Number.isInteger(working.attrs.headerRowCount)) {
          let nextHeader = working.attrs.headerRowCount
          if (patch.row < nextHeader) nextHeader = Math.max(0, nextHeader - 1)
          nextHeader = Math.min(nextHeader, tableNode.content.length)
          working.attrs = { ...working.attrs, headerRowCount: nextHeader }
        }
        break
      }

      case 'add_note': {
        const legacyIdx = children.findIndex(child => child.type === 'tableFootnote')
        const hasLegacy = legacyIdx >= 0
        const noteRowIdx = children.findIndex(child => child.type === 'tableNoteRow')
        const noteRow = noteRowIdx >= 0 ? children[noteRowIdx]! : undefined
        const notesCount = (hasLegacy ? 1 : 0) + (noteRow?.content?.length ?? 0)
        const insertIndex = patch.at === undefined || patch.at === 'end' ? notesCount : patch.at
        if (insertIndex < 0 || insertIndex > notesCount) {
          return {
            ok: false,
            issues: [issueOf(opIndex, `${patchPath}.at`, 'note-not-found',
              `表注插入位置 ${insertIndex} 越界（当前共 ${notesCount} 条表注，合法范围 0~${notesCount} 或 "end"）`, nodeId)],
          }
        }

        const normalized = normalizeAuthoringInlines(patch.content, {
          allowFormula: true,
          nonBlank: true,
          what: '表注',
          existingIds: usedIds,
          reservedIds,
          generateId,
          rootPath: `${patchPath}.content`,
        })
        if (!normalized.ok) {
          return {
            ok: false,
            issues: normalized.issues.map(item => issueOf(opIndex, item.path, item.code, item.reason, item.nodeId)),
          }
        }
        const formulaIssues = inlineFormulaLatexIssues(normalized.inlines, `${patchPath}.content`)
        if (formulaIssues.length > 0) {
          return {
            ok: false,
            issues: formulaIssues.map(item => issueOf(opIndex, item.path, 'invalid-value', item.reason, item.nodeId)),
          }
        }
        let pmInlines: PMJsonNode[]
        try {
          pmInlines = irInlinesToPm(normalized.inlines, `${patchPath}.content`)
        } catch (error) {
          if (!(error instanceof IRToPmError)) throw error
          return {
            ok: false,
            issues: error.diagnostics.map(item => issueOf(opIndex, item.path, 'projection-failed', item.reason, item.nodeId)),
          }
        }

        const newNoteId = freshId(generateId, usedIds)
        usedIds.add(newNoteId)
        for (const inline of pmInlines) collectUsedIdsInPm(inline, usedIds)
        const newNote: PMJsonNode = { type: 'note', attrs: { nodeId: newNoteId }, content: pmInlines }

        if (hasLegacy && insertIndex === 0) {
          // 兼容旧 tableFootnote 节点：插入第 0 条前将旧表注升格为 tableNoteRow 内的 note，保持编号序一致。
          const legacyNode = children.splice(legacyIdx, 1)[0]!
          const migratedNoteId = typeof legacyNode.attrs?.nodeId === 'string' && legacyNode.attrs.nodeId
            ? legacyNode.attrs.nodeId
            : freshId(generateId, usedIds)
          usedIds.add(migratedNoteId)
          const migratedNote: PMJsonNode = {
            type: 'note',
            attrs: { nodeId: migratedNoteId },
            content: legacyNode.content ?? [],
          }
          const currentNoteRowIdx = children.findIndex(child => child.type === 'tableNoteRow')
          if (currentNoteRowIdx >= 0) {
            const currentNoteRow = children[currentNoteRowIdx]!
            currentNoteRow.content ??= []
            currentNoteRow.content.unshift(newNote, migratedNote)
          } else {
            const footnoteRowIdx = children.findIndex(child => child.type === 'tableFootnoteRow')
            const insertRowAt = footnoteRowIdx >= 0 ? footnoteRowIdx : children.length
            children.splice(insertRowAt, 0, { type: 'tableNoteRow', content: [newNote, migratedNote] })
          }
        } else {
          const offset = insertIndex - (hasLegacy ? 1 : 0)
          if (noteRow) {
            noteRow.content ??= []
            noteRow.content.splice(offset, 0, newNote)
          } else {
            const footnoteRowIdx = children.findIndex(child => child.type === 'tableFootnoteRow')
            const insertRowAt = footnoteRowIdx >= 0 ? footnoteRowIdx : children.length
            children.splice(insertRowAt, 0, { type: 'tableNoteRow', content: [newNote] })
          }
        }
        break
      }

      case 'update_note': {
        const legacyIdx = children.findIndex(child => child.type === 'tableFootnote')
        const hasLegacy = legacyIdx >= 0
        const noteRowIdx = children.findIndex(child => child.type === 'tableNoteRow')
        const noteRow = noteRowIdx >= 0 ? children[noteRowIdx]! : undefined
        const notesCount = (hasLegacy ? 1 : 0) + (noteRow?.content?.length ?? 0)
        if (patch.index < 0 || patch.index >= notesCount) {
          return {
            ok: false,
            issues: [issueOf(opIndex, `${patchPath}.index`, 'note-not-found',
              `表注索引 ${patch.index} 不存在（当前共 ${notesCount} 条表注）`, nodeId)],
          }
        }
        const targetNote = hasLegacy && patch.index === 0
          ? children[legacyIdx]!
          : noteRow!.content![patch.index - (hasLegacy ? 1 : 0)]!

        const oldInlineIds = new Set<string>()
        for (const inline of targetNote.content ?? []) collectPmNodeIds(inline, oldInlineIds)
        const scopedIds = new Set(usedIds)
        for (const id of oldInlineIds) scopedIds.delete(id)

        const normalized = normalizeAuthoringInlines(patch.content, {
          allowFormula: true,
          nonBlank: true,
          what: '表注',
          existingIds: scopedIds,
          reservedIds,
          generateId,
          rootPath: `${patchPath}.content`,
        })
        if (!normalized.ok) {
          return {
            ok: false,
            issues: normalized.issues.map(item => issueOf(opIndex, item.path, item.code, item.reason, item.nodeId)),
          }
        }
        const formulaIssues = inlineFormulaLatexIssues(normalized.inlines, `${patchPath}.content`)
        if (formulaIssues.length > 0) {
          return {
            ok: false,
            issues: formulaIssues.map(item => issueOf(opIndex, item.path, 'invalid-value', item.reason, item.nodeId)),
          }
        }
        let pmInlines: PMJsonNode[]
        try {
          pmInlines = irInlinesToPm(normalized.inlines, `${patchPath}.content`)
        } catch (error) {
          if (!(error instanceof IRToPmError)) throw error
          return {
            ok: false,
            issues: error.diagnostics.map(item => issueOf(opIndex, item.path, 'projection-failed', item.reason, item.nodeId)),
          }
        }

        targetNote.content = pmInlines
        for (const id of oldInlineIds) usedIds.delete(id)
        for (const inline of pmInlines) collectUsedIdsInPm(inline, usedIds)
        break
      }

      case 'delete_note': {
        const legacyIdx = children.findIndex(child => child.type === 'tableFootnote')
        const hasLegacy = legacyIdx >= 0
        const noteRowIdx = children.findIndex(child => child.type === 'tableNoteRow')
        const noteRow = noteRowIdx >= 0 ? children[noteRowIdx]! : undefined
        const notesCount = (hasLegacy ? 1 : 0) + (noteRow?.content?.length ?? 0)
        if (patch.index < 0 || patch.index >= notesCount) {
          return {
            ok: false,
            issues: [issueOf(opIndex, `${patchPath}.index`, 'note-not-found',
              `表注索引 ${patch.index} 不存在（当前共 ${notesCount} 条表注）`, nodeId)],
          }
        }
        if (hasLegacy && patch.index === 0) {
          const [removed] = children.splice(legacyIdx, 1)
          if (removed) for (const id of collectPmNodeIds(removed)) usedIds.delete(id)
        } else {
          const targetIdx = patch.index - (hasLegacy ? 1 : 0)
          const [removed] = noteRow!.content!.splice(targetIdx, 1)
          if (removed) for (const id of collectPmNodeIds(removed)) usedIds.delete(id)
          if (noteRow!.content!.length === 0) {
            children.splice(noteRowIdx, 1)
          }
        }
        break
      }

      case 'add_footnote': {
        let footnoteId: string
        if (patch.id !== undefined) {
          if (reservedIds.has(patch.id)) {
            return {
              ok: false,
              issues: [issueOf(opIndex, `${patchPath}.id`, 'invalid-id',
                `id「${patch.id}」是保留的容器名，不能用作表脚注 id`, patch.id)],
            }
          }
          if (usedIds.has(patch.id)) {
            const code: DocumentOperationIssueCode = initialDocIds.has(patch.id) ? 'id-conflict' : 'duplicate-id'
            return {
              ok: false,
              issues: [issueOf(opIndex, `${patchPath}.id`, code,
                `表脚注 id「${patch.id}」已被占用，请换一个或省略以自动生成`, patch.id)],
            }
          }
          footnoteId = patch.id
        } else {
          footnoteId = freshId(generateId, usedIds)
        }

        const reservedForBody = new Set(usedIds)
        reservedForBody.add(footnoteId)
        const normalized = normalizeAuthoringInlines(patch.content, {
          allowFormula: false,
          nonBlank: true,
          what: '表脚注',
          existingIds: reservedForBody,
          reservedIds,
          generateId,
          rootPath: `${patchPath}.content`,
        })
        if (!normalized.ok) {
          return {
            ok: false,
            issues: normalized.issues.map(item => issueOf(opIndex, item.path, item.code, item.reason, item.nodeId)),
          }
        }
        let pmInlines: PMJsonNode[]
        try {
          pmInlines = irInlinesToPm(normalized.inlines, `${patchPath}.content`)
        } catch (error) {
          if (!(error instanceof IRToPmError)) throw error
          return {
            ok: false,
            issues: error.diagnostics.map(item => issueOf(opIndex, item.path, 'projection-failed', item.reason, item.nodeId)),
          }
        }
        const unsupported = unsupportedFootnoteContent(pmInlines)
        if (unsupported) {
          return {
            ok: false,
            issues: [issueOf(opIndex, `${patchPath}.content`, 'inline-projection',
              `表脚注内容无法完整保存并重开：${unsupported}`, footnoteId)],
          }
        }

        const entry: PMJsonNode = {
          type: 'tableFootnoteEntry',
          attrs: { nodeId: footnoteId },
          content: pmInlines,
        }
        const footnoteRowIdx = children.findIndex(child => child.type === 'tableFootnoteRow')
        if (footnoteRowIdx >= 0) {
          children[footnoteRowIdx]!.content ??= []
          children[footnoteRowIdx]!.content!.push(entry)
        } else {
          children.push({ type: 'tableFootnoteRow', content: [entry] })
        }
        usedIds.add(footnoteId)
        for (const inline of pmInlines) collectUsedIdsInPm(inline, usedIds)
        addedFootnoteIds.push(footnoteId)
        break
      }

      case 'update_footnote': {
        const footnoteRow = children.find(child => child.type === 'tableFootnoteRow')
        const entry = footnoteRow?.content?.find(
          item => item.type === 'tableFootnoteEntry' && item.attrs?.nodeId === patch.footnoteId,
        )
        if (!entry) {
          return {
            ok: false,
            issues: [issueOf(opIndex, `${patchPath}.footnoteId`, 'footnote-not-found',
              `表格「${nodeId}」中不存在 id 为「${patch.footnoteId}」的表脚注`, patch.footnoteId)],
          }
        }

        const oldInlineIds = new Set<string>()
        for (const inline of entry.content ?? []) collectPmNodeIds(inline, oldInlineIds)
        const scopedIds = new Set(usedIds)
        for (const id of oldInlineIds) scopedIds.delete(id)

        const normalized = normalizeAuthoringInlines(patch.content, {
          allowFormula: false,
          nonBlank: true,
          what: '表脚注',
          existingIds: scopedIds,
          reservedIds,
          generateId,
          rootPath: `${patchPath}.content`,
        })
        if (!normalized.ok) {
          return {
            ok: false,
            issues: normalized.issues.map(item => issueOf(opIndex, item.path, item.code, item.reason, item.nodeId)),
          }
        }
        let pmInlines: PMJsonNode[]
        try {
          pmInlines = irInlinesToPm(normalized.inlines, `${patchPath}.content`)
        } catch (error) {
          if (!(error instanceof IRToPmError)) throw error
          return {
            ok: false,
            issues: error.diagnostics.map(item => issueOf(opIndex, item.path, 'projection-failed', item.reason, item.nodeId)),
          }
        }
        const unsupported = unsupportedFootnoteContent(pmInlines)
        if (unsupported) {
          return {
            ok: false,
            issues: [issueOf(opIndex, `${patchPath}.content`, 'inline-projection',
              `表脚注内容无法完整保存并重开：${unsupported}`, patch.footnoteId)],
          }
        }

        entry.content = pmInlines
        for (const id of oldInlineIds) usedIds.delete(id)
        for (const inline of pmInlines) collectUsedIdsInPm(inline, usedIds)
        break
      }

      case 'delete_footnote': {
        const footnoteRowIdx = children.findIndex(child => child.type === 'tableFootnoteRow')
        const footnoteRow = footnoteRowIdx >= 0 ? children[footnoteRowIdx]! : undefined
        const entries = footnoteRow?.content ?? []
        const entryIdx = entries.findIndex(
          item => item.type === 'tableFootnoteEntry' && item.attrs?.nodeId === patch.footnoteId,
        )
        if (entryIdx < 0) {
          return {
            ok: false,
            issues: [issueOf(opIndex, `${patchPath}.footnoteId`, 'footnote-not-found',
              `表格「${nodeId}」中不存在 id 为「${patch.footnoteId}」的表脚注`, patch.footnoteId)],
          }
        }

        const { counts } = collectFootnoteRefOrderAndCounts(working)
        const refCount = counts.get(patch.footnoteId) ?? 0
        if (refCount > 0 && patch.removeRefs !== true) {
          return {
            ok: false,
            issues: [issueOf(opIndex, `${patchPath}.footnoteId`, 'footnote-in-use',
              `表脚注「${patch.footnoteId}」仍被表内 ${refCount} 处引用，无法直接删除；如需连同单元格引用上标一并移除，请传入 "removeRefs": true`, patch.footnoteId)],
          }
        }

        if (refCount > 0 && patch.removeRefs === true) {
          const freedRefIds: string[] = []
          working.content = children.map(child => stripFootnoteRefs(child, patch.footnoteId, freedRefIds))
          for (const id of freedRefIds) usedIds.delete(id)
        }

        const updatedChildren = working.content!
        const updatedRowIdx = updatedChildren.findIndex(child => child.type === 'tableFootnoteRow')
        const updatedRow = updatedRowIdx >= 0 ? updatedChildren[updatedRowIdx]! : undefined
        if (updatedRow && updatedRow.content) {
          const idxNow = updatedRow.content.findIndex(
            item => item.type === 'tableFootnoteEntry' && item.attrs?.nodeId === patch.footnoteId,
          )
          if (idxNow >= 0) {
            const [removed] = updatedRow.content.splice(idxNow, 1)
            if (removed) for (const id of collectPmNodeIds(removed)) usedIds.delete(id)
          }
          if (updatedRow.content.length === 0) {
            updatedChildren.splice(updatedRowIdx, 1)
          }
        }
        break
      }

      case 'set_caption': {
        if (patch.caption !== undefined) {
          const captionIdx = children.findIndex(child => child.type === 'tableCaption')
          const oldCaptionIds = new Set<string>()
          if (captionIdx >= 0) {
            for (const inline of children[captionIdx]!.content ?? []) collectPmNodeIds(inline, oldCaptionIds)
          }
          const scopedIds = new Set(usedIds)
          for (const id of oldCaptionIds) scopedIds.delete(id)

          const normalized = normalizeAuthoringInlines(patch.caption, {
            allowFormula: false,
            existingIds: scopedIds,
            reservedIds,
            generateId,
            rootPath: `${patchPath}.caption`,
          })
          if (!normalized.ok) {
            return {
              ok: false,
              issues: normalized.issues.map(item => issueOf(opIndex, item.path, item.code, item.reason, item.nodeId)),
            }
          }
          let pmInlines: PMJsonNode[]
          try {
            pmInlines = irInlinesToPm(normalized.inlines, `${patchPath}.caption`)
          } catch (error) {
            if (!(error instanceof IRToPmError)) throw error
            return {
              ok: false,
              issues: error.diagnostics.map(item => issueOf(opIndex, item.path, 'projection-failed', item.reason, item.nodeId)),
            }
          }

          if (captionIdx >= 0) {
            children[captionIdx]!.content = pmInlines
          } else {
            children.unshift({ type: 'tableCaption', content: pmInlines })
          }
          for (const id of oldCaptionIds) usedIds.delete(id)
          for (const inline of pmInlines) collectUsedIdsInPm(inline, usedIds)
        }

        if (patch.captionEn !== undefined) {
          const captionEnIdx = children.findIndex(child => child.type === 'tableCaptionEn')
          const isCleared = patch.captionEn === null
            || (typeof patch.captionEn === 'string' && patch.captionEn.trim() === '')
            || (Array.isArray(patch.captionEn) && patch.captionEn.length === 0)
          if (isCleared) {
            if (captionEnIdx >= 0) {
              const [removed] = children.splice(captionEnIdx, 1)
              if (removed) for (const id of collectPmNodeIds(removed)) usedIds.delete(id)
            }
          } else {
            const oldEnIds = new Set<string>()
            if (captionEnIdx >= 0) {
              for (const inline of children[captionEnIdx]!.content ?? []) collectPmNodeIds(inline, oldEnIds)
            }
            const scopedIds = new Set(usedIds)
            for (const id of oldEnIds) scopedIds.delete(id)

            const normalized = normalizeAuthoringInlines(patch.captionEn, {
              allowFormula: false,
              existingIds: scopedIds,
              reservedIds,
              generateId,
              rootPath: `${patchPath}.captionEn`,
            })
            if (!normalized.ok) {
              return {
                ok: false,
                issues: normalized.issues.map(item => issueOf(opIndex, item.path, item.code, item.reason, item.nodeId)),
              }
            }
            const plain = normalized.inlines.map(run => run.text).join('').trim()
            if (plain === '' && !normalized.inlines.some(run => run.marks?.some(m => m.type === 'tableFootnoteRef'))) {
              if (captionEnIdx >= 0) {
                const [removed] = children.splice(captionEnIdx, 1)
                if (removed) for (const id of collectPmNodeIds(removed)) usedIds.delete(id)
              }
            } else {
              let pmInlines: PMJsonNode[]
              try {
                pmInlines = irInlinesToPm(normalized.inlines, `${patchPath}.captionEn`)
              } catch (error) {
                if (!(error instanceof IRToPmError)) throw error
                return {
                  ok: false,
                  issues: error.diagnostics.map(item => issueOf(opIndex, item.path, 'projection-failed', item.reason, item.nodeId)),
                }
              }
              if (captionEnIdx >= 0) {
                children[captionEnIdx]!.content = pmInlines
              } else {
                const capIdx = children.findIndex(child => child.type === 'tableCaption')
                children.splice(capIdx >= 0 ? capIdx + 1 : 0, 0, { type: 'tableCaptionEn', content: pmInlines })
              }
              for (const id of oldEnIds) usedIds.delete(id)
              for (const inline of pmInlines) collectUsedIdsInPm(inline, usedIds)
            }
          }
        }
        break
      }

      case 'set_unit': {
        const nextUnit = patch.unit === null || patch.unit.trim() === '' ? null : patch.unit
        working.attrs = { ...working.attrs, unit: nextUnit }
        break
      }
    }
  }

  reorderTableFootnoteEntries(working)
  return { ok: true, stdTable: working, addedFootnoteIds }
}
