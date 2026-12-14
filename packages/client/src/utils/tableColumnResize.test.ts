import { describe, expect, it } from 'vitest'
import { createEditorSchema } from '../extensions/editorSchema'
import {
  LANDSCAPE_TARGET_WIDTH_PX,
  MIN_COL_WIDTH_PX,
  PORTRAIT_TARGET_WIDTH_PX,
} from './landscapeTable'
import {
  computeAdjacentColumnResize,
  resolveEffectiveMinColWidth,
  resolveInitialResizeWidths,
} from './tableColumnResize'

const schema = createEditorSchema()

function makeTableDoc(options: {
  cols: Array<{ colwidth?: number[] | null; text?: string }>
  nominalColumns?: Array<{ width: number; widthUnit: 'mm' | '%' }> | null
  orientation?: 'portrait' | 'landscape'
}) {
  const rowCells = options.cols.map((c) =>
    schema.nodes.tableCell.create(
      { colwidth: c.colwidth ?? null },
      [schema.nodes.stdParagraph.create(null, c.text ? [schema.text(c.text)] : [])],
    ),
  )
  const stdTable = schema.nodes.stdTable.create(
    {
      orientation: options.orientation ?? 'portrait',
      columns: options.nominalColumns ?? null,
    },
    [
      schema.nodes.tableCaption.create(),
      schema.nodes.table.create(null, [schema.nodes.tableRow.create(null, rowCells)]),
    ],
  )
  return { stdTable, tableNode: stdTable.child(1) }
}

describe('tableColumnResize', () => {
  it('resolveEffectiveMinColWidth 在常规列数保留 25px，在超多列下自动收缩使总和不超过版心', () => {
    expect(resolveEffectiveMinColWidth(3, PORTRAIT_TARGET_WIDTH_PX)).toBe(MIN_COL_WIDTH_PX)
    expect(resolveEffectiveMinColWidth(24, PORTRAIT_TARGET_WIDTH_PX)).toBe(25)
    // 30 列在 624px 下，每列上限 floor(624 / 30) = 20px
    expect(resolveEffectiveMinColWidth(30, PORTRAIT_TARGET_WIDTH_PX)).toBe(20)
    expect(resolveEffectiveMinColWidth(30, PORTRAIT_TARGET_WIDTH_PX) * 30).toBeLessThanOrEqual(PORTRAIT_TARGET_WIDTH_PX)
  })

  it('resolveInitialResizeWidths 按显式合法 colwidth / DOM 实测 / 名义列宽 / 超宽收敛分别计算初始基准宽度', () => {
    // 1. 显式 colwidth 且总和 <= targetWidthPx：保留原值
    const explicitFit = makeTableDoc({
      cols: [{ colwidth: [200] }, { colwidth: [350] }],
    })
    expect(resolveInitialResizeWidths({
      tableNode: explicitFit.tableNode,
      stdTableNode: explicitFit.stdTable,
      targetWidthPx: PORTRAIT_TARGET_WIDTH_PX,
    })).toEqual([200, 350])

    // 2. 历史超宽 colwidth（sum > 624）：按原比例收敛到 624px
    const oversized = makeTableDoc({
      cols: [{ colwidth: [600] }, { colwidth: [200] }],
    })
    const converged = resolveInitialResizeWidths({
      tableNode: oversized.tableNode,
      stdTableNode: oversized.stdTable,
      targetWidthPx: PORTRAIT_TARGET_WIDTH_PX,
    })
    expect(converged).toEqual([468, 156])
    expect(converged.reduce((a, b) => a + b, 0)).toBe(PORTRAIT_TARGET_WIDTH_PX)

    // 3. 自动列宽有名义 columns（20% / 30% / 50%）无 domWidths：按名义比例占满 624px
    const nominal = makeTableDoc({
      cols: [{ colwidth: null }, { colwidth: null }, { colwidth: null }],
      nominalColumns: [
        { width: 20, widthUnit: '%' },
        { width: 30, widthUnit: '%' },
        { width: 50, widthUnit: '%' },
      ],
    })
    const fromNominal = resolveInitialResizeWidths({
      tableNode: nominal.tableNode,
      stdTableNode: nominal.stdTable,
      targetWidthPx: PORTRAIT_TARGET_WIDTH_PX,
    })
    expect(fromNominal).toEqual([125, 187, 312])
    expect(fromNominal.reduce((a, b) => a + b, 0)).toBe(PORTRAIT_TARGET_WIDTH_PX)

    // 4. 自动列宽有 DOM 实测宽度：优先沿用 DOM 实测比例分配目标版心
    const withDom = resolveInitialResizeWidths({
      tableNode: nominal.tableNode,
      stdTableNode: nominal.stdTable,
      targetWidthPx: PORTRAIT_TARGET_WIDTH_PX,
      domWidths: [300, 100, 100],
    })
    expect(withDom).toEqual([374, 125, 125])
  })

  it('computeAdjacentColumnResize 相邻增减、双向 clamp 在 MIN_COL_WIDTH_PX、最右边界空操作且总宽恒有界', () => {
    // 常规拖拽：left +30, right -30，第 3 列不受影响
    expect(computeAdjacentColumnResize([208, 208, 208], 0, 30, PORTRAIT_TARGET_WIDTH_PX)).toEqual([238, 178, 208])

    // 极端右拖：右列最小保底 25px
    const clampedRight = computeAdjacentColumnResize([208, 208, 208], 0, 500, PORTRAIT_TARGET_WIDTH_PX)
    expect(clampedRight).toEqual([391, 25, 208])
    expect(clampedRight.reduce((a, b) => a + b, 0)).toBe(PORTRAIT_TARGET_WIDTH_PX)

    // 极端左拖：左列最小保底 25px
    const clampedLeft = computeAdjacentColumnResize([208, 208, 208], 0, -500, PORTRAIT_TARGET_WIDTH_PX)
    expect(clampedLeft).toEqual([25, 391, 208])

    // 超出表格最后一列右边（leftColIndex === length - 1）不改动任何列
    expect(computeAdjacentColumnResize([208, 208, 208], 2, 100, PORTRAIT_TARGET_WIDTH_PX)).toEqual([208, 208, 208])

    // 横向目标宽度 952px 且超过 24 列时（如 30 列 -> effectiveMin=31）依然不越界
    const wide30 = Array<number>(30).fill(31)
    const wideDragged = computeAdjacentColumnResize(wide30, 0, 15, LANDSCAPE_TARGET_WIDTH_PX)
    expect(wideDragged.reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(LANDSCAPE_TARGET_WIDTH_PX)
    expect(wideDragged.every(w => w >= resolveEffectiveMinColWidth(30, LANDSCAPE_TARGET_WIDTH_PX))).toBe(true)
  })
})
