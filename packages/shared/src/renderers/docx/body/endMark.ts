import { END_MARK_GAP_PT, END_MARK_LENGTH_MM, END_MARK_STROKE_PT } from '../../endMark'
import { mmToEmu } from '../units'
import { emitParagraph, type RenderContext } from './context'

const WPS = 'http://schemas.microsoft.com/office/word/2010/wordprocessingShape'
const EMU_PER_PT = 12700
const length = mmToEmu(END_MARK_LENGTH_MM)
const stroke = Math.round(END_MARK_STROKE_PT * EMU_PER_PT)

/** 用平头矢量直线绘制终结线，端点即实际线段边界，横竖排线长一致且不受段落边框延伸影响。 */
export function renderEndMark(ctx: RenderContext, landscape: boolean): string {
  // 锚点相对行顶定位。线条沿中心描边，偏移量计入半个线宽，保证上缘与行顶相距 25 磅。
  const offset = Math.round(END_MARK_GAP_PT * EMU_PER_PT + stroke / 2)
  const drawing = '<w:drawing xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" ' +
    `xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:wps="${WPS}">` +
    '<wp:anchor distT="0" distB="0" distL="0" distR="0" simplePos="0" relativeHeight="0" behindDoc="0" locked="0" layoutInCell="1" allowOverlap="1">' +
    '<wp:simplePos x="0" y="0"/>' +
    '<wp:positionH relativeFrom="column"><wp:align>center</wp:align></wp:positionH>' +
    `<wp:positionV relativeFrom="line"><wp:posOffset>${offset}</wp:posOffset></wp:positionV>` +
    `<wp:extent cx="${length}" cy="0"/><wp:wrapNone/>` +
    `<wp:docPr id="${ctx.allocateDrawingId()}" name="终结线"/>` +
    `<a:graphic><a:graphicData uri="${WPS}"><wps:wsp><wps:cNvSpPr/><wps:spPr>` +
    `<a:xfrm><a:off x="0" y="0"/><a:ext cx="${length}" cy="0"/></a:xfrm>` +
    '<a:prstGeom prst="line"><a:avLst/></a:prstGeom><a:noFill/>' +
    `<a:ln w="${stroke}" cap="flat"><a:solidFill><a:srgbClr val="000000"/></a:solidFill><a:prstDash val="solid"/></a:ln>` +
    '</wps:spPr><wps:bodyPr/></wps:wsp></a:graphicData></a:graphic></wp:anchor></w:drawing>'
  return emitParagraph(ctx, landscape ? 'SesEndMarkLandscape' : 'SesEndMark', { runsXml: `<w:r>${drawing}</w:r>` })
}
