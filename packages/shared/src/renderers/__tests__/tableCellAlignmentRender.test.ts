import { describe, expect, it } from 'vitest'
import { irToPm } from '../../ir/irToPm'
import { pmToIr, type PMJsonNode } from '../../ir/pmToIr'
import { resolve } from '../../ir/resolve'
import type { IRDoc } from '../../ir/types'
import { parseXml46687 } from '../../xml46687/parse'
import type { XmlElement } from '../../xml46687/tree'
import { mapXml46687 } from '../../xml46687/import/facade'
import { renderDocx } from '../docx'
import { assertChildOrder, assertWellFormed } from '../docx/__tests__/helpers/checks'
import { renderHtml } from '../html'
import { getOutputSupportProblems } from '../outputBoundary'
import { exportXml46687 } from '../xml46687'
import { EMPTY_OPTIONS, completeMeta } from './xml46687Kit'

const text = (value: string): PMJsonNode => ({ type: 'text', text: value })

const p = (nodeId: string, ...content: PMJsonNode[]): PMJsonNode => ({
  type: 'stdParagraph',
  attrs: { nodeId },
  content,
})

const cell = (
  type: 'tableHeader' | 'tableCell',
  attrs: Record<string, unknown>,
  content: PMJsonNode[],
): PMJsonNode => ({
  type,
  attrs: { colspan: 1, rowspan: 1, ...attrs },
  content,
})

function buildSharedAlignmentDoc(): PMJsonNode {
  return {
    type: 'standardDoc',
    attrs: { standardType: 'national' },
    content: [{
      type: 'chapter',
      attrs: { nodeId: 'ch-align', secType: 'general' },
      content: [
        { type: 'chapterTitle', content: [text('技术要求')] },
        {
          type: 'stdTable',
          attrs: { nodeId: 't-align', headerRowCount: 1 },
          content: [
            { type: 'tableCaption', content: [text('参数与对齐验证表')] },
            {
              type: 'table',
              content: [
                {
                  type: 'tableRow',
                  content: [
                    cell('tableHeader', { nodeId: 'h0', textAlign: 'left', verticalAlign: 'top' }, [p('h0.p0', text('项目'))]),
                    cell('tableHeader', { nodeId: 'h1', textAlign: 'center', verticalAlign: 'middle' }, [p('h1.p0', text('中心表头'))]),
                    cell('tableHeader', { nodeId: 'h2', textAlign: 'right', verticalAlign: 'bottom' }, [p('h2.p0', text('右底表头'))]),
                    cell('tableHeader', { nodeId: 'h3' }, [p('h3.p0', text('默认表头'))]),
                  ],
                },
                {
                  type: 'tableRow',
                  content: [
                    cell('tableCell', { nodeId: 'c10', textAlign: 'justify', verticalAlign: 'top' }, [
                      p('c10.p0', text('第一段长文本用于验证两端对齐输出'), { type: 'tableFootnoteRef', attrs: { nodeId: 'fn-ref-1', targetId: 'fn-1' } }),
                      p('c10.p1', text('第二段同样应继承单元格对齐设置')),
                    ]),
                    cell('tableCell', { nodeId: 'c11', textAlign: 'right' }, [p('c11.p0', text('12.5'))]),
                    cell('tableCell', { nodeId: 'c12' }, [p('c12.p0', text('34.6'))]),
                    cell('tableCell', { nodeId: 'c13', textAlign: 'right', verticalAlign: 'bottom' }, [p('c13.p0')]),
                  ],
                },
                {
                  type: 'tableRow',
                  content: [
                    cell('tableCell', { nodeId: 'c20', rowspan: 2, textAlign: 'center', verticalAlign: 'bottom' }, [p('c20.p0', text('跨行合并'))]),
                    cell('tableCell', { nodeId: 'c21', colspan: 2, textAlign: 'left', verticalAlign: 'top' }, [p('c21.p0', text('跨列合并'))]),
                    cell('tableCell', { nodeId: 'c22' }, [p('c22.p0', text('普通'))]),
                  ],
                },
                {
                  type: 'tableRow',
                  content: [
                    cell('tableCell', { nodeId: 'c30' }, [p('c30.p0', text('甲'))]),
                    cell('tableCell', { nodeId: 'c31', textAlign: 'right' }, [p('c31.p0', text('乙'))]),
                    cell('tableCell', { nodeId: 'c32', verticalAlign: 'bottom' }, [p('c32.p0', text('丙'))]),
                  ],
                },
              ],
            },
            {
              type: 'tableNoteRow',
              content: [{
                type: 'note',
                attrs: { nodeId: 'note-1' },
                content: [text('表注说明保持默认格式。')],
              }],
            },
            {
              type: 'tableFootnoteRow',
              content: [{
                type: 'tableFootnoteEntry',
                attrs: { nodeId: 'fn-1' },
                content: [text('表脚注说明保持默认格式。')],
              }],
            },
          ],
        },
      ],
    }],
  }
}

