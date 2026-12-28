import { describe, expect, it } from 'vitest'
import type { IRDoc, IRFigure, IRTable } from '../../ir/types'
import { resolve } from '../../ir/resolve'
import { renderDocxTraced } from './render'
import { docxOutline } from './__tests__/helpers/outline'
import { assertWellFormed, assertChildOrder } from './__tests__/helpers/checks'

const image = {
  base64: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl6oJ8AAAAASUVORK5CYII=',
  contentType: 'image/png' as const,
  widthPx: 1,
  heightPx: 1,
}

function landscapeFigure(id: string): IRFigure {
  return { kind: 'figure', id, caption: [{ text: id }], orientation: 'landscape', src: `asset:${id}`, notes: [] }
}

function landscapeTable(id: string): IRTable {
  return {
    kind: 'table', id, caption: [{ text: id }], orientation: 'landscape', headerRowCount: 1,
    rows: [{ id: `${id}-row`, cells: [{ id: `${id}-cell`, colspan: 1, rowspan: 1, header: true, content: [{ kind: 'paragraph', id: `${id}-p`, content: [{ text: '测试' }] }] }] }],
    notes: [],
  }
}

function docWith(children: IRDoc['body'][number]['children']): IRDoc {
  return {
    schemaVersion: 1,
    meta: { title: '横排样稿', stdCode: 'GB/T 12345—2026', standardType: 'gb' },
    front: { foreword: [], introduction: [] },
    body: [{ kind: 'chapter', id: 'ch1', secType: 'general', title: [{ text: '范围' }], children }],
    appendices: [], bibliography: [],
  }
}

function render(doc: IRDoc) {
  const { labels } = resolve(doc)
  return renderDocxTraced(doc, labels, {
    images: { fig1: image }, formulaOmml: {}, stage: 'working_draft', createdAt: '2026-09-29T08:00:00Z',
  }).pkg
}

