/**
 * DOCX 分节与页眉页脚（docs/wp7-docx-delivery.md §2）。
 *
 * `sectPr` 描述的是它所结束的那一节（§2.2）：非末节的 `sectPr` 写在该节末尾单独的分节空段里，
 * 最后一节的 `sectPr` 是 `w:body` 的最后一个子元素。`createSectionManager()` 维护「当前节属性」，
 * `startSection(kind)` 在开新节前先吐出上一节的分节空段 XML（调用方负责拼进 document.xml 的累积
 * 字符串）。`buildHeaderFooterParts()` 生成 §2.3 的四个页眉页脚部件。
 *
 * 同构纯 TypeScript，不引用浏览器或 Node 专有 API；不用 class 的参数属性，改用工厂函数 + 闭包。
 */

import { mmToEmu, mmToTwips } from './units'
import { escapeXmlAttr, escapeXmlText, pPr, sectPr, wrapElement, type XmlChild } from './xml'
import { parseCoverLogoDataUrl } from '../../coverLayoutValidation'
import type { WatermarkConfig } from '../../types/template'

// ---------------- §2.1 页面参数 ----------------

const PAGE_W = 11906
const PAGE_H = 16838

function pgMarXml(): string {
  return (
    `<w:pgMar w:top="${mmToTwips(34)}" w:right="${mmToTwips(20)}" w:bottom="${mmToTwips(25)}" ` +
    `w:left="${mmToTwips(25)}" w:header="${mmToTwips(25)}" w:footer="${mmToTwips(20)}" w:gutter="0"/>`
  )
}

// ---------------- §2.2 节序 ----------------

export type SectionKind = 'cover' | 'toc' | 'foreword' | 'introduction' | 'body' | 'appendix' | 'bibliography' | 'backCover'

interface PgNumType {
  fmt: 'upperRoman' | 'decimal'
  /** true 时显式写 w:start="1"（重新起编） */
  start?: boolean
}

interface SectionProps {
  type: 'nextPage' | 'oddPage'
  /** 封面节不写 pgNumType（§2.2：「不写」） */
  pgNumType?: PgNumType
  /** 封面节没有页眉页脚引用（首节无引用即无页眉页脚，§2.2） */
  withHeaderFooter: boolean
  /** 明确指定页眉页脚模式：'empty' 用于非首节显式绑定空白页眉页脚，打断 linkToPrevious 继承 */
  headerFooterMode?: 'standard' | 'front' | 'empty' | 'none'
  /** 页面内容垂直对齐（例如封底/版权页顶部、居中或沉底） */
  vAlign?: 'top' | 'center' | 'bottom'
  landscape?: boolean
}

/** §2.2 节序表：语义节的 type/pgNumType/页眉页脚引用；横排由 startSection 的选项派生。 */
export function sectionPropsFor(kind: SectionKind): SectionProps {
  switch (kind) {
    case 'cover':
      return { type: 'nextPage', withHeaderFooter: false, headerFooterMode: 'none' }
    case 'backCover':
      return { type: 'nextPage', withHeaderFooter: false, headerFooterMode: 'empty' }
    case 'toc':
      return { type: 'oddPage', pgNumType: { fmt: 'upperRoman', start: true }, withHeaderFooter: true, headerFooterMode: 'front' }
    case 'foreword':
    case 'introduction':
      // 续编，必须显式写 fmt（§2.2）；no start——沿用目次节起的罗马页码
      return { type: 'nextPage', pgNumType: { fmt: 'upperRoman' }, withHeaderFooter: true, headerFooterMode: 'front' }
    case 'body':
      return { type: 'oddPage', pgNumType: { fmt: 'decimal', start: true }, withHeaderFooter: true, headerFooterMode: 'standard' }
    case 'appendix':
    case 'bibliography':
      return { type: 'nextPage', pgNumType: { fmt: 'decimal' }, withHeaderFooter: true, headerFooterMode: 'standard' }
  }
}

/** 页眉页脚四个部件的关系 ID（由调用方按 header1、header2、footer1、footer2 的顺序申请，§2.3） */
export interface HeaderFooterRelIds {
  header1: string
  header2: string
  footer1: string
  footer2: string
  frontHeader1?: string
  frontHeader2?: string
  /** 封面背面/封底专用空白页眉/页脚部件（奇偶页各独立部件与 r:id，打断 ECMA-376 §17.10.5 同前节继承） */
  emptyHeaderOdd?: string
  emptyHeaderEven?: string
  emptyFooterOdd?: string
  emptyFooterEven?: string
}

