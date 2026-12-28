/**
 * DOCX 图片块渲染（docs/wp7-docx-delivery.md §5.8）。
 *
 * 图片数据由宿主提供；本模块只把数据转成 DrawingML 和 package related part，不读取文件、
 * 不解码图片、不使用浏览器或 Node API。图注及图内注由块分发器按 IR 顺序输出。
 */

import type { IRFigure, IRInlineImage, IRMeasure, NodeId } from '../../../ir/types'
import { emitParagraph, warn, type RenderContext } from './context'
import { plainRun } from './inline'
import { mmToEmu } from '../units'
import type { DocxRelatedPart } from '../package'
import type { DocxRenderOptions } from '../types'
import { escapeXmlAttr } from '../xml'
import { IMAGE_ONLY_CELL_MAX_HEIGHT_MM, IMAGE_ONLY_CELL_WIDTH_FRACTION } from '../../imageLayout'

export type DocxImage = DocxRenderOptions['images'][NodeId]

/**
 * 段落内第 `imageIndex`（从 0 起）个行内图在 `DocxRenderOptions.images` 中的资源键。
 * 与 io `collectImageResources` 保持同一约定，避免与图块 `figure.id` 冲突。
 */
export function inlineImageResourceKey(paragraphId: NodeId, imageIndex: number): string {
  return `${paragraphId}#img${imageIndex}`
}

export interface FigureImageOptions {
  /** 写入 document.xml.rels 的关系 ID，必须由 renderDocx 的公共分配器提供。 */
  relationshipId?: string
  /** 用于 media 路径和 wp:docPr id；按文档遍历顺序从 1 开始。 */
  mediaIndex?: number
  /** 版心最大宽度。默认按 orientation 使用 165 mm 或 252 mm。 */
  maxWidthMm?: number
  /** 版心最大高度。默认按版面方向预留图题空间（竖排 218 mm、横排 131 mm）。 */
  maxHeightMm?: number
}

export interface RenderedFigureImage {
  /** `P(SesFigure, drawing)`；资源缺失时是带提示文字的 SesFigure 段。 */
  xml: string
  /** 有图像时必须追加到 buildPackage 的 relatedParts。 */
  relatedPart?: DocxRelatedPart
}

const REL_IMAGE = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/image'
const IMAGE_NAMESPACES =
  'xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" ' +
  'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" ' +
  'xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture" ' +
  'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"'

/** 五号字（10.5pt）单倍行高 1.2em = 12.6pt = 4.445mm，用于行内图 size:S/M/L 的 1/2/3 倍行高换算。 */
const INLINE_IMAGE_LINE_HEIGHT_MM = 12.6 * (25.4 / 72)
/** 竖排正文版心高 238 mm − 3 mm 图片段余量 − 16.51 mm 两行图题（保守取 218 mm）。 */
export const PORTRAIT_FIGURE_MAX_HEIGHT_MM = 218
/** 横排正文版心高 151 mm − 3 mm 图片段余量 − 16.51 mm 两行图题（保守取 131 mm）。 */
export const LANDSCAPE_FIGURE_MAX_HEIGHT_MM = 131

function extensionFor(contentType: DocxImage['contentType']): 'png' | 'jpg' | 'gif' {
  switch (contentType) {
    case 'image/png': return 'png'
    case 'image/jpeg': return 'jpg'
    case 'image/gif': return 'gif'
  }
}

function isValidImage(image: DocxImage): boolean {
  const dpi = image.dpi ?? 96
  const supportedType = image.contentType === 'image/png' || image.contentType === 'image/jpeg' || image.contentType === 'image/gif'
  return supportedType && typeof image.base64 === 'string' && image.base64.length > 0 &&
    Number.isFinite(image.widthPx) && image.widthPx > 0 &&
    Number.isFinite(image.heightPx) && image.heightPx > 0 &&
    Number.isFinite(dpi) && dpi > 0 &&
    Number.isFinite((image.widthPx * 914400) / dpi) &&
    Number.isFinite((image.heightPx * 914400) / dpi)
}