function buildNodeIdsByPath(root: XmlElement): Map<string, string> {
  const ids = new Map<string, string>()
  const visit = (element: XmlElement): void => {
    ids.set(element.position!.path, `imp-${ids.size}`)
    for (const child of element.children) {
      if (child.type === 'element') visit(child)
    }
  }
  visit(root)
  return ids
}

function findPmTableCells(doc: PMJsonNode): PMJsonNode[][] {
  const rows: PMJsonNode[][] = []
  const visit = (node: PMJsonNode): void => {
    if (node.type === 'tableRow' && node.content) {
      rows.push(node.content)
      return
    }
    node.content?.forEach(visit)
  }
  visit(doc)
  return rows
}

function cellXmlByText(documentXml: string, snippet: string): string {
  const cells = [...documentXml.matchAll(/<w:tc>[\s\S]*?<\/w:tc>/g)].map(match => match[0])
  const found = cells.find(xml => xml.includes(snippet))
  if (!found) throw new Error(`未在 DOCX document.xml 中找到包含 "${snippet}" 的单元格`)
  return found
}

function paragraphXmlByStyle(documentXml: string, styleId: string): string[] {
  const paragraphs = [...documentXml.matchAll(/<w:p>[\s\S]*?<\/w:p>/g)].map(match => match[0])
  return paragraphs.filter(xml => xml.includes(`<w:pStyle w:val="${styleId}"/>`))
}