interface EffectiveHeaderFooter {
  oddHeader?: string
  evenHeader?: string
  oddFooter?: string
  evenFooter?: string
}

function effectiveHeaderFooterFor(props: SectionProps, relIds: HeaderFooterRelIds): EffectiveHeaderFooter {
  if (
    props.headerFooterMode === 'empty' &&
    relIds.emptyHeaderOdd &&
    relIds.emptyHeaderEven &&
    relIds.emptyFooterOdd &&
    relIds.emptyFooterEven
  ) {
    return {
      oddHeader: relIds.emptyHeaderOdd,
      evenHeader: relIds.emptyHeaderEven,
      oddFooter: relIds.emptyFooterOdd,
      evenFooter: relIds.emptyFooterEven,
    }
  }
  if (props.withHeaderFooter) {
    const front = props.headerFooterMode === 'front'
    return {
      oddHeader: (front ? relIds.frontHeader1 : undefined) ?? relIds.header1,
      evenHeader: (front ? relIds.frontHeader2 : undefined) ?? relIds.header2,
      oddFooter: relIds.footer1,
      evenFooter: relIds.footer2,
    }
  }
  return {}
}

function sectPrXml(props: SectionProps, relIds: HeaderFooterRelIds, prevEffective: EffectiveHeaderFooter): string {
  const children: XmlChild[] = []
  const next = effectiveHeaderFooterFor(props, relIds)
  if (next.oddHeader && next.oddHeader !== prevEffective.oddHeader) {
    children.push(['headerReference', `<w:headerReference w:type="default" r:id="${next.oddHeader}"/>`])
  }
  if (next.evenHeader && next.evenHeader !== prevEffective.evenHeader) {
    children.push(['headerReference', `<w:headerReference w:type="even" r:id="${next.evenHeader}"/>`])
  }
  if (next.oddFooter && next.oddFooter !== prevEffective.oddFooter) {
    children.push(['footerReference', `<w:footerReference w:type="default" r:id="${next.oddFooter}"/>`])
  }
  if (next.evenFooter && next.evenFooter !== prevEffective.evenFooter) {
    children.push(['footerReference', `<w:footerReference w:type="even" r:id="${next.evenFooter}"/>`])
  }
  children.push(['type', `<w:type w:val="${props.type}"/>`])
  children.push(['pgSz', props.landscape
    ? `<w:pgSz w:w="${PAGE_H}" w:h="${PAGE_W}" w:orient="landscape"/>`
    : `<w:pgSz w:w="${PAGE_W}" w:h="${PAGE_H}"/>`])
  children.push(['pgMar', pgMarXml()])
  if (props.pgNumType) {
    children.push(['pgNumType', `<w:pgNumType w:fmt="${props.pgNumType.fmt}"${props.pgNumType.start ? ' w:start="1"' : ''}/>`])
  }
  if (props.vAlign) {
    children.push(['vAlign', `<w:vAlign w:val="${props.vAlign}"/>`])
  }
  children.push(['docGrid', '<w:docGrid w:type="lines" w:linePitch="312"/>'])
  return sectPr(children)
}

function sectionEmptyParagraphXml(props: SectionProps, relIds: HeaderFooterRelIds, prevEffective: EffectiveHeaderFooter): string {
  return `<w:p>${pPr([['sectPr', sectPrXml(props, relIds, prevEffective)]])}</w:p>`
}

export interface SectionManager {
  /**
   * 结束当前节（如果有）、开始 kind 指定的新节：返回「上一节」的分节空段 XML（调用方需要把它拼在
   * 新节内容之前）；第一次调用（没有「上一节」）返回空串。
   */
  startSection(
    kind: SectionKind,
    options?: { continuation?: boolean; landscape?: boolean; vAlign?: 'top' | 'center' | 'bottom' },
  ): string
  /** 渲染结束后取最后一节的 sectPr（w:body 的最后一个子元素，不包在分节空段里） */
  finalSectPr(): string
}

