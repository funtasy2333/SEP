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

const TWIPS_PER_CHAR = 210
const HANGING_INDENT_TWIPS = 420
/** 正文竖排版心宽度（165 mm，与 styles.ts / tableColumnWidths.ts 字面值一致）。 */
const PORTRAIT_BODY_WIDTH_TWIPS = 9355
const LARGE_OPERATORS = new Set(Array.from('∑∏∐∫∬∭∮∯∰⋀⋁⋂⋃⨀⨁⨂'))
const INTEGRAL_OPERATORS = new Set(Array.from('∫∬∭∮∯∰'))
const BINARY_OPERATORS = new Set(Array.from('=+−-±∓×·÷<>≤≥≈≠≡∼→←↔⇒⇐⇔∩∪∈∉⊂⊃⊆⊇'))
const BRACKET_PUNCTUATION = new Set(Array.from('()[]{}|,.;:!'))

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

interface OmmlNode {
  tag: string
  attrs: string
  children: Array<OmmlNode | string>
}

function decodeXmlEntities(text: string): string {
  return text.replace(/&(lt|gt|quot|apos|amp|#(\d+)|#x([0-9a-fA-F]+));/g, (_match, name: string, dec?: string, hex?: string) => {
    if (dec !== undefined) {
      const code = Number(dec)
      return Number.isSafeInteger(code) && code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : ''
    }
    if (hex !== undefined) {
      const code = Number.parseInt(hex, 16)
      return Number.isSafeInteger(code) && code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : ''
    }
    if (name === 'lt') return '<'
    if (name === 'gt') return '>'
    if (name === 'quot') return '"'
    if (name === 'apos') return '\''
    return '&'
  })
}

function parseOmmlTree(omml: string): OmmlNode | undefined {
  const tokenPattern = /<(\/?)([A-Za-z_][\w:.-]*)([^<>]*?)(\/?)>|[^<]+/g
  const roots: OmmlNode[] = []
  const stack: OmmlNode[] = []
  let cursor = 0
  let match: RegExpExecArray | null

  while ((match = tokenPattern.exec(omml))) {
    if (match.index !== cursor) return undefined
    cursor = tokenPattern.lastIndex
    const token = match[0]
    if (!token.startsWith('<')) {
      const top = stack[stack.length - 1]
      if (top) top.children.push(token)
      continue
    }
    const closing = match[1] === '/'
    const tag = match[2]!
    const attrs = match[3] ?? ''
    const selfClosing = match[4] === '/'

    if (closing) {
      const popped = stack.pop()
      if (!popped || popped.tag !== tag) return undefined
      continue
    }

    const node: OmmlNode = { tag, attrs, children: [] }
    const parent = stack[stack.length - 1]
    if (parent) parent.children.push(node)
    else roots.push(node)

    if (!selfClosing) stack.push(node)
  }

  if (cursor !== omml.length || stack.length !== 0 || roots.length !== 1) return undefined
  return roots[0]
}

function elementChildren(node: OmmlNode): OmmlNode[] {
  return node.children.filter((child): child is OmmlNode => typeof child !== 'string')
}

function findOmmlChild(node: OmmlNode, tag: string): OmmlNode | undefined {
  return elementChildren(node).find((child) => child.tag === tag)
}

function findOmmlChildren(node: OmmlNode, tag: string): OmmlNode[] {
  return elementChildren(node).filter((child) => child.tag === tag)
}

function ommlAttrVal(node: OmmlNode | undefined, childTag: string): string | undefined {
  const child = node ? findOmmlChild(node, childTag) : undefined
  if (!child) return undefined
  const m = /\bm:val="([^"]*)"/.exec(child.attrs)
  return m ? decodeXmlEntities(m[1]!) : undefined
}

function ommlTextContent(node: OmmlNode): string {
  let out = ''
  for (const child of node.children) {
    out += typeof child === 'string' ? decodeXmlEntities(child) : ommlTextContent(child)
  }
  return out
}