function computeDrawingExtentEmu(
  image: DocxImage,
  maxWidthMm: number,
  size?: IRInlineImage['size'],
  dimensions?: { width?: IRMeasure; height?: IRMeasure },
  imageOnlyCell = false,
  mixedTableCell = false,
  maxHeightMm?: number,
): { widthEmu: number; heightEmu: number } {
  const maxWidthEmu = mmToEmu(maxWidthMm)
  if (size === 'S' || size === 'M' || size === 'L') {
    const mult = size === 'S' ? 1 : size === 'M' ? 2 : 3
    const baseHeightEmu = mmToEmu(mult * INLINE_IMAGE_LINE_HEIGHT_MM)
    const baseWidthEmu = baseHeightEmu * (image.widthPx / image.heightPx)
    const scale = baseWidthEmu > maxWidthEmu ? maxWidthEmu / baseWidthEmu : 1
    return {
      widthEmu: Math.max(1, Math.round(baseWidthEmu * scale)),
      heightEmu: Math.max(1, Math.round(baseHeightEmu * scale)),
    }
  }
  const dpi = image.dpi ?? 96
  const naturalWidthEmu = (image.widthPx * 914400) / dpi
  const naturalHeightEmu = (image.heightPx * 914400) / dpi
  const toEmu = (measure?: IRMeasure) => {
    if (!measure || !Number.isFinite(measure.value) || measure.value <= 0) return undefined
    const factors: Record<string, number> = { px: 9525, mm: 36000, cm: 360000, in: 914400, pt: 12700 }
    return factors[measure.unit] ? measure.value * factors[measure.unit]! : undefined
  }
  const specifiedWidth = toEmu(dimensions?.width), specifiedHeight = toEmu(dimensions?.height)
  const width = specifiedWidth ?? (specifiedHeight ? specifiedHeight * image.widthPx / image.heightPx : naturalWidthEmu)
  const height = specifiedHeight ?? (specifiedWidth ? specifiedWidth * image.heightPx / image.widthPx : naturalHeightEmu)
  const allowedWidth = imageOnlyCell ? maxWidthEmu * IMAGE_ONLY_CELL_WIDTH_FRACTION : maxWidthEmu
  const allowedHeight = imageOnlyCell
    ? mmToEmu(IMAGE_ONLY_CELL_MAX_HEIGHT_MM)
    : mixedTableCell
      ? mmToEmu(10.8 * 25.4 / 72)
      : mmToEmu(maxHeightMm ?? (maxWidthMm > 165 ? LANDSCAPE_FIGURE_MAX_HEIGHT_MM : PORTRAIT_FIGURE_MAX_HEIGHT_MM))
  const scale = Math.min(1, allowedWidth / width, allowedHeight / height)
  return {
    widthEmu: Math.max(1, Math.round(width * scale)),
    heightEmu: Math.max(1, Math.round(height * scale)),
  }
}

function drawingXml(
  alt: string,
  image: DocxImage,
  relationshipId: string,
  mediaIndex: number,
  maxWidthMm: number,
  size?: IRInlineImage['size'],
  dimensions?: { width?: IRMeasure; height?: IRMeasure },
  imageOnlyCell = false,
  mixedTableCell = false,
  maxHeightMm?: number,
): string {
  const { widthEmu, heightEmu } = computeDrawingExtentEmu(image, maxWidthMm, size, dimensions, imageOnlyCell, mixedTableCell, maxHeightMm)
  const name = `Image ${mediaIndex}`
  const rid = escapeXmlAttr(relationshipId)
  const safeName = escapeXmlAttr(name)
  const safeAlt = escapeXmlAttr(alt)

  return `<w:drawing ${IMAGE_NAMESPACES}><wp:inline distT="0" distB="0" distL="0" distR="0">` +
    `<wp:extent cx="${widthEmu}" cy="${heightEmu}"/>` +
    '<wp:effectExtent l="0" t="0" r="0" b="0"/>' +
    `<wp:docPr id="${mediaIndex}" name="${safeName}" descr="${safeAlt}"/>` +
    '<wp:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></wp:cNvGraphicFramePr>' +
    '<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">' +
    '<pic:pic><pic:nvPicPr>' +
    `<pic:cNvPr id="${mediaIndex}" name="${safeName}" descr="${safeAlt}"/><pic:cNvPicPr/>` +
    '</pic:nvPicPr><pic:blipFill>' +
    `<a:blip r:embed="${rid}"/><a:stretch><a:fillRect/></a:stretch>` +
    '</pic:blipFill><pic:spPr bwMode="auto"><a:xfrm><a:off x="0" y="0"/>' +
    `<a:ext cx="${widthEmu}" cy="${heightEmu}"/></a:xfrm>` +
    '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic>' +
    '</a:graphicData></a:graphic></wp:inline></w:drawing>'
}

/**
 * 渲染一个 IRFigure 的图片段，并返回对应图片关系部件。
 * 缺图或尺寸元数据无效时输出用户可见提示，并在 ctx.warnings 记录原因。
 */