export function createSectionManager(relIds: HeaderFooterRelIds): SectionManager {
  let current: SectionProps | undefined
  let prevEffective: EffectiveHeaderFooter = {}

  return {
    startSection(kind, options) {
      const closing = current ? sectionEmptyParagraphXml(current, relIds, prevEffective) : ''
      if (current) prevEffective = effectiveHeaderFooterFor(current, relIds)
      const props = sectionPropsFor(kind)
      const baseProps = options?.continuation
        ? { ...props, type: 'nextPage' as const, pgNumType: props.pgNumType && { fmt: props.pgNumType.fmt } }
        : { ...props }
      if (options?.landscape) baseProps.landscape = true
      if (options?.vAlign) baseProps.vAlign = options.vAlign
      current = baseProps
      return closing
    },
    finalSectPr() {
      if (!current) throw new Error('sections: finalSectPr() 必须在至少一次 startSection() 之后调用')
      return sectPrXml(current, relIds, prevEffective)
    },
  }
}

// ---------------- §2.3 页眉页脚部件 ----------------

const HDR_FTR_NS = {
  'xmlns:w': 'http://schemas.openxmlformats.org/wordprocessingml/2006/main',
  'xmlns:r': 'http://schemas.openxmlformats.org/officeDocument/2006/relationships',
}
const HDR_WATERMARK_NS = {
  ...HDR_FTR_NS,
  'xmlns:v': 'urn:schemas-microsoft-com:vml',
  'xmlns:o': 'urn:schemas-microsoft-com:office:office',
  'xmlns:wp': 'http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing',
  'xmlns:a': 'http://schemas.openxmlformats.org/drawingml/2006/main',
  'xmlns:pic': 'http://schemas.openxmlformats.org/drawingml/2006/picture',
}
const RELS_NS = 'http://schemas.openxmlformats.org/package/2006/relationships'
const IMAGE_REL_TYPE = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/image'
const XML_DECL = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'

/** STYLEREF/PAGE 域：begin → instrText → separate → 缓存结果（w:t）→ end（§2.3、spike gen_spike.py 的 fld()） */
function fieldXml(instr: string, cachedText: string): string {
  return (
    '<w:r><w:fldChar w:fldCharType="begin"/></w:r>' +
    `<w:r><w:instrText xml:space="preserve"> ${escapeXmlText(instr)} </w:instrText></w:r>` +
    '<w:r><w:fldChar w:fldCharType="separate"/></w:r>' +
    `<w:r><w:t xml:space="preserve">${escapeXmlText(cachedText)}</w:t></w:r>` +
    '<w:r><w:fldChar w:fldCharType="end"/></w:r>'
  )
}

function textWatermarkParagraphXml(watermark: WatermarkConfig, slotIndex: 1 | 2): string {
  const text = watermark.text?.trim() || '内部草案'
  const fontSizePt = Math.max(16, Math.min(120, watermark.fontSizePt ?? 48))
  const color = watermark.color ?? '#8c8c8c'
  const opacity = watermark.opacity ?? 0.2
  const rotation = watermark.rotationDeg ?? -45
  const charCount = Math.max(2, [...text].length)
  const widthPt = Math.round(Math.min(520, Math.max(180, fontSizePt * charCount * 0.95)))
  const heightPt = Math.round(fontSizePt * 1.45)

  return (
    '<w:p><w:pPr><w:pStyle w:val="SesHeader"/></w:pPr><w:r><w:rPr><w:noProof/></w:rPr><w:pict>' +
    '<v:shapetype id="_x0000_t136" coordsize="21600,21600" o:spt="136" adj="10800" path="m@7,l@8,m@5,21600l@6,21600e">' +
    '<v:formulas><v:f eqn="sum #0 0 10800"/><v:f eqn="prod #0 2 1"/><v:f eqn="sum 21600 0 @1"/><v:f eqn="sum 0 0 @2"/>' +
    '<v:f eqn="sum 21600 0 @3"/><v:f eqn="if @0 @3 0"/><v:f eqn="if @0 21600 @1"/><v:f eqn="if @0 0 @2"/>' +
    '<v:f eqn="if @0 @4 21600"/><v:f eqn="mid @5 @6"/><v:f eqn="mid @8 @5"/><v:f eqn="mid @7 @8"/>' +
    '<v:f eqn="mid @6 @7"/><v:f eqn="sum @6 0 @5"/></v:formulas>' +
    '<v:path textpathok="t" o:connecttype="custom" o:connectlocs="@9,0;@10,10800;@11,21600;@12,10800" o:connectangles="270,180,90,0"/>' +
    '<v:textpath on="t" fitshape="t"/>' +
    '<v:handles><v:h position="#0,bottomRight" xrange="6629,14971"/></v:handles>' +
    '<o:lock v:ext="edit" text="t" shapetype="t"/>' +
    '</v:shapetype>' +
    `<v:shape id="PowerPlusWaterMarkObject${slotIndex}" o:spid="_x0000_s${2048 + slotIndex}" type="#_x0000_t136" ` +
    `style="position:absolute;margin-left:0;margin-top:0;width:${widthPt}pt;height:${heightPt}pt;` +
    `rotation:${rotation};z-index:-251654144;mso-wrap-edited:f;mso-width-percent:400;` +
    `mso-position-horizontal:center;mso-position-horizontal-relative:margin;` +
    `mso-position-vertical:center;mso-position-vertical-relative:margin" ` +
    `o:allowincell="f" fillcolor="${escapeXmlAttr(color)}" stroked="f">` +
    `<v:fill opacity="${opacity}"/>` +
    `<v:textpath style="font-family:&quot;宋体&quot;;font-size:${fontSizePt}pt" string="${escapeXmlAttr(text)}"/>` +
    '</v:shape></w:pict></w:r></w:p>'
  )
}