function displayCharWidth(char: string): number {
  const code = char.codePointAt(0)!
  if (code === 0x2001 || code === 0x2003 || code === 0x3000) return 1.0
  if (code === 0x2000 || code === 0x2002) return 0.5
  if (code === 0x0020 || code === 0x00a0) return 0.35
  if ((code >= 0x2004 && code <= 0x200a) || code === 0x202f || code === 0x205f) return 0.25
  if (/[\u2e80-\u9fff\uf900-\ufaff\uff00-\uffef]/u.test(char)) return 1.0
  if (LARGE_OPERATORS.has(char)) return 1.3
  if (BINARY_OPERATORS.has(char)) return 1.15
  if (/[A-ZΑ-Ω]/.test(char)) return 0.62
  if (BRACKET_PUNCTUATION.has(char)) return 0.4
  return 0.52
}

function measureOmmlNode(node: OmmlNode, scale: number, inFraction: boolean): number {
  if (node.tag.endsWith('Pr')) return 0

  switch (node.tag) {
    case 'm:t': {
      let sum = 0
      for (const ch of ommlTextContent(node)) sum += displayCharWidth(ch)
      return sum * scale
    }
    case 'm:oMathPara': {
      const equations = findOmmlChildren(node, 'm:oMath')
      if (equations.length === 0) {
        return elementChildren(node).reduce((sum, child) => sum + measureOmmlNode(child, scale, inFraction), 0)
      }
      return Math.max(0, ...equations.map((eq) => measureOmmlNode(eq, scale, inFraction)))
    }
    case 'm:f': {
      const fPr = findOmmlChild(node, 'm:fPr')
      const fracType = ommlAttrVal(fPr, 'm:type')
      const childScale = inFraction ? scale * 0.75 : scale
      const num = findOmmlChild(node, 'm:num')
      const den = findOmmlChild(node, 'm:den')
      const numWidth = num ? measureOmmlNode(num, childScale, true) : 0
      const denWidth = den ? measureOmmlNode(den, childScale, true) : 0
      if (fracType === 'lin') return numWidth + 0.5 * scale + denWidth
      return Math.max(numWidth, denWidth) + 0.3 * scale
    }
    case 'm:sSub': {
      const e = findOmmlChild(node, 'm:e')
      const sub = findOmmlChild(node, 'm:sub')
      return (e ? measureOmmlNode(e, scale, inFraction) : 0) + (sub ? measureOmmlNode(sub, scale * 0.72, inFraction) : 0)
    }
    case 'm:sSup': {
      const e = findOmmlChild(node, 'm:e')
      const sup = findOmmlChild(node, 'm:sup')
      return (e ? measureOmmlNode(e, scale, inFraction) : 0) + (sup ? measureOmmlNode(sup, scale * 0.72, inFraction) : 0)
    }
    case 'm:sSubSup': {
      const e = findOmmlChild(node, 'm:e')
      const sub = findOmmlChild(node, 'm:sub')
      const sup = findOmmlChild(node, 'm:sup')
      const subWidth = sub ? measureOmmlNode(sub, scale * 0.72, inFraction) : 0
      const supWidth = sup ? measureOmmlNode(sup, scale * 0.72, inFraction) : 0
      return (e ? measureOmmlNode(e, scale, inFraction) : 0) + Math.max(subWidth, supWidth)
    }
    case 'm:sPre': {
      const sub = findOmmlChild(node, 'm:sub')
      const sup = findOmmlChild(node, 'm:sup')
      const e = findOmmlChild(node, 'm:e')
      const subWidth = sub ? measureOmmlNode(sub, scale * 0.72, inFraction) : 0
      const supWidth = sup ? measureOmmlNode(sup, scale * 0.72, inFraction) : 0
      return Math.max(subWidth, supWidth) + (e ? measureOmmlNode(e, scale, inFraction) : 0)
    }
    case 'm:nary': {
      const naryPr = findOmmlChild(node, 'm:naryPr')
      const chr = ommlAttrVal(naryPr, 'm:chr') ?? '∫'
      const limLoc = ommlAttrVal(naryPr, 'm:limLoc')
      const sub = findOmmlChild(node, 'm:sub')
      const sup = findOmmlChild(node, 'm:sup')
      const e = findOmmlChild(node, 'm:e')
      const subWidth = sub ? measureOmmlNode(sub, scale * 0.72, inFraction) : 0
      const supWidth = sup ? measureOmmlNode(sup, scale * 0.72, inFraction) : 0
      const eWidth = e ? measureOmmlNode(e, scale, inFraction) : 0
      const isSubSup = limLoc === 'subSup' || (limLoc === undefined && INTEGRAL_OPERATORS.has(chr))
      const opWidth = isSubSup
        ? 1.3 * scale + Math.max(subWidth, supWidth)
        : Math.max(1.3 * scale, subWidth, supWidth)
      return opWidth + 0.2 * scale + eWidth
    }
    case 'm:limLow':
    case 'm:limUpp': {
      const e = findOmmlChild(node, 'm:e')
      const lim = findOmmlChild(node, 'm:lim')
      const eWidth = e ? measureOmmlNode(e, scale, inFraction) : 0
      const limWidth = lim ? measureOmmlNode(lim, scale * 0.72, inFraction) : 0
      return Math.max(eWidth, limWidth)
    }
    case 'm:rad': {
      const deg = findOmmlChild(node, 'm:deg')
      const e = findOmmlChild(node, 'm:e')
      const degWidth = deg ? measureOmmlNode(deg, scale * 0.6, inFraction) : 0
      const eWidth = e ? measureOmmlNode(e, scale, inFraction) : 0
      return 0.6 * scale + degWidth + eWidth
    }
    case 'm:d': {
      const dPr = findOmmlChild(node, 'm:dPr')
      const begChr = ommlAttrVal(dPr, 'm:begChr') ?? '('
      const endChr = ommlAttrVal(dPr, 'm:endChr') ?? ')'
      const items = findOmmlChildren(node, 'm:e')
      const begWidth = begChr ? 0.45 * scale : 0
      const endWidth = endChr ? 0.45 * scale : 0
      const sepWidth = Math.max(0, items.length - 1) * 0.4 * scale
      const bodyWidth = items.reduce((sum, item) => sum + measureOmmlNode(item, scale, inFraction), 0)
      return begWidth + bodyWidth + sepWidth + endWidth
    }
    case 'm:m': {
      const rows = findOmmlChildren(node, 'm:mr')
      const colWidths: number[] = []
      for (const row of rows) {
        const cells = findOmmlChildren(row, 'm:e')
        cells.forEach((cell, colIndex) => {
          const w = measureOmmlNode(cell, scale, inFraction)
          colWidths[colIndex] = Math.max(colWidths[colIndex] ?? 0, w)
        })
      }
      const colsTotal = colWidths.reduce((sum, w) => sum + w, 0)
      const colGap = Math.max(0, colWidths.length - 1) * 0.8 * scale
      return colsTotal + colGap
    }
    case 'm:eqArr': {
      const lines = findOmmlChildren(node, 'm:e')
      return Math.max(0, ...lines.map((line) => measureOmmlNode(line, scale, inFraction)))
    }
    case 'm:func': {
      const fName = findOmmlChild(node, 'm:fName')
      const e = findOmmlChild(node, 'm:e')
      return (fName ? measureOmmlNode(fName, scale, inFraction) : 0) + 0.2 * scale + (e ? measureOmmlNode(e, scale, inFraction) : 0)
    }
    default:
      return elementChildren(node).reduce((sum, child) => sum + measureOmmlNode(child, scale, inFraction), 0)
  }
}