export function renderFigureImage(
  ctx: RenderContext,
  figure: IRFigure,
  image: DocxImage | undefined,
  options: FigureImageOptions = {},
): RenderedFigureImage {
  if (!image) {
    warn(ctx, 'image-missing', `图片 "${figure.id}" 未提供资源，输出图片缺失提示`, figure.id)
    return { xml: emitParagraph(ctx, 'SesFigure', { runsXml: plainRun('〔图片缺失〕') }) }
  }
  if (!isValidImage(image)) {
    warn(ctx, 'image-invalid', `图片 "${figure.id}" 的字节或尺寸元数据无效，输出图片缺失提示`, figure.id)
    return { xml: emitParagraph(ctx, 'SesFigure', { runsXml: plainRun('〔图片缺失〕') }) }
  }

  const relationshipId = options.relationshipId
  const mediaIndex = options.mediaIndex
  if (!relationshipId || typeof mediaIndex !== 'number' || !Number.isSafeInteger(mediaIndex) || mediaIndex < 1) {
    throw new Error('renderFigureImage: 有效图片必须提供 relationshipId 与从 1 开始的 mediaIndex')
  }

  const isLandscape = figure.orientation === 'landscape' || (options.maxWidthMm !== undefined && options.maxWidthMm > 165)
  const maxWidthMm = options.maxWidthMm ?? (isLandscape ? 252 : 165)
  if (!Number.isFinite(maxWidthMm) || maxWidthMm <= 0) throw new Error('renderFigureImage: maxWidthMm 必须为正数')
  const maxHeightMm = options.maxHeightMm ?? (isLandscape ? LANDSCAPE_FIGURE_MAX_HEIGHT_MM : PORTRAIT_FIGURE_MAX_HEIGHT_MM)
  if (!Number.isFinite(maxHeightMm) || maxHeightMm <= 0) throw new Error('renderFigureImage: maxHeightMm 必须为正数')
  const extension = extensionFor(image.contentType)
  const target = `word/media/image${mediaIndex}.${extension}`
  const alt = figure.caption.map((run) => run.text).join('')
  return {
    xml: emitParagraph(ctx, 'SesFigure', {
      runsXml: `<w:r>${drawingXml(alt, image, relationshipId, mediaIndex, maxWidthMm, undefined, { width: figure.imageWidth, height: figure.imageHeight }, false, false, maxHeightMm)}</w:r>`,
    }),
    relatedPart: {
      id: relationshipId,
      target,
      relationshipType: REL_IMAGE,
      content: image.base64,
      binary: true,
    },
  }
}

function resolveInlineImageResource(
  images: DocxRenderOptions['images'] | undefined,
  inlineImage: IRInlineImage,
  ownerId: NodeId | undefined,
  imageIndex: number,
): DocxImage | undefined {
  if (!images) return undefined
  const key = ownerId ? inlineImageResourceKey(ownerId, imageIndex) : undefined
  return (key ? images[key] : undefined)
    ?? (inlineImage.resourceId ? images[inlineImage.resourceId] : undefined)
    ?? (inlineImage.src ? images[inlineImage.src] : undefined)
}

/**
 * 计算段落内行内图在给定可用宽度下的实际渲染宽高（单位 mm），供表格分页与行高估算复用。
 * 资源缺失或尺寸元数据无效时返回 `undefined`。
 */
export function inlineImageExtentMm(
  images: DocxRenderOptions['images'] | undefined,
  inlineImage: IRInlineImage,
  ownerId: NodeId | undefined,
  imageIndex: number,
  maxWidthMm: number,
  imageOnlyCell = false,
  mixedTableCell = false,
): { widthMm: number; heightMm: number } | undefined {
  const image = resolveInlineImageResource(images, inlineImage, ownerId, imageIndex)
  if (!image || !isValidImage(image) || !Number.isFinite(maxWidthMm) || maxWidthMm <= 0) return undefined
  const { widthEmu, heightEmu } = computeDrawingExtentEmu(image, maxWidthMm, inlineImage.size, undefined, imageOnlyCell, mixedTableCell)
  return {
    widthMm: widthEmu / 36000,
    heightMm: heightEmu / 36000,
  }
}

/**
 * 渲染段落内的行内图（`IRInline.image`）为 `<w:r><w:drawing>...</w:drawing></w:r>`，
 * 并将对应的图片关系部件登记到 `ctx.relatedParts`。缺图或尺寸无效时回退为 `〔图片缺失〕` 并记录 warning。
 */
export function renderInlineImageRun(
  ctx: RenderContext,
  inlineImage: IRInlineImage,
  ownerId: NodeId | undefined,
  imageIndex: number,
  maxWidthMm = 165,
  imageOnlyCell = false,
  mixedTableCell = false,
): string {
  const image = resolveInlineImageResource(ctx.resources.images, inlineImage, ownerId, imageIndex)
  const labelId = ownerId ?? inlineImage.resourceId ?? 'inlineImage'
  if (!image) {
    warn(ctx, 'image-missing', `行内图片 "${labelId}" 未提供资源，输出图片缺失提示`, ownerId)
    return plainRun('〔图片缺失〕')
  }
  if (!isValidImage(image)) {
    warn(ctx, 'image-invalid', `行内图片 "${labelId}" 的字节或尺寸元数据无效，输出图片缺失提示`, ownerId)
    return plainRun('〔图片缺失〕')
  }
  if (!Number.isFinite(maxWidthMm) || maxWidthMm <= 0) throw new Error('renderInlineImageRun: maxWidthMm 必须为正数')
  const { relationshipId, mediaIndex } = ctx.allocateImage()
  const extension = extensionFor(image.contentType)
  const target = `word/media/image${mediaIndex}.${extension}`
  ctx.relatedParts.push({
    id: relationshipId,
    target,
    relationshipType: REL_IMAGE,
    content: image.base64,
    binary: true,
  })
  return `<w:r>${drawingXml(inlineImage.alt ?? '', image, relationshipId, mediaIndex, maxWidthMm, inlineImage.size, undefined, imageOnlyCell, mixedTableCell)}</w:r>`
}
