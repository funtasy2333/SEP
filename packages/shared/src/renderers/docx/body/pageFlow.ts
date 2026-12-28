/** 首段接排的高度估算。使用同一份段落样式、版心与网格参数；不替代 Word 实排。 */
import { styleSpecs } from '../styles'
import { estimateOmmlMetrics } from './ommlMetrics'
import type { TablePaginationOptions } from './tablePagination'

const MM_PER_POINT = 25.4 / 72
const GRID_LINE_MM = 15.6 * MM_PER_POINT
const specs = new Map(styleSpecs().map(spec => [spec.id, spec]))

function attr(xml: string | undefined, name: string): number {
  const value = new RegExp(`w:${name}="([0-9.]+)"`).exec(xml ?? '')?.[1]
  return value === undefined ? 0 : Number(value)
}

function decode(text: string): string {
  return text.replace(/&#(x[0-9a-f]+|[0-9]+);/gi, (_, value: string) =>
    String.fromCodePoint(value[0]?.toLowerCase() === 'x' ? parseInt(value.slice(1), 16) : Number(value)))
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&')
}

function units(text: string): number {
  return [...text].reduce((sum, char) => sum + (char.charCodeAt(0) < 128 ? 0.55 : 1), 0)
}

function lines(text: string, capacity: number, firstCapacity: number): number {
  return text.split('\n').reduce((sum, line, index) => {
    const width = units(line)
    const first = index === 0 ? firstCapacity : capacity
    return sum + 1 + Math.max(0, Math.ceil((width - first) / capacity))
  }, 0)
}

export interface ParagraphFlowOptions {
  numberingIndent?: string
  indent?: { left: number; hanging: number }
  maxWidthMm?: number
}

interface TextMeasure {
  lineCount: number
  contentHeight: number
  before: number
  after: number
}

/**
 * 按样式（字号、缩进、行距/网格、段前段后）与版心宽度估算一段纯文本的高度。
 * recordParagraph 与表题高度估算（paragraphHeightMm）共用，不另设常数。
 */
function measureText(
  spec: ReturnType<typeof styleSpecs>[number], text: string, numbered: boolean, landscape: boolean,
  options: ParagraphFlowOptions = {},
): TextMeasure {
  const fontMm = ((spec.sz ?? 21) / 2) * MM_PER_POINT
  const effective = (name: string) => {
    const source = options.numberingIndent?.includes(`w:${name}=`) ? options.numberingIndent : spec.ind
    return attr(source, name)
  }
  const left = options.indent?.left ?? effective('left')
  const right = effective('right')
  const firstIndent = (options.indent ? 0 : effective('firstLine')) / 20 * MM_PER_POINT
  // Hanging indentation locates the marker; Word's body text and every wrapped line
  // begin at the left indent. Keep the conservative marker deduction on the first line.
  const width = (options.maxWidthMm ?? (landscape ? 252 : 165)) - (left + right) / 20 * MM_PER_POINT
  const capacityUnits = Math.max(4, width / fontMm)
  const firstUnits = Math.max(4, (width - firstIndent) / fontMm - (numbered ? 5 : 0))
  const lineCount = lines(text, capacityUnits, firstUnits)
  const exactLine = attr(spec.spacing, 'line') / 20 * MM_PER_POINT
  const lineHeight = exactLine || (spec.snapToGridOff ? fontMm * 1.25 : GRID_LINE_MM)
  return {
    lineCount,
    contentHeight: lineCount * lineHeight,
    before: attr(spec.spacing, 'before') / 20 * MM_PER_POINT,
    after: attr(spec.spacing, 'after') / 20 * MM_PER_POINT,
  }
}

/**
 * 一个独立段落（如表外的表题/续表题段）的完整高度，单位 mm：段前 + 行高 × 折行数 + 段后，
 * 不与相邻段落的间距折叠（取保守的上界）。`landscape` 选横排版心宽度；样式未知时抛错，不退回猜测常数。
 */