/** 从 OMML 树估算显示模式下块级公式的排版宽度（五号汉字数）。解析失败时返回 undefined。 */
function estimateOmmlDisplayChars(omml: string): number | undefined {
  const root = parseOmmlTree(omml.trim())
  if (!root) return undefined
  return measureOmmlNode(root, 1, false)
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
  formulaInkTwips: number,
  maxWidthMm: number | undefined,
): string {
  const totalWidth = containerWidthTwips(maxWidthMm)
  const [leftWidth, centerWidth, rightWidth] = computeFormulaColumnWidths(totalWidth, formulaInkTwips, labelText)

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
  const ppr = pPr([
    ['pStyle', '<w:pStyle w:val="SesWhereItem"/>'],
    ['tabs', `<w:tabs><w:tab w:val="left" w:pos="${tabPosition}"/></w:tabs>`],
    ['ind', `<w:ind w:left="${leftIndent}" w:hanging="${tabPosition}"/>`],
  ])
  return `<w:p>${ppr}${renderInlines(item.term, ctx.labels, formulaSink(ctx))}${tabRun()}${plainRun('——')}${renderInlines(item.definition, ctx.labels, formulaSink(ctx))}</w:p>`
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
    out = numberedFormulaTable(ctx, formulaContentXml, labelText, formulaInkTwips, maxWidthMm)
  } else {
    out = emitParagraph(ctx, 'SesFormula', { jc: 'center', runsXml: formulaContentXml })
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