describe('WP7.4 横排分节', () => {
  it.each(['portrait', 'landscape'] as const)('%s 末图后只有一条居中的 41.4 mm × 1 pt 矢量终结线', (orientation) => {
    const pkg = render(docWith([{ ...landscapeFigure('fig1'), orientation }]))
    const xml = pkg.parts['word/document.xml']!
    expect(xml).toContain('<w:document');
    expect(() => assertWellFormed(pkg)).not.toThrow()
    const style = orientation === 'landscape' ? 'SesEndMarkLandscape' : 'SesEndMark'
    const last = xml.slice(xml.lastIndexOf('<w:p>'), xml.lastIndexOf('</w:p>'))
    expect(last).toContain(`<w:pStyle w:val="${style}"/>`)
    expect(last).not.toContain('<w:pBdr')
    expect(last).not.toContain('<a:blip')
    expect(last).toContain('<mc:AlternateContent><mc:Choice Requires="wps">')
    expect(last).toContain('<mc:Fallback><w:pict><v:line')
    expect(xml.match(/<wps:wsp>/g)).toHaveLength(1)
    expect(last).toContain('<wp:positionH relativeFrom="column"><wp:align>center</wp:align>')
    expect(last).toContain('<wp:positionV relativeFrom="line"><wp:posOffset>323850</wp:posOffset>')
    expect(last).toContain('<wp:extent cx="1490400" cy="0"/>')
    expect(last).toContain('<wp:effectExtent l="0" t="0" r="0" b="0"/>')
    expect(last).toContain('<wp:cNvGraphicFramePr/>')
    expect(last).toContain('<wps:cNvCnPr/>')
    expect(last).not.toContain('<wps:cNvSpPr')
    expect(last).toContain('<a:ext cx="1490400" cy="0"/>')
    expect(last).toContain('<a:prstGeom prst="line">')
    expect(last).toContain('<a:ln w="12700" cap="flat"><a:solidFill><a:srgbClr val="000000"/>')
    const ids = [...xml.matchAll(/<wp:docPr id="(\d+)"/g)].map(m => m[1])
    expect(new Set(ids).size).toBe(ids.length)
    expect(Object.keys(pkg.binaries)).toHaveLength(3) // 封面两图、正文一图
  })

  it('引言内横排节沿用罗马页码，正文仍从阿拉伯页码 1 开始', () => {
    const doc = docWith([])
    doc.front.introduction = [landscapeFigure('fig1')]
    const sections = docxOutline(render(doc)).split('\n').filter((line) => line.startsWith('§'))
    expect(sections).toEqual([
      '§ type=nextPage pgNumType=— start=— orient=— refs=0',
      '§ type=oddPage pgNumType=upperRoman start=1 orient=— refs=4',
      '§ type=nextPage pgNumType=upperRoman start=— orient=— refs=0',
      '§ type=nextPage pgNumType=upperRoman start=— orient=landscape refs=0',
      '§ type=oddPage pgNumType=decimal start=1 orient=— refs=0',
    ])
  })

  it('连续横排图和表共用一节，后续竖排内容恢复纸张方向并续编页码', () => {
    const doc = docWith([
      { kind: 'paragraph', id: 'p1', content: [{ text: '竖排前' }] },
      landscapeFigure('fig1'), landscapeTable('tab1'),
      { kind: 'paragraph', id: 'p2', content: [{ text: '竖排后' }] },
    ])
    const pkg = render(doc)
    expect(() => assertWellFormed(pkg)).not.toThrow()
    const outline = docxOutline(pkg)
    const sections = outline.split('\n').filter((line) => line.startsWith('§'))
    expect(sections.map((line) => line.match(/orient=([^ ]+)/)?.[1])).toEqual(['—', '—', '—', 'landscape', '—'])
    expect(sections[3]).toContain('pgNumType=decimal start=—')
    expect(sections[4]).toContain('pgNumType=decimal start=—')
    expect(pkg.parts['word/document.xml']).not.toContain('<!--SES:landscape:')
    expect(Object.keys(pkg.binaries)).toEqual([
      'word/media/image1.png', // GB 封面标志
      'word/media/image2.png', // 国家标准发布机构
      'word/media/image3.png', // 横排图
    ])
    expect(pkg.binaries['word/media/image3.png']).toBe(image.base64)
  })

  it.each(['portrait', 'landscape'] as const)('相邻%s表保持独立，不能被Word合并并复用第一张表的重复表头', (orientation) => {
    const first = { ...landscapeTable('table-1'), orientation }
    const second = { ...landscapeTable('table-2'), orientation }
    const pkg = render(docWith([first, second]))
    const xml = pkg.parts['word/document.xml']!
    expect(xml).not.toContain('</w:tbl><w:tbl>')
    // 两表之间只有后一张表的表题段，不再有普通空段。
    expect(xml).toMatch(/<\/w:tbl><w:p><w:pPr><w:pStyle w:val="SesTblCap"\/><\/w:pPr><w:r><w:t xml:space="preserve">table-2<\/w:t><\/w:r><\/w:p><w:tbl>/)
    expect(xml).not.toMatch(/<\/w:tbl><w:p><w:pPr><w:pStyle w:val="SesNormal"\/><\/w:pPr><\/w:p>/)
    expect(xml.match(/<w:tbl>/g)).toHaveLength(2)
    assertWellFormed(pkg)
    assertChildOrder(pkg)
    const sections = docxOutline(pkg).split('\n').filter(line => line.startsWith('§'))
    expect(sections.filter(line => line.includes('orient=landscape'))).toHaveLength(orientation === 'landscape' ? 1 : 0)
  })

  it('末要素为横排表时终结线保留在横排节，且不额外开竖排节', () => {
    const finalTable = landscapeTable('tab-end')
    finalTable.rows.push({
      id: 'tab-end-body',
      cells: [{ id: 'tab-end-body-cell', colspan: 1, rowspan: 1, header: false,
        content: [{ kind: 'paragraph', id: 'tab-end-body-p', content: [{ text: '末行数据' }] }] }],
    })
    const pkg = render(docWith([finalTable]))
    const outline = docxOutline(pkg)
    const sections = outline.split('\n').filter((line) => line.startsWith('§'))
    expect(sections.map((line) => line.match(/orient=([^ ]+)/)?.[1])).toEqual(['—', '—', '—', 'landscape'])
    expect(outline).toMatch(/SesEndMarkLandscape │ — │ 〔图〕\n§ type=nextPage pgNumType=decimal start=— orient=landscape refs=0$/)
    const xml = pkg.parts['word/document.xml']!
    const lastRow = xml.slice(xml.lastIndexOf('<w:tr>'), xml.lastIndexOf('</w:tr>') + '</w:tr>'.length)
    expect(lastRow).toContain('<w:cantSplit/>')
    expect(lastRow).toContain('<w:keepNext/>')
    expect(lastRow).toContain('末行数据')
  })
})
