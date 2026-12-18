/**
 * DOCX 公式与「式中」渲染（docs/wp7-docx-delivery.md §5.10）。
 *
 * OMML 由调用方在 client 侧生成并注入；本模块保持 shared 的同构、无浏览器依赖约束。
 */

import type { IRFormula, NodeId } from '../../../ir/types'
import { RPR_SONG } from '../numbering'
import { mmToTwips } from '../units'
import { pPr, tbl, tblBorders, tblPr, tcPr, tr, trPr } from '../xml'
import { fullWidthFormulaLabel } from '../../formulaLabel'
import { emitParagraph, formulaSink, warn, type RenderContext } from './context'
import { plainRun, renderInlines, tabRun } from './inline'
import { estimateOmmlDisplayChars } from './ommlMetrics'

const TWIPS_PER_CHAR = 210
const HANGING_INDENT_TWIPS = 420
/** 正文竖排版心宽度（165 mm，与 styles.ts / tableColumnWidths.ts 字面值一致）。 */
const PORTRAIT_BODY_WIDTH_TWIPS = 9355

const NO_BORDERS = tblBorders(
  (['top', 'left', 'bottom', 'right', 'insideH', 'insideV'] as const).map((side) => [
    side,
    `<w:${side} w:val="none" w:sz="0" w:space="0" w:color="auto"/>`,
  ]),
)

const ZERO_CELL_MAR =
  '<w:tblCellMar><w:top w:w="0" w:type="dxa"/><w:left w:w="0" w:type="dxa"/>' +
  '<w:bottom w:w="0" w:type="dxa"/><w:right w:w="0" w:type="dxa"/></w:tblCellMar>'

/** ASCII 字符按半个汉字估算，其余 Unicode 码点按一个汉字估算（§5.10）。 */
function textWidth(text: string): number {
  let width = 0
  for (const char of text) width += /^[\x00-\x7f]$/.test(char) ? 0.5 : 1
  return width
}

/** 只改变字形、不占宽度的 LaTeX 命令；其余命令（希腊字母、\max 等）按一个字符计。 */
const LATEX_STYLE_COMMANDS = new Set([
  'mathrm', 'mathit', 'mathbf', 'mathsf', 'mathtt', 'mathcal', 'mathbb', 'boldsymbol', 'text', 'textrm', 'textit',
  'operatorname', 'bar', 'hat', 'tilde', 'dot', 'ddot', 'vec', 'overline', 'underline', 'left', 'right',
])

/**
 * 宿主未提供 OMML 宽度时的保守估算（汉字宽）：脚标按全宽计，宁宽勿窄，
 * 避免制表符跳到下一个默认制表位（§5.10）。
 */
export function latexWidthFallback(latex: string): number {
  const text = latex
    .replace(/\\([A-Za-z]+)/g, (_match, name: string) => LATEX_STYLE_COMMANDS.has(name) ? '' : 'x')
    .replace(/\\./g, '')
    .replace(/[{}_^\s]/g, '')
  return textWidth(text)
}

export function computeFormulaColumnWidths(
  totalWidthTwips: number,
  formulaInkTwips: number,
  labelText: string,
): [leftWidth: number, centerWidth: number, rightWidth: number] {
  const total = Math.max(3, Math.round(totalWidthTwips))
  const labelTwips = Math.ceil(textWidth(labelText) * TWIPS_PER_CHAR)
  const minRight = Math.max(1, Math.min(Math.floor(total * 0.4), Math.max(1050, labelTwips + 420)))
  const rawCenter = Math.max(630, Math.ceil(formulaInkTwips * 1.15) + 420)

  if (rawCenter <= total - 2 * minRight) {
    const centerWidth = rawCenter
    const leftWidth = Math.floor((total - centerWidth) / 2)
    const rightWidth = total - centerWidth - leftWidth
    return [leftWidth, centerWidth, rightWidth]
  }

  const rightWidth = minRight
  const minLeft = Math.min(210, Math.max(1, Math.floor((total - rightWidth) * 0.05)))
  const maxCenter = Math.max(1, total - rightWidth - minLeft)
  const centerWidth = Math.min(rawCenter, maxCenter)
  const leftWidth = total - centerWidth - rightWidth
  return [leftWidth, centerWidth, rightWidth]
}

function wrapDisplayOmml(formulaOmml: string): string {
  const trimmed = formulaOmml.trim()
  return /^<m:oMathPara\b/.test(trimmed) ? trimmed : `<m:oMathPara>${trimmed}</m:oMathPara>`
}

function formulaLabelTabsXml(rightWidth: number): string {
  const clears = [4677, 9355]
    .filter((pos) => pos !== rightWidth)
    .map((pos) => `<w:tab w:val="clear" w:pos="${pos}"/>`)
    .join('')
  return `<w:tabs>${clears}<w:tab w:val="right" w:leader="dot" w:pos="${rightWidth}"/></w:tabs>`
}

function containerWidthTwips(maxWidthMm: number | undefined): number {
  if (maxWidthMm === undefined || maxWidthMm === 165) return PORTRAIT_BODY_WIDTH_TWIPS
  return Math.max(3, mmToTwips(maxWidthMm))
}