export function paragraphHeightMm(
  styleId: string, text: string, options: ParagraphFlowOptions & { landscape?: boolean; numbered?: boolean } = {},
): number {
  const spec = specs.get(styleId)
  if (!spec) throw new Error(`paragraphHeightMm: 未知样式 "${styleId}"`)
  const measured = measureText(spec, text, options.numbered ?? false, options.landscape ?? false, options)
  return measured.before + measured.contentHeight + measured.after
}

function measureRichRuns(
  spec: ReturnType<typeof styleSpecs>[number], runsXml: string, numbered: boolean, landscape: boolean,
  options: ParagraphFlowOptions = {},
  mathWidths: ReadonlyMap<string, number> = new Map(),
): TextMeasure {
  const fontMm = ((spec.sz ?? 21) / 2) * MM_PER_POINT
  const effective = (name: string) => {
    const source = options.numberingIndent?.includes(`w:${name}=`) ? options.numberingIndent : spec.ind
    return attr(source, name)
  }
  const left = options.indent?.left ?? effective('left')
  const right = effective('right')
  const firstIndent = (options.indent ? 0 : effective('firstLine')) / 20 * MM_PER_POINT
  const width = (options.maxWidthMm ?? (landscape ? 252 : 165)) - (left + right) / 20 * MM_PER_POINT
  const capacityUnits = Math.max(4, width / fontMm)
  const firstUnits = Math.max(4, (width - firstIndent) / fontMm - (numbered ? 5 : 0))
  const firstMaxWidthMm = firstUnits * fontMm
  const lineMaxWidthMm = capacityUnits * fontMm
  const exactLine = attr(spec.spacing, 'line') / 20 * MM_PER_POINT
  const lineHeight = exactLine || (spec.snapToGridOff ? fontMm * 1.25 : GRID_LINE_MM)

  let lineCount = 0
  let contentHeight = 0
  let usedWidthMm = 0
  let currentLineHeight = lineHeight
  const flushLine = () => {
    lineCount += 1
    contentHeight += currentLineHeight
    usedWidthMm = 0
    currentLineHeight = lineHeight
  }
  const appendText = (text: string) => {
    const segments = text.split('\n')
    for (let segIdx = 0; segIdx < segments.length; segIdx++) {
      if (segIdx > 0) flushLine()
      for (const ch of segments[segIdx]!) {
        const charW = (ch.charCodeAt(0) < 128 ? 0.55 : 1) * fontMm
        const maxW = lineCount === 0 ? firstMaxWidthMm : lineMaxWidthMm
        if (usedWidthMm > 0 && usedWidthMm + charW > maxW + 1e-6) {
          flushLine()
        }
        usedWidthMm += charW
      }
    }
  }
  const tokenRe = /<m:oMath\b[\s\S]*?<\/m:oMath>|<m:oMath\b[^>]*\/>|<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>|<w:br\b[^>]*\/>|<w:tab\/>|<wp:extent\b[^>]*\bcx="([0-9]+)"[^>]*\bcy="([0-9]+)"[^>]*\/>/g
  for (const match of runsXml.matchAll(tokenRe)) {
    const token = match[0]
    if (token.startsWith('<m:oMath')) {
      const mathW = (mathWidths.get(token) ?? 0) * fontMm
      const maxW = lineCount === 0 ? firstMaxWidthMm : lineMaxWidthMm
      if (usedWidthMm > 0 && usedWidthMm + mathW > maxW + 1e-6) {
        flushLine()
      }
      usedWidthMm += mathW
    } else if (token.startsWith('<w:br')) {
      flushLine()
    } else if (token === '<w:tab/>') {
      appendText('　')
    } else if (token.startsWith('<wp:extent')) {
      const imgW = Number(match[2] ?? 0) / 36000
      const imgH = Number(match[3] ?? 0) / 36000
      const maxW = lineCount === 0 ? firstMaxWidthMm : lineMaxWidthMm
      if (usedWidthMm > 0 && usedWidthMm + imgW > maxW + 1e-6) {
        flushLine()
      }
      usedWidthMm += imgW
      currentLineHeight = Math.max(currentLineHeight, imgH)
    } else {
      appendText(decode(match[1] ?? ''))
    }
  }
  flushLine()
  return {
    lineCount,
    contentHeight,
    before: attr(spec.spacing, 'before') / 20 * MM_PER_POINT,
    after: attr(spec.spacing, 'after') / 20 * MM_PER_POINT,
  }
}

