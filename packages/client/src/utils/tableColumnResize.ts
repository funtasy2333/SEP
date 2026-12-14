import type { Node as PMNode } from '@tiptap/pm/model'
import { TableMap } from '@tiptap/pm/tables'
import {
  distributeColumnWidthsByWeights,
  LANDSCAPE_PX_PER_MM,
  MIN_COL_WIDTH_PX,
} from './landscapeTable'

export function resolveEffectiveMinColWidth(
  colCount: number,
  targetWidthPx: number,
  preferredMinPx = MIN_COL_WIDTH_PX,
): number {
  if (colCount <= 0) return preferredMinPx
  return Math.max(1, Math.min(preferredMinPx, Math.floor(targetWidthPx / colCount)))
}

export function getTableGridColwidths(tableNode: PMNode): {
  colCount: number
  widths: Array<number | null>
} | null {
  let map: TableMap
  try {
    map = TableMap.get(tableNode)
  } catch {
    return null
  }
  const widths: Array<number | null> = Array(map.width).fill(null)
  tableNode.forEach((row, rowOffset) => {
    row.forEach((cell, cellOffset) => {
      const colwidth = cell.attrs.colwidth as unknown
      if (!Array.isArray(colwidth)) return
      const rect = map.findCell(rowOffset + 1 + cellOffset)
      for (let col = rect.left; col < rect.right; col += 1) {
        const w = colwidth[col - rect.left]
        if (typeof w === 'number' && Number.isFinite(w) && w > 0 && widths[col] === null) {
          widths[col] = w
        }
      }
    })
  })
  return { colCount: map.width, widths }
}

export function measureTableDomColumnWidths(
  tableEl: HTMLTableElement | null | undefined,
  colCount: number,
): number[] | null {
  if (!tableEl || colCount <= 0) return null
  const cols = Array.from(tableEl.querySelectorAll<HTMLTableColElement>(':scope > colgroup > col'))
  if (cols.length === colCount) {
    const measured = cols.map((col) => {
      const rectWidth = col.getBoundingClientRect().width
      if (Number.isFinite(rectWidth) && rectWidth > 0) return rectWidth
      const inlineWidth = col.style.width
      if (inlineWidth && inlineWidth.endsWith('px')) {
        const parsed = Number.parseFloat(inlineWidth)
        if (Number.isFinite(parsed) && parsed > 0) return parsed
      }
      return 0
    })
    if (measured.every(w => w > 0)) return measured
  }

  for (const row of Array.from(tableEl.rows)) {
    const cells = Array.from(row.cells)
    let spanTotal = 0
    const rowWidths: number[] = []
    let singleColOnly = true
    for (const cell of cells) {
      if (cell.colSpan !== 1) {
        singleColOnly = false
        break
      }
      spanTotal += 1
      rowWidths.push(cell.getBoundingClientRect().width)
    }
    if (singleColOnly && spanTotal === colCount && rowWidths.every(w => Number.isFinite(w) && w > 0)) {
      return rowWidths
    }
  }
  return null
}

export interface ResolveInitialResizeWidthsOptions {
  tableNode: PMNode
  stdTableNode?: PMNode | null
  targetWidthPx: number
  domWidths?: readonly number[] | null
  preferredMinPx?: number
}

export function resolveInitialResizeWidths(options: ResolveInitialResizeWidthsOptions): number[] {
  const {
    tableNode,
    stdTableNode,
    targetWidthPx,
    domWidths,
    preferredMinPx = MIN_COL_WIDTH_PX,
  } = options
  const info = getTableGridColwidths(tableNode)
  if (!info || info.colCount === 0) return []
  const { colCount, widths } = info
  const minW = resolveEffectiveMinColWidth(colCount, targetWidthPx, preferredMinPx)

  if (widths.every((w): w is number => typeof w === 'number' && w > 0)) {
    const rounded = widths.map(w => Math.max(minW, Math.round(w)))
    const sum = rounded.reduce((a, b) => a + b, 0)
    if (sum <= targetWidthPx) return rounded
  }

  const columns = Array.isArray(stdTableNode?.attrs?.columns)
    ? stdTableNode.attrs.columns as Array<{ width?: unknown; widthUnit?: unknown }>
    : null
  const weights = widths.map((w, idx) => {
    if (typeof w === 'number' && w > 0) return w
    const domW = domWidths?.[idx]
    if (typeof domW === 'number' && Number.isFinite(domW) && domW > 0) return domW
    const nominal = columns?.[idx]
    if (nominal && typeof nominal.width === 'number' && Number.isFinite(nominal.width) && nominal.width > 0) {
      if (nominal.widthUnit === 'mm') return nominal.width * LANDSCAPE_PX_PER_MM
      if (nominal.widthUnit === '%') return (nominal.width / 100) * targetWidthPx
      return nominal.width
    }
    return 1
  })
  return distributeColumnWidthsByWeights(weights, targetWidthPx, minW)
}

export function computeAdjacentColumnResize(
  baseWidths: readonly number[],
  leftColIndex: number,
  deltaPx: number,
  targetWidthPx: number,
  preferredMinPx = MIN_COL_WIDTH_PX,
): number[] {
  if (leftColIndex < 0 || leftColIndex >= baseWidths.length - 1) {
    return [...baseWidths]
  }
  const minW = resolveEffectiveMinColWidth(baseWidths.length, targetWidthPx, preferredMinPx)
  let widths = baseWidths.map(w => Math.max(minW, Math.round(w)))
  const total = widths.reduce((a, b) => a + b, 0)
  if (total > targetWidthPx) {
    widths = distributeColumnWidthsByWeights(widths, targetWidthPx, minW)
  }
  const left = widths[leftColIndex]!
  const right = widths[leftColIndex + 1]!
  const clampedDelta = Math.max(minW - left, Math.min(right - minW, Math.round(deltaPx)))
  widths[leftColIndex] = left + clampedDelta
  widths[leftColIndex + 1] = right - clampedDelta
  return widths
}