function numberedFormulaTable(
  ctx: RenderContext,
  formulaContentXml: string,
  labelText: string,
  totalWidth: number,
  widths: readonly [number, number, number],
): string {
  const [leftWidth, centerWidth, rightWidth] = widths

  const tblPrXml = tblPr([
    ['tblW', `<w:tblW w:w="${totalWidth}" w:type="dxa"/>`],
    ['jc', '<w:jc w:val="center"/>'],
    ['tblBorders', NO_BORDERS],
    ['tblLayout', '<w:tblLayout w:type="fixed"/>'],
    ['tblCellMar', ZERO_CELL_MAR],
  ])
  const tblGridXml = `<w:tblGrid><w:gridCol w:w="${leftWidth}"/><w:gridCol w:w="${centerWidth}"/><w:gridCol w:w="${rightWidth}"/></w:tblGrid>`

  const cell = (width: number, contentXml: string): string =>
    `<w:tc>${tcPr([['tcW', `<w:tcW w:w="${width}" w:type="dxa"/>`], ['vAlign', '<w:vAlign w:val="center"/>']])}${contentXml}</w:tc>`

  const leftXml = emitParagraph(ctx, 'SesFormula', { spacingXml: '<w:spacing w:before="0" w:after="0"/>' })
  const centerXml = emitParagraph(ctx, 'SesFormula', { jc: 'center', runsXml: formulaContentXml })
  const rightXml = emitParagraph(ctx, 'SesFormula', {
    jc: 'left',
    tabsXml: formulaLabelTabsXml(rightWidth),
    runsXml: tabRun() + plainRun(labelText, RPR_SONG),
  })

  const rowXml = tr([
    ['trPr', trPr([['cantSplit', '<w:cantSplit/>']])],
    ['tc', cell(leftWidth, leftXml)],
    ['tc', cell(centerWidth, centerXml)],
    ['tc', cell(rightWidth, rightXml)],
  ])

  return tbl([
    ['tblPr', tblPrXml],
    ['tblGrid', tblGridXml],
    ['tr', rowXml],
  ])
}

function symbolWidth(ctx: RenderContext, inlines: IRFormula['whereList'][number]['term']): number {
  let width = 0
  for (const run of inlines) {
    width += textWidth(run.text)
    if (run.formula?.latex) width += ctx.resources.formulaWidths?.[run.formula.id] ?? latexWidthFallback(run.formula.latex)
  }
  return width
}

function whereItemParagraph(
  ctx: RenderContext,
  item: IRFormula['whereList'][number],
  tabPosition: number,
): string {
  const leftIndent = tabPosition + HANGING_INDENT_TWIPS
  const runsXml =
    renderInlines(item.term, ctx.labels, formulaSink(ctx)) +
    tabRun() +
    plainRun('——') +
    renderInlines(item.definition, ctx.labels, formulaSink(ctx))
  return emitParagraph(ctx, 'SesWhereItem', {
    tabsXml: `<w:tabs><w:tab w:val="left" w:pos="${tabPosition}"/></w:tabs>`,
    indent: { left: leftIndent, hanging: tabPosition },
    runsXml,
  })
}

/**
 * 返回公式及其「式中」段落 XML。`formulaOmml` 缺失或为空时按 LaTeX 源码降级并记 warning。
 * - 无编号（或缺 label）：独立居中段落，仅含 `<m:oMathPara>`（无制表符/文本 run），让 Word 按原生显示模式排版；
 * - 有编号：1 行 3 列无边框固定布局表格，中列独占 `<m:oMathPara>` 保持显示模式，右列用点线制表位排宋体编号。
 * 本函数不创建编号：公式编号来自 Resolver 的 labels，按 §4.5 以文字输出。
 */
export function renderFormula(
  ctx: RenderContext,
  formula: IRFormula,
  formulaOmml?: string,
  maxWidthMm?: number,
): string {
  let formulaContentXml: string
  if (formulaOmml) {
    formulaContentXml = wrapDisplayOmml(formulaOmml)
  } else {
    formulaContentXml = plainRun(formula.latex)
    warn(ctx, 'formula-missing-omml', `公式 "${formula.id}" 缺少 OMML，已回退为 LaTeX 源码文本`, formula.id)
  }

  let labelText: string | undefined
  if (formula.numbered) {
    const label = ctx.labels[formula.id]?.label
    if (label === undefined) {
      warn(ctx, 'label-missing', `公式 "${formula.id}" 需要编号但 labels 中没有 label，不写编号`, formula.id)
    } else {
      labelText = fullWidthFormulaLabel(label)
    }
  }

  let out: string
  if (labelText !== undefined) {
    const inkChars = formulaOmml
      ? (estimateOmmlDisplayChars(formulaOmml) ?? latexWidthFallback(formula.latex))
      : textWidth(formula.latex)
    const formulaInkTwips = Math.ceil(inkChars * TWIPS_PER_CHAR)
    const totalWidth = containerWidthTwips(maxWidthMm)
    const widths = computeFormulaColumnWidths(totalWidth, formulaInkTwips, labelText)
    out = ctx.pageFlow.suspend(() => numberedFormulaTable(ctx, formulaContentXml, labelText, totalWidth, widths))
    ctx.pageFlow.recordParagraph('SesFormula', formulaContentXml, false, { maxWidthMm: (widths[1] * 25.4) / 1440 })
  } else {
    out = emitParagraph(ctx, 'SesFormula', { jc: 'center', runsXml: formulaContentXml, maxWidthMm })
  }

  if (formula.whereList.length > 0) {
    out += emitParagraph(ctx, 'SesWhereLabel', { runsXml: plainRun('式中：') })
    const maxSymbolWidth = Math.max(...formula.whereList.map((item) => symbolWidth(ctx, item.term)), 0)
    const tabPosition = HANGING_INDENT_TWIPS + Math.ceil(maxSymbolWidth * TWIPS_PER_CHAR) + TWIPS_PER_CHAR
    for (const item of formula.whereList) out += whereItemParagraph(ctx, item, tabPosition)
  }
  return out
}

/** 便于调用方按 IRFormula.id 查找 OMML；与宿主资源表类型保持一致。 */
export type FormulaOmmlMap = Record<NodeId, string>
