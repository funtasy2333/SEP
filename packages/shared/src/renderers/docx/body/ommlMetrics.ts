/**
 * OMML 排版宽度与标准网格行数估算（供公式列宽分配与页流估算共用）。
 *
 * 同构纯 TypeScript，不依赖浏览器或 Node 专有 API。
 */

const LARGE_OPERATORS = new Set(Array.from('∑∏∐∫∬∭∮∯∰⋀⋁⋂⋃⨀⨁⨂'))
const INTEGRAL_OPERATORS = new Set(Array.from('∫∬∭∮∯∰'))
const BINARY_OPERATORS = new Set(Array.from('=+−-±∓×·÷<>≤≥≈≠≡∼→←↔⇒⇐⇔∩∪∈∉⊂⊃⊆⊇'))
const BRACKET_PUNCTUATION = new Set(Array.from('()[]{}|,.;:!'))

const TRANSPARENT_CONTAINERS = new Set([
  'm:oMath', 'm:r', 'm:e', 'm:num', 'm:den', 'm:sub', 'm:sup', 'm:deg', 'm:fName',
])
const SCRIPT_CONTAINERS = new Set(['m:sSub', 'm:sSup', 'm:sSubSup', 'm:sPre'])
const SINGLE_LINE_WRAPPERS = new Set(['m:acc', 'm:bar', 'm:rad', 'm:func'])

interface OmmlNode {
  tag: string
  attrs: string
  children: Array<OmmlNode | string>
}

export interface OmmlMetrics {
  /** 五号汉字宽为单位的估算排版宽度 */
  widthChars: number
  /** 估算占用的标准网格行数（15.6 pt/行）：单行=1，块级简单单层分式=2 */
  lines: 1 | 2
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

function hasNonEmptyText(node: OmmlNode): boolean {
  if (node.tag === 'm:t') return ommlTextContent(node).length > 0
  return elementChildren(node).some(hasNonEmptyText)
}

function maxLinesFromChildren(children: readonly OmmlNode[], displayMode: boolean, scriptDepth: number): 1 | 2 | undefined {
  let maxLines: 1 | 2 = 1
  for (const child of children) {
    if (child.tag.endsWith('Pr')) continue
    const childLines = measureOmmlLines(child, displayMode, scriptDepth)
    if (childLines === undefined) return undefined
    if (childLines === 2) maxLines = 2
  }
  return maxLines
}

function measureOmmlLines(node: OmmlNode, displayMode: boolean, scriptDepth: number): 1 | 2 | undefined {
  if (node.tag.endsWith('Pr')) return 1
  if (node.tag === 'm:t') return 1

  if (node.tag === 'm:oMathPara') {
    const nonPr = elementChildren(node).filter((child) => !child.tag.endsWith('Pr'))
    const equations = nonPr.filter((child) => child.tag === 'm:oMath')
    if (equations.length !== 1 || nonPr.length !== 1) return undefined
    return measureOmmlLines(equations[0]!, displayMode, scriptDepth)
  }

  if (TRANSPARENT_CONTAINERS.has(node.tag)) {
    return maxLinesFromChildren(elementChildren(node), displayMode, scriptDepth)
  }

  if (SCRIPT_CONTAINERS.has(node.tag)) {
    if (scriptDepth > 0) return undefined
    for (const child of elementChildren(node)) {
      if (child.tag.endsWith('Pr')) continue
      const nextDepth = child.tag === 'm:e' ? scriptDepth : scriptDepth + 1
      const lines = measureOmmlLines(child, displayMode, nextDepth)
      if (lines !== 1) return undefined
    }
    return 1
  }

  if (SINGLE_LINE_WRAPPERS.has(node.tag)) {
    for (const child of elementChildren(node)) {
      if (child.tag.endsWith('Pr')) continue
      if (measureOmmlLines(child, displayMode, scriptDepth) !== 1) return undefined
    }
    return 1
  }

  if (node.tag === 'm:d') {
    const nonPr = elementChildren(node).filter((child) => !child.tag.endsWith('Pr'))
    return maxLinesFromChildren(nonPr, displayMode, scriptDepth)
  }

  if (node.tag === 'm:f') {
    const fPr = findOmmlChild(node, 'm:fPr')
    const fracType = ommlAttrVal(fPr, 'm:type')
    const num = findOmmlChild(node, 'm:num')
    const den = findOmmlChild(node, 'm:den')
    const numLines = num ? measureOmmlLines(num, displayMode, scriptDepth) : 1
    const denLines = den ? measureOmmlLines(den, displayMode, scriptDepth) : 1
    if (numLines !== 1 || denLines !== 1) return undefined
    if (fracType === 'lin') return 1
    return displayMode ? 2 : undefined
  }

  return undefined
}

/** 从 OMML 树估算显示模式下块级公式的排版宽度（五号汉字数）。解析失败时返回 undefined。 */
export function estimateOmmlDisplayChars(omml: string): number | undefined {
  const root = parseOmmlTree(omml.trim())
  if (!root) return undefined
  return measureOmmlNode(root, 1, false)
}

/**
 * 估算单行公式或块级简单单层分式的宽度与占用网格行数。
 * 空 `<m:oMath/>`、复杂多行/矩阵/大型运算符等一律返回 `undefined`，交给页流保守回退。
 */
export function estimateOmmlMetrics(omml: string, displayMode: boolean): OmmlMetrics | undefined {
  const root = parseOmmlTree(omml.trim())
  if (!root || !hasNonEmptyText(root)) return undefined
  const lines = measureOmmlLines(root, displayMode, 0)
  if (lines === undefined) return undefined
  const widthChars = measureOmmlNode(root, 1, false)
  if (!Number.isFinite(widthChars)) return undefined
  return { widthChars, lines }
}