describe('表格单元格对齐跨格式导出一致性', () => {
  const pmDoc = buildSharedAlignmentDoc()
  const { doc: irDoc, warnings: pmWarnings } = pmToIr(pmDoc)
  const { languages: _xmlOnlyLanguages, ...sharedMeta } = completeMeta({ title: '表格单元格对齐一致性测试' })
  irDoc.meta = sharedMeta
  const { labels, problems: resolveProblems } = resolve(irDoc)

  it('PM → IR → Resolver 无告警，HTML/DOCX/XML46687 输出边界均放行', () => {
    expect(pmWarnings).toEqual([])
    expect(resolveProblems).toEqual([])
    for (const format of ['HTML', 'DOCX', 'XML46687'] as const) {
      expect(getOutputSupportProblems(irDoc, format), format).toEqual([])
    }
  })

  it.each(['screen', 'print'] as const)('HTML (%s) 在 th/td 上输出内联对齐样式且不改表题/表注/表脚注', variant => {
    const html = renderHtml(irDoc, labels, { variant })

    expect(html).toMatch(/<th[^>]*scope="col"[^>]*style="text-align:left;vertical-align:top"[^>]*>项目<\/th>/)
    expect(html).toMatch(/<th[^>]*scope="col"[^>]*style="text-align:center;vertical-align:middle"[^>]*>中心表头<\/th>/)
    expect(html).toMatch(/<th[^>]*scope="col"[^>]*style="text-align:right;vertical-align:bottom"[^>]*>右底表头<\/th>/)
    expect(html).toMatch(/<th scope="col"(?![^>]*style=)[^>]*>默认表头<\/th>/)

    expect(html).toMatch(/<td[^>]*style="text-align:justify;vertical-align:top"[^>]*><p class="ses-paragraph"[\s\S]*?第一段长文本用于验证两端对齐输出[\s\S]*?<p class="ses-paragraph"[\s\S]*?第二段同样应继承单元格对齐设置<\/p><\/td>/)
    expect(html).toMatch(/<td[^>]*style="text-align:right"[^>]*>12\.5<\/td>/)
    expect(html).toMatch(/<td(?![^>]*style=)[^>]*>34\.6<\/td>/)
    expect(html).toMatch(/<td[^>]*style="text-align:right;vertical-align:bottom"[^>]*><\/td>/)

    expect(html).toMatch(/<td rowspan="2"[^>]*style="text-align:center;vertical-align:bottom"[^>]*>跨行合并<\/td>/)
    expect(html).toMatch(/<td colspan="2"[^>]*style="text-align:left;vertical-align:top"[^>]*>跨列合并<\/td>/)
    expect(html).toMatch(/<td(?![^>]*style=)[^>]*>普通<\/td>/)
    expect(html).toMatch(/<td(?![^>]*style=)[^>]*>甲<\/td>/)
    expect(html).toMatch(/<td[^>]*style="text-align:right"[^>]*>乙<\/td>/)
    expect(html).toMatch(/<td[^>]*style="vertical-align:bottom"[^>]*>丙<\/td>/)

    expect(html).toMatch(/<div class="ses-table-caption">[^<]*参数与对齐验证表<\/div>/)
    expect(html).toMatch(/<tr class="ses-table-notes"><td colspan="4">/)
    expect(html).toMatch(/<tr class="ses-table-footnotes"><td colspan="4">/)
    expect(html).not.toMatch(/class="ses-table-(?:caption|notes|footnotes)"[^>]*style=/)
  })

  it('DOCX 正确写入 w:vAlign 与 w:jc（含多段、数值覆盖、空单元格、合并单元格）且结构合法', () => {
    const pkg = renderDocx(irDoc, labels, {
      images: {},
      formulaOmml: {},
      stage: 'working_draft',
      createdAt: '2026-12-30T00:00:00.000Z',
    })
    assertWellFormed(pkg)
    assertChildOrder(pkg)

    const xml = pkg.parts['word/document.xml']!

    const h0 = cellXmlByText(xml, '项目')
    expect(h0).toContain('<w:vAlign w:val="top"/>')
    expect(h0).toContain('<w:jc w:val="left"/>')

    const h1 = cellXmlByText(xml, '中心表头')
    expect(h1).toContain('<w:vAlign w:val="center"/>')
    expect(h1).toContain('<w:jc w:val="center"/>')

    const h2 = cellXmlByText(xml, '右底表头')
    expect(h2).toContain('<w:vAlign w:val="bottom"/>')
    expect(h2).toContain('<w:jc w:val="right"/>')

    const h3 = cellXmlByText(xml, '默认表头')
    expect(h3).toContain('<w:vAlign w:val="center"/>')
    expect(h3).not.toContain('<w:jc ')

    const c10 = cellXmlByText(xml, '第一段长文本用于验证两端对齐输出')
    expect(c10).toContain('<w:vAlign w:val="top"/>')
    expect(c10.match(/<w:jc w:val="both"\/>/g)).toHaveLength(2)

    const c11 = cellXmlByText(xml, '12.5')
    expect(c11).toContain('<w:pStyle w:val="SesTableCenter"/>')
    expect(c11).toContain('<w:jc w:val="right"/>')

    const c12 = cellXmlByText(xml, '34.6')
    expect(c12).toContain('<w:pStyle w:val="SesTableCenter"/>')
    expect(c12).not.toContain('<w:jc ')

    // 空单元格位于 r1 第 4 列（c12「34.6」紧邻之后）
    const c12Index = xml.indexOf(c12)
    const afterC12 = xml.slice(c12Index + c12.length)
    const emptyCell = /^<w:tc>[\s\S]*?<\/w:tc>/.exec(afterC12)?.[0] ?? ''
    expect(emptyCell).toContain('<w:vAlign w:val="bottom"/>')
    expect(emptyCell).toContain('<w:jc w:val="right"/>')

    const c20 = cellXmlByText(xml, '跨行合并')
    expect(c20).toContain('<w:vMerge w:val="restart"/>')
    expect(c20).toContain('<w:vAlign w:val="bottom"/>')
    expect(c20).toContain('<w:jc w:val="center"/>')

    const c21 = cellXmlByText(xml, '跨列合并')
    expect(c21).toContain('<w:gridSpan w:val="2"/>')
    expect(c21).toContain('<w:vAlign w:val="top"/>')
    expect(c21).toContain('<w:jc w:val="left"/>')

    const c31 = cellXmlByText(xml, '乙')
    expect(c31).toContain('<w:jc w:val="right"/>')

    const c32 = cellXmlByText(xml, '丙')
    expect(c32).toContain('<w:vAlign w:val="bottom"/>')
    expect(c32).not.toContain('<w:jc ')

    for (const styleId of ['SesTblCap', 'SesTableNote', 'SesTableFootnote']) {
      const paras = paragraphXmlByStyle(xml, styleId)
      expect(paras.length, styleId).toBeGreaterThan(0)
      for (const para of paras) {
        expect(para, styleId).not.toContain('<w:jc ')
      }
    }
  })

  it('XML46687 导出零告警并可往返解析回 PM，保留全部单元格对齐属性', () => {
    const exported = exportXml46687(irDoc, labels, EMPTY_OPTIONS)
    expect(exported.problems.filter(problem => problem.severity === 'error')).toEqual([])
    expect(exported.problems.filter(problem => problem.code === 'table-style-not-expressed')).toEqual([])
    expect(exported.xml).not.toBeNull()

    const xml = exported.xml!.replace(/>\s+</g, '><')
    expect(xml).toContain('<th align="left" valign="top">项目</th>')
    expect(xml).toContain('<th align="center" valign="middle">中心表头</th>')
    expect(xml).toContain('<th align="right" valign="bottom">右底表头</th>')
    expect(xml).toContain('<th>默认表头</th>')
    expect(xml).toContain('<td align="justify" valign="top">')
    expect(xml).toContain('<td align="right">12.5</td>')
    expect(xml).toContain('<td>34.6</td>')
    expect(xml).toContain('<td align="right" valign="bottom"/>')
    expect(xml).toContain('<td rowspan="2" align="center" valign="bottom">跨行合并</td>')
    expect(xml).toContain('<td colspan="2" align="left" valign="top">跨列合并</td>')
    expect(xml).toContain('<td align="right">乙</td>')
    expect(xml).toContain('<td valign="bottom">丙</td>')

    const parsed = parseXml46687(exported.xml!)
    expect(parsed.tree).not.toBeNull()
    const mapped = mapXml46687(parsed.tree!, {
      nodeIdsByPath: buildNodeIdsByPath(parsed.tree!.root),
      resources: new Map(),
    })
    expect(mapped.problems.filter(problem => problem.severity === 'error')).toEqual([])
    expect(mapped.ir).not.toBeNull()

    const roundTrippedPm = irToPm(mapped.ir!)
    const rows = findPmTableCells(roundTrippedPm)
    const matrix = rows.map(row => row.map(c => ({
      textAlign: c.attrs?.textAlign ?? null,
      verticalAlign: c.attrs?.verticalAlign ?? null,
    })))
    expect(matrix).toEqual([
      [
        { textAlign: 'left', verticalAlign: 'top' },
        { textAlign: 'center', verticalAlign: 'middle' },
        { textAlign: 'right', verticalAlign: 'bottom' },
        { textAlign: null, verticalAlign: null },
      ],
      [
        { textAlign: 'justify', verticalAlign: 'top' },
        { textAlign: 'right', verticalAlign: null },
        { textAlign: null, verticalAlign: null },
        { textAlign: 'right', verticalAlign: 'bottom' },
      ],
      [
        { textAlign: 'center', verticalAlign: 'bottom' },
        { textAlign: 'left', verticalAlign: 'top' },
        { textAlign: null, verticalAlign: null },
      ],
      [
        { textAlign: null, verticalAlign: null },
        { textAlign: 'right', verticalAlign: null },
        { textAlign: null, verticalAlign: 'bottom' },
      ],
    ])
  })

  it('DOCX 将单元格水平对齐透传到列表（含续段与嵌套列表）与单元格内注，且不泄漏到嵌套表与表注', () => {
    const doc: IRDoc = {
      schemaVersion: 1,
      meta: sharedMeta,
      front: { foreword: [], introduction: [] },
      body: [{
        kind: 'chapter',
        id: 'ch-nested',
        secType: 'general',
        title: [{ text: '技术要求' }],
        children: [{
          kind: 'table',
          id: 't-nested',
          caption: [{ text: '嵌套块对齐验证表' }],
          orientation: 'portrait',
          headerRowCount: 0,
          notes: [{
            kind: 'note',
            id: 'outer-tbl-note',
            content: [{ kind: 'paragraph', id: 'outer-tbl-note-p', content: [{ text: '外层表注' }] }],
          }],
          rows: [
            {
              id: 'nr0',
              cells: [
                {
                  id: 'nc-list-right',
                  colspan: 1,
                  rowspan: 1,
                  header: false,
                  style: { textAlign: 'right', verticalAlign: 'top' },
                  content: [{
                    kind: 'list',
                    id: 'nl-alpha',
                    listType: 'alpha',
                    items: [
                      {
                        id: 'nli-1',
                        content: [
                          { kind: 'paragraph', id: 'nli-1-p1', content: [{ text: '列表首段' }] },
                          { kind: 'paragraph', id: 'nli-1-p2', content: [{ text: '列表续段' }] },
                          {
                            kind: 'list',
                            id: 'nl-sub',
                            listType: 'number',
                            items: [{
                              id: 'nli-sub-1',
                              content: [{ kind: 'paragraph', id: 'nli-sub-1-p', content: [{ text: '二级列项' }] }],
                            }],
                          },
                        ],
                      },
                      {
                        id: 'nli-2',
                        content: [{ kind: 'paragraph', id: 'nli-2-p', content: [{ text: '第二项' }] }],
                      },
                    ],
                  }],
                },
                {
                  id: 'nc-list-default',
                  colspan: 1,
                  rowspan: 1,
                  header: false,
                  content: [{
                    kind: 'list',
                    id: 'nl-dash',
                    listType: 'dash',
                    items: [{
                      id: 'nli-dash-1',
                      content: [{ kind: 'paragraph', id: 'nli-dash-1-p', content: [{ text: '默认列项' }] }],
                    }],
                  }],
                },
              ],
            },
            {
              id: 'nr1',
              cells: [
                {
                  id: 'nc-note-center',
                  colspan: 1,
                  rowspan: 1,
                  header: false,
                  style: { textAlign: 'center' },
                  content: [{
                    kind: 'note',
                    id: 'cell-note',
                    content: [
                      { kind: 'paragraph', id: 'cell-note-p1', content: [{ text: '单元格内注首段' }] },
                      { kind: 'paragraph', id: 'cell-note-p2', content: [{ text: '单元格内注续段' }] },
                    ],
                  }],
                },
                {
                  id: 'nc-nested-table',
                  colspan: 1,
                  rowspan: 1,
                  header: false,
                  style: { textAlign: 'right' },
                  content: [{
                    kind: 'table',
                    id: 'inner-tbl',
                    caption: [{ text: '嵌套表' }],
                    orientation: 'portrait',
                    headerRowCount: 0,
                    notes: [{
                      kind: 'note',
                      id: 'inner-tbl-note',
                      content: [{ kind: 'paragraph', id: 'inner-tbl-note-p', content: [{ text: '嵌套表表注' }] }],
                    }],
                    rows: [{
                      id: 'ir0',
                      cells: [{
                        id: 'ic-0',
                        colspan: 1,
                        rowspan: 1,
                        header: false,
                        content: [{
                          kind: 'list',
                          id: 'il-dash',
                          listType: 'dash',
                          items: [{
                            id: 'ili-1',
                            content: [{ kind: 'paragraph', id: 'ili-1-p', content: [{ text: '嵌套表未对齐列项' }] }],
                          }],
                        }],
                      }],
                    }],
                  }],
                },
              ],
            },
          ],
        }],
      }],
      appendices: [],
      bibliography: [],
    }

    expect(getOutputSupportProblems(doc, 'DOCX')).toEqual([])
    expect(getOutputSupportProblems(doc, 'HTML')).toEqual([])

    const { labels: nestedLabels, problems } = resolve(doc)
    expect(problems).toEqual([])

    for (const variant of ['screen', 'print'] as const) {
      const html = renderHtml(doc, nestedLabels, { variant })
      expect(html).toMatch(/<td style="text-align:right;vertical-align:top"[^>]*>[\s\S]*?列表首段/)
      expect(html).toMatch(/<td(?![^>]*style=)[^>]*>[\s\S]*?默认列项/)
    }

    const pkg = renderDocx(doc, nestedLabels, {
      images: {},
      formulaOmml: {},
      stage: 'working_draft',
      createdAt: '2026-12-30T00:00:00.000Z',
    })
    assertWellFormed(pkg)
    assertChildOrder(pkg)

    const xml = pkg.parts['word/document.xml']!
    const paragraphs = [...xml.matchAll(/<w:p>[\s\S]*?<\/w:p>/g)].map(match => match[0])
    const paragraphByText = (snippet: string): string => {
      const found = paragraphs.find(item => item.includes(snippet))
      if (!found) throw new Error(`未在 DOCX document.xml 中找到包含 "${snippet}" 的段落`)
      return found
    }

    for (const snippet of ['列表首段', '列表续段', '二级列项', '第二项']) {
      expect(paragraphByText(snippet), snippet).toContain('<w:jc w:val="right"/>')
    }
    for (const snippet of ['单元格内注首段', '单元格内注续段']) {
      expect(paragraphByText(snippet), snippet).toContain('<w:jc w:val="center"/>')
    }
    for (const snippet of ['默认列项', '嵌套表未对齐列项', '嵌套表表注', '外层表注']) {
      expect(paragraphByText(snippet), snippet).not.toContain('<w:jc ')
    }
  })
})