function imageWatermarkParagraphXml(watermark: WatermarkConfig, drawingId: number): string {
  const cx = mmToEmu(watermark.widthMm ?? 90)
  const cy = mmToEmu(watermark.heightMm ?? 90)
  const amt = Math.round(Math.max(0.01, Math.min(1, watermark.opacity ?? 0.2)) * 100000)
  return (
    '<w:p><w:pPr><w:pStyle w:val="SesHeader"/></w:pPr><w:r><w:rPr><w:noProof/></w:rPr><w:drawing>' +
    '<wp:anchor distT="0" distB="0" distL="0" distR="0" simplePos="0" relativeHeight="251658240" behindDoc="1" locked="0" layoutInCell="1" allowOverlap="1">' +
    '<wp:simplePos x="0" y="0"/>' +
    '<wp:positionH relativeFrom="page"><wp:align>center</wp:align></wp:positionH>' +
    '<wp:positionV relativeFrom="page"><wp:align>center</wp:align></wp:positionV>' +
    `<wp:extent cx="${cx}" cy="${cy}"/><wp:effectExtent l="0" t="0" r="0" b="0"/><wp:wrapNone/>` +
    `<wp:docPr id="${drawingId}" name="SesWatermark"/><wp:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="0"/></wp:cNvGraphicFramePr>` +
    '<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic>' +
    `<pic:nvPicPr><pic:cNvPr id="${drawingId}" name="SesWatermark"/><pic:cNvPicPr/></pic:nvPicPr>` +
    `<pic:blipFill><a:blip r:embed="rId1"><a:alphaModFix amt="${amt}"/></a:blip><a:stretch><a:fillRect/></a:stretch></pic:blipFill>` +
    `<pic:spPr bwMode="auto"><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>` +
    '</pic:pic></a:graphicData></a:graphic></wp:anchor></w:drawing></w:r></w:p>'
  )
}

type Align = 'left' | 'right'

/** word/header1.xml（单数页/default，align=right）、word/header2.xml（双数页/even，align=left） */
function buildHeaderXml(align: Align, cachedStdCode: string, watermarkPara = ''): string {
  const pprXml = pPr([
    ['pStyle', '<w:pStyle w:val="SesHeader"/>'],
    ['jc', `<w:jc w:val="${align}"/>`],
  ])
  const paragraph = `<w:p>${pprXml}${fieldXml('STYLEREF "SES_封面文件编号" \\* MERGEFORMAT', cachedStdCode)}</w:p>${watermarkPara}`
  const ns = watermarkPara ? HDR_WATERMARK_NS : HDR_FTR_NS
  return XML_DECL + wrapElement('w:hdr', paragraph, ns)
}

/** word/footer1.xml（单数页，ind right=227）、word/footer2.xml（双数页，ind left=227） */
function buildFooterXml(align: Align): string {
  const indAttr = align === 'right' ? '<w:ind w:right="227"/>' : '<w:ind w:left="227"/>'
  const pprXml = pPr([
    ['pStyle', '<w:pStyle w:val="SesFooter"/>'],
    ['ind', indAttr],
    ['jc', `<w:jc w:val="${align}"/>`],
  ])
  const paragraph = `<w:p>${pprXml}${fieldXml('PAGE', '1')}</w:p>`
  return XML_DECL + wrapElement('w:ftr', paragraph, HDR_FTR_NS)
}