interface ParagraphMeasure {
  contentHeight: number
  lineCount: number
  before: number
  after: number
  atomic: boolean
  ids: number[]
  hasInlineImage?: boolean
  isFigure?: boolean
}

/** 表前预算。`positionUnknown` 时调用方不得再按估算拆表，应整表交给 Word 自然分页（不写强制分页）。 */
export interface TableFlowBudget extends TablePaginationOptions {
  positionUnknown: boolean
}

export interface PageFlow {
  readonly availableMm: number | undefined
  readonly estimateUnavailable: boolean
  readonly isSuspended: boolean
  /** 新节从新页开始；`landscape` 为该节起始版面方向（横向附录整节横排，#75）。 */
  startSection(landscape?: boolean): void
  setOrientation(landscape: boolean): void
  withElement<T>(landscape: boolean, render: () => T): T
  suspend<T>(render: () => T): T
  /** Returns true only while this paragraph is retained in a pending keepNext chain. */
  recordParagraph(styleId: string, runsXml: string, numbered: boolean, options?: ParagraphFlowOptions): boolean
  beforeTable(): TableFlowBudget
  placeTable(heightsMm: readonly number[], startOnNewPage: boolean): void
  /** 整表交给 Word 自然分页：高度与终止位置都不可推断，此后页位置未知，直到换节/换向。 */
  placeNaturalTable(): void
  setFootnoteHeights(heights: ReadonlyMap<number, number>): void
}

function canSplit(paragraph: ParagraphMeasure): boolean {
  return !paragraph.atomic && paragraph.lineCount > 1
}

