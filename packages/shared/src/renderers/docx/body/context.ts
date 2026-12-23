/**
 * body/*.ts 共用的渲染上下文与「唯一段落输出函数」（docs/wp7-docx-delivery.md §4.7）。
 *
 * `emitParagraph` 是全部段落渲染的唯一入口：写了段落级 numPr、或样式是属主样式（§4.1）时，
 * 要求调用方传入 `numbered`（nodeId/kind），并记入 `ctx.numbered`（供 §4.7 的比对使用）；
 * 漏传即抛错——这样任何一处忘记标注编号段落的 bug 都会在测试阶段暴露，而不是让 §4.7 的
 * 覆盖检查悄悄漏掉一项。
 *
 * 同构纯 TypeScript，不引用浏览器或 Node 专有 API；不用 class 的参数属性。
 */

import type { NodeId, ResolvedLabel } from '../../../ir/types'
import type { ListNumbering } from '../../../ir/listNumbering'
import { createNumberingAllocator, type NumberingAllocator } from '../numbering'
import { OWNER_STYLE_IDS, styleSpecs } from '../styles'
import type { DocxBookmark, DocxPackage, DocxRenderOptions } from '../types'
import type { DocxRelatedPart } from '../package'
import { renderInlineImageRun } from './figure'
import type { InlineFormulaSink } from './inline'
import { escapeXmlAttr, numPr as numPrXml, pPr, type XmlChild } from '../xml'
import { mmToTwips } from '../units'
import { renderTocEntryField } from '../toc'
import { createPageFlow, type PageFlow } from './pageFlow'

const styles = new Map(styleSpecs().map(spec => [spec.id, spec]))

/** §4.7 render.ts 导出的追踪类型；本文件是它的唯一实现来源，render.ts 直接 re-export，
 * 避免 render.ts ↔ body/*.ts 之间因为「类型定义在 render.ts」而产生循环 import。 */
export interface NumberedParagraphTrace {
  nodeId: NodeId
  kind: 'chapter' | 'clause' | 'termEntry' | 'appendix' | 'figure' | 'table' | 'note' | 'example' | 'bibEntry' | 'listItem'
}

export interface RenderContext {
  readonly labels: Record<NodeId, ResolvedLabel>
  readonly numbering: NumberingAllocator
  readonly warnings: DocxPackage['warnings']
  readonly numbered: NumberedParagraphTrace[]
  readonly bookmarksByNodeId: ReadonlyMap<NodeId, DocxBookmark>
  readonly resources: Pick<DocxRenderOptions, 'images' | 'formulaOmml' | 'formulaWidths'>
  readonly pageFlow: PageFlow
  readonly relatedParts: DocxRelatedPart[]
  /** 列表编号起点（issue #70 继续编号），取自 Resolver 的 computeListNumbering；缺省时所有列表从 1 起。 */
  readonly listNumbering: Readonly<Record<NodeId, ListNumbering<NodeId>>>
  /** 形状和图片共享 wp:docPr 的 ID 空间。 */
  allocateDrawingId(): number
  allocateImage(): { relationshipId: string; mediaIndex: number }
}

export function createRenderContext(
  labels: Record<NodeId, ResolvedLabel>,
  bookmarksByNodeId: ReadonlyMap<NodeId, DocxBookmark> = new Map(),
  resources: Pick<DocxRenderOptions, 'images' | 'formulaOmml' | 'formulaWidths'> = { images: {}, formulaOmml: {} },
  allocateRelId: () => string = () => { throw new Error('DOCX 图片关系 ID 分配器尚未配置') },
  listNumbering: Readonly<Record<NodeId, ListNumbering<NodeId>>> = {},
): RenderContext {
  let drawingId = 0
  const allocateDrawingId = () => ++drawingId
  return {
    labels, numbering: createNumberingAllocator(), warnings: [], numbered: [], bookmarksByNodeId,
    resources, relatedParts: [], pageFlow: createPageFlow(), listNumbering,
    allocateDrawingId,
    allocateImage() { return { relationshipId: allocateRelId(), mediaIndex: allocateDrawingId() } },
  }
}

/** `label` 必须来自 Resolver 的 labels（如「表3」），渲染器不得自行编号。 */
/** 正文类位置的行内公式与行内图来源：OMML 与图片取自宿主注入的资源表。 */
export function formulaSink(ctx: RenderContext, ownerId?: NodeId, maxWidthMm = 165, imageOnlyCell = false, mixedTableCell = false): InlineFormulaSink {
  let imageIndex = 0
  return {
    omml: ctx.resources.formulaOmml,
    missing: (id, latex) => warn(ctx, 'formula-missing-omml', `行内公式 "${id}" 缺少 OMML，已回退为 LaTeX 源码文本：${latex}`, id),
    image: (image) => renderInlineImageRun(ctx, image, ownerId, imageIndex++, maxWidthMm, imageOnlyCell, mixedTableCell),
  }
}

export function warn(ctx: RenderContext, code: string, message: string, nodeId?: NodeId, label?: string): void {
  ctx.warnings.push({
    code,
    ...(nodeId !== undefined ? { nodeId } : {}),
    ...(label !== undefined ? { label } : {}),
    message,
  })
}