export interface HeaderFooterParts {
  header1: string
  header2: string
  footer1: string
  footer2: string
  frontHeader1?: string
  frontHeader2?: string
  extraParts?: Record<string, string>
  extraBinaries?: Record<string, string>
}

/** 计算当前水印配置会在奇/偶页眉槽位中启用水印（决定是否需要无水印前置页眉部件）。 */
export function watermarkHeaderSlots(watermark?: WatermarkConfig): { odd: boolean; even: boolean } {
  if (!watermark?.enabled) return { odd: false, even: false }
  const active =
    watermark.kind === 'text' ||
    (watermark.kind === 'image' && Boolean(watermark.dataUrl && parseCoverLogoDataUrl(watermark.dataUrl)))
  if (!active) return { odd: false, even: false }
  return { odd: true, even: watermark.frequency === 'every' }
}

/**
 * 生成页眉页脚部件（§2.3）。启用水印时，为前置部分生成对应的无水印页眉。
 */
export function buildHeaderFooterParts(
  stdCodeCached: string,
  watermark?: WatermarkConfig,
  allocateDrawingId?: () => number,
): HeaderFooterParts {
  let oddWatermarkPara = ''
  let evenWatermarkPara = ''
  const extraParts: Record<string, string> = {}
  const extraBinaries: Record<string, string> = {}
  let fallbackId = 9000
  const nextDrawingId = allocateDrawingId ?? (() => ++fallbackId)

  if (watermark?.enabled) {
    if (watermark.kind === 'text') {
      oddWatermarkPara = textWatermarkParagraphXml(watermark, 1)
      if (watermark.frequency === 'every') evenWatermarkPara = textWatermarkParagraphXml(watermark, 2)
    } else if (watermark.kind === 'image' && watermark.dataUrl) {
      const parsed = parseCoverLogoDataUrl(watermark.dataUrl)
      if (parsed) {
        const mediaTarget = `word/media/watermark.${parsed.ext}`
        extraBinaries[mediaTarget] = parsed.base64
        const relXml =
          `${XML_DECL}<Relationships xmlns="${RELS_NS}">` +
          `<Relationship Id="rId1" Type="${IMAGE_REL_TYPE}" Target="media/watermark.${parsed.ext}"/>` +
          '</Relationships>'
        oddWatermarkPara = imageWatermarkParagraphXml(watermark, nextDrawingId())
        extraParts['word/_rels/header1.xml.rels'] = relXml
        if (watermark.frequency === 'every') {
          evenWatermarkPara = imageWatermarkParagraphXml(watermark, nextDrawingId())
          extraParts['word/_rels/header2.xml.rels'] = relXml
        }
      }
    }
  }

  return {
    header1: buildHeaderXml('right', stdCodeCached, oddWatermarkPara),
    header2: buildHeaderXml('left', stdCodeCached, evenWatermarkPara),
    footer1: buildFooterXml('right'),
    footer2: buildFooterXml('left'),
    ...(oddWatermarkPara ? { frontHeader1: buildHeaderXml('right', stdCodeCached) } : {}),
    ...(evenWatermarkPara ? { frontHeader2: buildHeaderXml('left', stdCodeCached) } : {}),
    ...(Object.keys(extraParts).length > 0 ? { extraParts } : {}),
    ...(Object.keys(extraBinaries).length > 0 ? { extraBinaries } : {}),
  }
}

export interface EmptyHeaderFooterParts {
  emptyHeaderOdd: string
  emptyHeaderEven: string
  emptyFooterOdd: string
  emptyFooterEven: string
}

/** 生成封底节专用的四个独立空白页眉与页脚部件，用于打断非首节默认继承且避免同节奇偶槽位复用同一 r:id。 */
export function buildEmptyHeaderFooterParts(): EmptyHeaderFooterParts {
  const emptyHdr = () => XML_DECL + wrapElement('w:hdr', '<w:p/>', HDR_FTR_NS)
  const emptyFtr = () => XML_DECL + wrapElement('w:ftr', '<w:p/>', HDR_FTR_NS)
  return {
    emptyHeaderOdd: emptyHdr(),
    emptyHeaderEven: emptyHdr(),
    emptyFooterOdd: emptyFtr(),
    emptyFooterEven: emptyFtr(),
  }
}