export function createPageFlow(): PageFlow {
  let pending: ParagraphMeasure[] = []
  let active = false
  let known = true
  let landscape = false
  /** 本节的基准方向：横向附录（#75）整节为横排，节内不在横排图表里的段落回到它，而不是固定回到竖排。 */
  let sectionLandscape = false
  let used = 0
  let previousAfter = 0
  let paused = 0
  let elementDepth = 0
  let footnoteHeight = 0
  let footnotes = new Set<number>()
  let definitionHeights: ReadonlyMap<number, number> = new Map()
  const capacity = () => landscape ? 151 : 238 // A4 less the existing 34/25 mm margins.
  const remaining = () => Math.max(0, capacity() - used - footnoteHeight)
  const nextPage = () => {
    used = 0
    previousAfter = 0
    footnoteHeight = 0
    footnotes = new Set()
    known = true
  }
  const setOrientation = (value: boolean) => {
    if (landscape !== value) { flushPending(); landscape = value; nextPage() }
  }
  const advance = (height: number, atomic: boolean) => {
    if (atomic && height <= capacity() && height > remaining()) nextPage()
    let rest = height
    while (rest > remaining() + 0.001) {
      rest -= remaining()
      nextPage()
    }
    used += rest
  }
  // Defer a keepNext chain until its following paragraph is known. Measurements queried
  // mid-chain are projected without consuming it, so the next paragraph can still relocate it.
  const measureChainHeight = (items: readonly ParagraphMeasure[], startAfter: number): number => {
    let after = startAfter
    let height = 0
    for (const paragraph of items) {
      height += Math.max(0, paragraph.before - after) + paragraph.contentHeight + paragraph.after
      after = paragraph.after
    }
    return height
  }
  const measureReserve = (items: readonly ParagraphMeasure[], fresh: boolean): number => {
    const ids = [...new Set(items.flatMap(paragraph => paragraph.ids))]
    const added = fresh ? ids : ids.filter(id => !footnotes.has(id))
    return added.reduce((sum, id) => sum + (definitionHeights.get(id) ?? 8), 0) +
      (added.length > 0 && (fresh || footnotes.size === 0) ? 6 : 0)
  }
  function flushChain(chain: ParagraphMeasure[]): void {
    if (chain.length === 0) return
    const ids = [...new Set(chain.flatMap(paragraph => paragraph.ids))]
    const wasKnown = known
    let height = measureChainHeight(chain, previousAfter)
    let reserve = measureReserve(chain, false)
    const atomic = chain.length > 1 || chain.some(paragraph => paragraph.atomic)
    const terminal = chain[chain.length - 1]!
    const freshHeight = measureChainHeight(chain, 0)
    const freshReserve = measureReserve(chain, true)
    // Heading(s) + figure + caption can exceed a single page even when each half fits.
    // Word breaks the impossible keepNext chain before the figure rather than shrinking it.
    if (chain.length > 1 && freshHeight + freshReserve > capacity()) {
      const figureIdx = chain.findIndex((paragraph, idx) => idx > 0 && paragraph.isFigure)
      if (figureIdx > 0) {
        const head = chain.slice(0, figureIdx)
        const tail = chain.slice(figureIdx)
        if (measureChainHeight(head, 0) + measureReserve(head, true) <= capacity() &&
            measureChainHeight(tail, 0) + measureReserve(tail, true) <= capacity()) {
          flushChain(head)
          if (!wasKnown || !known) {
            known = false
            previousAfter = terminal.after
            return
          }
          nextPage()
          flushChain(tail)
          return
        }
      }
    }
    // keepNext does not imply keepLines for any member of the chain. A heading
    // or body paragraph can split while its end remains with the next paragraph.
    // Do not infer the final page by moving a chain containing such a paragraph,
    // unless its indivisible prefix (plus the first line of the splittable tail)
    // already overflows the remaining page height and the whole chain fits a fresh page.
    if (height + reserve > remaining()) {
      const hasSplit = chain.length > 1 && chain.some(canSplit)
      if (hasSplit) {
        const firstSplitIdx = chain.findIndex(canSplit)
        let prefixRelocates = false
        if (firstSplitIdx > 0) {
          const prefix = chain.slice(0, firstSplitIdx)
          const prefixHeight = measureChainHeight(prefix, previousAfter)
          const prefixReserve = measureReserve(prefix, false)
          const prefixAfter = prefix[prefix.length - 1]!.after
          const splitPara = chain[firstSplitIdx]!
          const splitFirstLine = splitPara.hasInlineImage
            ? 0
            : Math.max(0, splitPara.before - prefixAfter) + splitPara.contentHeight / splitPara.lineCount
          prefixRelocates = prefixHeight + prefixReserve + splitFirstLine > remaining() &&
            freshHeight + freshReserve <= capacity()
        }
        if (!prefixRelocates) {
          known = false
          previousAfter = terminal.after
          return
        }
      } else if (!atomic && (ids.length > 0 || chain.some(paragraph => paragraph.hasInlineImage))) {
        known = false
        previousAfter = terminal.after
        return
      }
    }
    if (atomic && height + reserve > remaining() && freshHeight + freshReserve <= capacity()) {
      nextPage()
      height = measureChainHeight(chain, previousAfter)
      reserve = measureReserve(chain, false)
    }
    footnoteHeight += reserve
    for (const id of ids) footnotes.add(id)
    const fitsPage = (!atomic || height + reserve <= capacity()) && footnoteHeight < capacity()
    advance(height, atomic)
    // Oversized chains and previously unknown positions cannot be inferred from natural wrapping.
    known = wasKnown && fitsPage
    previousAfter = terminal.after
  }
  function flushPending(): void {
    if (pending.length === 0) return
    const chain = pending; pending = []
    flushChain(chain)
  }
  function projectedRemaining(): number | undefined {
    if (!active || !known) return undefined
    const saved = {used, previousAfter, footnoteHeight, footnotes, known, pending}
    footnotes = new Set(footnotes)
    flushPending()
    const result = known ? remaining() : undefined
    ;({used, previousAfter, footnoteHeight, footnotes, known, pending} = saved)
    return result
  }
  function tableOptions(): TableFlowBudget {
    const chainHeight = (previous: number) => {
      let height = 0
      for (const paragraph of pending) {
        height += Math.max(0, paragraph.before - previous) + paragraph.contentHeight + paragraph.after
        previous = paragraph.after
      }
      return height
    }
    const ids = [...new Set(pending.flatMap(paragraph => paragraph.ids))]
    const reserve = (fresh: boolean) => {
      const added = fresh ? ids : ids.filter(id => !footnotes.has(id))
      return added.reduce((sum, id) => sum + (definitionHeights.get(id) ?? 8), 0) +
        (added.length > 0 && (fresh || footnotes.size === 0) ? 6 : 0)
    }
    const firstPageReservedMm = chainHeight(0) + reserve(true)
    // 页位置未知（known=false：公式、未知样式、可拆 keepNext 链溢出、前面有自然分页表……，
    // 或待定链高不小于一页）时不再推断旧页余量，也不再写任何强制分页：调用方整表退回 Word 自然分页。
    const positionUnknown = active && (!known || firstPageReservedMm >= capacity())
    // 待定的多行标题链已超出旧页余量时，首段不能从旧页起排：按整链连同首段落在新页保守估算，
    // 实际移页交给 keepNext（链首可拆行可能留在旧页，但新页预算已扣除整链，不会溢出）。
    const pendingOverflow = pending.some(canSplit) && chainHeight(previousAfter) + reserve(false) > remaining()
    return {
      firstPageHeightMm: active && !positionUnknown && !pendingOverflow
        ? Math.max(0, remaining() - chainHeight(previousAfter) - reserve(false)) : undefined,
      firstPageReservedMm,
      positionUnknown,
    }
  }
  return {
    get availableMm() { return projectedRemaining() },
    get estimateUnavailable() { return active && projectedRemaining() === undefined },
    get isSuspended() { return paused > 0 },
    startSection(startLandscape = false) { pending = []; active = true; sectionLandscape = startLandscape; landscape = startLandscape; nextPage() },
    setOrientation,
    setFootnoteHeights(heights) { definitionHeights = heights },
    withElement(value, render) {
      if (elementDepth === 0) setOrientation(value)
      elementDepth += 1
      try { return render() } finally { elementDepth -= 1 }
    },
    suspend(render) {
      paused += 1
      try { return render() } finally { paused -= 1 }
    },
    recordParagraph(styleId, runsXml, numbered, options = {}) {
      if (!active || paused > 0) return false
      if (elementDepth === 0) setOrientation(sectionLandscape)
      const spec = specs.get(styleId)
      if (!spec) { flushPending(); known = false; return false }
      const ids = [...runsXml.matchAll(/<w:footnoteReference\b[^>]*w:id="([0-9]+)"/g)].map(match => Number(match[1]))
      if (styleId === 'SesFormula') {
        if (!runsXml.includes('<m:oMath')) { flushPending(); known = false; return false }
        const omml = /<m:oMathPara\b[\s\S]*?<\/m:oMathPara>|<m:oMath\b[\s\S]*?<\/m:oMath>|<m:oMath\b[^>]*\/>/.exec(runsXml)?.[0]
        const metrics = omml ? estimateOmmlMetrics(omml, true) : undefined
        const fontMm = ((spec.sz ?? 21) / 2) * MM_PER_POINT
        const availMm = options.maxWidthMm ?? (landscape ? 252 : 165)
        const maxChars = availMm / fontMm
        if (!metrics || metrics.widthChars > maxChars) { flushPending(); known = false; return false }
        const exactLine = attr(spec.spacing, 'line') / 20 * MM_PER_POINT
        const lineHeight = exactLine || (spec.snapToGridOff ? fontMm * 1.25 : GRID_LINE_MM)
        pending.push({
          contentHeight: metrics.lines * lineHeight,
          lineCount: metrics.lines,
          before: attr(spec.spacing, 'before') / 20 * MM_PER_POINT,
          after: attr(spec.spacing, 'after') / 20 * MM_PER_POINT,
          ids,
          atomic: true,
        })
        if (!spec.keepNext) { flushPending(); return false }
        return true
      }
      const hasInlineMath = styleId !== 'SesFormula' && runsXml.includes('<m:oMath')
      const mathWidths = new Map<string, number>()
      if (hasInlineMath) {
        const mathTokens = runsXml.match(/<m:oMath\b[\s\S]*?<\/m:oMath>|<m:oMath\b[^>]*\/>/g)
        if (!mathTokens || mathTokens.length === 0) { flushPending(); known = false; return false }
        for (const token of mathTokens) {
          if (mathWidths.has(token)) continue
          const metrics = estimateOmmlMetrics(token, false)
          if (!metrics || metrics.lines !== 1) { flushPending(); known = false; return false }
          mathWidths.set(token, metrics.widthChars)
        }
      }
      const hasInlineImage = styleId !== 'SesFigure' && runsXml.includes('<wp:extent')
      if (hasInlineImage || hasInlineMath) {
        const { lineCount, contentHeight, before, after } = measureRichRuns(spec, runsXml, numbered, landscape, options, mathWidths)
        pending.push({
          contentHeight,
          lineCount,
          before, after, ids,
          atomic: hasInlineImage ? (spec.keepLines === true || (lineCount === 1 && ids.length === 0)) : spec.keepLines === true,
          ...(hasInlineImage ? { hasInlineImage: true } : {}),
        })
        if (!spec.keepNext) { flushPending(); return false }
        return true
      }
      const text = [...runsXml.matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>|<w:br\b[^>]*\/>|<w:tab\/>/g)]
        .map(match => match[0].startsWith('<w:br') ? '\n' : match[0] === '<w:tab/>' ? '　' : decode(match[1] ?? '')).join('')
      const { lineCount, contentHeight, before, after } = measureText(spec, text, numbered, landscape, options)
      const imageHeight = Math.max(0, ...[...runsXml.matchAll(/<wp:extent\b[^>]*\bcy="([0-9]+)"/g)].map(match => Number(match[1] ?? 0) / 36000))
      pending.push({
        contentHeight: imageHeight > 0 ? Math.max(contentHeight, imageHeight + 3) : contentHeight,
        lineCount,
        before, after, ids,
        atomic: spec.keepLines === true || imageHeight > 0,
        ...(styleId === 'SesFigure' ? { isFigure: true } : {}),
      })
      if (!spec.keepNext) { flushPending(); return false }
      return true
    },
    beforeTable() {
      // 相邻顶层表之间不再有空段：每张表前都是自己的表题段（或续表题段）把两个 w:tbl 隔开，
      // 其高度已计入表段高度（tablePagination 的 captionHeight），这里不再为分隔空行记账。
      return tableOptions()
    },
    placeNaturalTable() {
      if (!active) return
      flushPending()
      known = false
      previousAfter = 0
    },
    placeTable(heights, startOnNewPage) {
      if (!active) return
      heights.forEach((height, index) => {
        if (index > 0 || startOnNewPage) nextPage()
        if (index === 0) {
          // Keep the pending title with the table even when a short table moves naturally.
          const budget = tableOptions()
          if (!startOnNewPage && budget.firstPageHeightMm !== undefined && height > budget.firstPageHeightMm) nextPage()
          flushPending()
        }
        const wasKnown = known
        const jointOverflow = index === 0 && height > remaining()
        advance(height, true)
        if (jointOverflow) known = false
        if (index === 0 && !startOnNewPage && !wasKnown) known = false
      })
      previousAfter = 0
    },
  }
}