export interface EmitParagraphOptions {
  /** 段落级 numPr（§4.1：无标题条、术语条目编号、按需实例列项……都用这个） */
  numPr?: { numId: number; ilvl: number }
  /** 覆盖编号定义的缩进，例如独立的二级数字列项。 */
  indent?: { left: number; hanging: number }
  /**
   * 段前分页（`w:pageBreakBefore`）。目前只用于续表题段（§5.9）：它位于已 suspend 的表格渲染内，
   * 页流不记账，也不会进入待定 keepNext 链；其他位置不要使用（表前不写强制分页）。
   */
  pageBreakBefore?: boolean
  /** 封面定位图文框（页面坐标，mm；见 §6.1）。 */
  framePr?: { xMm: number; yMm: number; widthMm: number }
  /** 段落内容（一串 `<w:r>…</w:r>`），省略/空串 = 空段落（只有编号的段） */
  runsXml?: string
  /** 段落级对齐覆盖（默认沿用样式定义）。 */
  jc?: 'left' | 'center' | 'right' | 'both'
  /** 段落级制表位 `<w:tabs>…</w:tabs>` 覆盖（用于覆盖/清除样式继承制表位）。 */
  tabsXml?: string
  /** 段落级段前后行距 `<w:spacing …/>` 覆盖。 */
  spacingXml?: string
  /** 这段是否为「有效编号段落」（§4.7）：写了 numPr，或样式是属主样式时必须提供 */
  numbered?: { nodeId: NodeId; kind: NumberedParagraphTrace['kind'] }
  /** 覆盖页面宽度预算（mm），仅在固定列宽内排版（如编号公式中列）时用于页流折行判定。 */
  maxWidthMm?: number
  /** 无编号但仍需作为目次目标的段落（前言、引言、参考文献标题） */
  bookmark?: DocxBookmark
}

function framePrXml(frame: NonNullable<EmitParagraphOptions['framePr']>): string {
  if (![frame.xMm, frame.yMm, frame.widthMm].every(Number.isFinite) || frame.widthMm <= 0) {
    throw new Error('emitParagraph: framePr 坐标和宽度必须为有限数，且宽度须为正数')
  }
  return '<w:framePr w:hAnchor="page" w:vAnchor="page" w:wrap="around" w:hSpace="0" w:vSpace="0" ' +
    `w:x="${mmToTwips(frame.xMm)}" w:y="${mmToTwips(frame.yMm)}" w:w="${mmToTwips(frame.widthMm)}"/>`
}

/**
 * 全部段落经这一个函数输出（§4.7）：`<w:p><w:pPr><w:pStyle/>[numPr]</w:pPr>[runs]</w:p>`。
 * 段落写了 `opts.numPr`，或 `styleId` 是属主样式（§4.1，OWNER_STYLE_IDS）时，`opts.numbered`
 * 必须提供，否则抛错；提供时记入 `ctx.numbered`。
 */
export function emitParagraph(ctx: RenderContext, styleId: string, opts: EmitParagraphOptions = {}): string {
  const isOwnerStyle = OWNER_STYLE_IDS.has(styleId)
  if ((opts.numPr !== undefined || isOwnerStyle) && !opts.numbered) {
    const reason = opts.numPr !== undefined ? '写了段落级 numPr' : '样式是属主样式'
    throw new Error(`emitParagraph: 样式 "${styleId}" 的段落${reason}，但没有传入 numbered（nodeId/kind），违反 §4.7 追踪要求`)
  }
  if (opts.numbered) ctx.numbered.push(opts.numbered)

  const numbering = opts.numPr ?? styles.get(styleId)?.numPr
  ctx.pageFlow.recordParagraph(styleId, opts.runsXml ?? '', numbering !== undefined, {
    numberingIndent: numbering ? ctx.numbering.getIndent(numbering.numId, numbering.ilvl) : undefined,
    indent: opts.indent,
    maxWidthMm: opts.maxWidthMm,
  })

  const pprChildren: XmlChild[] = [['pStyle', `<w:pStyle w:val="${styleId}"/>`]]
  if (opts.pageBreakBefore) pprChildren.push(['pageBreakBefore', '<w:pageBreakBefore/>'])
  if (opts.framePr) pprChildren.push(['framePr', framePrXml(opts.framePr)])
  if (opts.numPr) pprChildren.push(['numPr', numPrXml([
    ['ilvl', `<w:ilvl w:val="${opts.numPr.ilvl}"/>`],
    ['numId', `<w:numId w:val="${opts.numPr.numId}"/>`],
  ])])
  if (opts.tabsXml) pprChildren.push(['tabs', opts.tabsXml])
  if (opts.spacingXml) pprChildren.push(['spacing', opts.spacingXml])
  if (opts.indent) pprChildren.push(['ind', `<w:ind w:left="${opts.indent.left}" w:hanging="${opts.indent.hanging}"/>`])
  if (opts.jc) pprChildren.push(['jc', `<w:jc w:val="${opts.jc}"/>`])
  const bookmark = opts.bookmark ?? (opts.numbered ? ctx.bookmarksByNodeId.get(opts.numbered.nodeId) : undefined)
  const start = bookmark
    ? `<w:bookmarkStart w:id="${bookmark.id}" w:name="${escapeXmlAttr(bookmark.name)}"/>`
    : ''
  const end = bookmark ? `<w:bookmarkEnd w:id="${bookmark.id}"/>` : ''
  return `<w:p>${pPr(pprChildren)}${start}${bookmark ? renderTocEntryField(bookmark) : ''}${opts.runsXml ?? ''}${end}</w:p>`
}
