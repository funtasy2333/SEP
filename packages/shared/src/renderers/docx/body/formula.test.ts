import { describe, expect, it } from 'vitest'
import type { IRDoc, IRFormula, IRTable, ResolvedLabel } from '../../../ir/types'
import { resolve } from '../../../ir/resolve'
import { renderDocxTraced } from '../render'
import { assertChildOrder, assertNumberingIntegrity, assertWellFormed } from '../__tests__/helpers/checks'
import { findChild, parseXml, type XmlElement } from '../__tests__/helpers/xmlTree'
import { renderBlocks } from './block'
import { createRenderContext } from './context'
import { computeFormulaColumnWidths, renderFormula } from './formula'

const W_NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
const M_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/math'

function parseFragment(xml: string): XmlElement {
  return parseXml(`<w:root xmlns:w="${W_NS}" xmlns:m="${M_NS}">${xml}</w:root>`)
}

function cellsOfFirstTable(xml: string): XmlElement[] {
  const root = parseFragment(xml)
  const tbl = findChild(root, 'w:tbl')!
  const tr = findChild(tbl, 'w:tr')!
  return tr.children.filter((child): child is XmlElement => child.kind === 'element' && child.name === 'w:tc')
}

function cellWidth(tc: XmlElement): number {
  const tcPr = findChild(tc, 'w:tcPr')!
  return Number(findChild(tcPr, 'w:tcW')!.attrs['w:w'])
}

const FORMULA: IRFormula = {
  kind: 'formula',
  id: 'f-a1',
  latex: String.raw`x < 0`,
  numbered: true,
  whereList: [
    {
      id: 'f-a1.w0',
      term: [{ text: 'x' }],
      definition: [{ text: '变量取值；满足条件时使用。' }],
    },
    {
      id: 'f-a1.w1',
      term: [{ text: 'n' }],
      definition: [{ text: '样本数。' }],
    },
  ],
}

const LABELS: Record<string, ResolvedLabel> = {
  'f-a1': { label: '(A.1)', xmlId: 'formula_A.1', refText: '公式(A.1)' },
}

describe('DOCX 公式段', () => {
  it('有编号公式输出三列无边框固定布局表格：中列纯 m:oMathPara，右列清除继承制表位并排点线与宋体编号，式中条目保留悬挂缩进', () => {
    const ctx = createRenderContext(LABELS)
    const xml = renderFormula(ctx, FORMULA, '<m:oMath xmlns:m="urn:m"><m:r><m:t>x</m:t></m:r></m:oMath>')

    const cells = cellsOfFirstTable(xml)
    expect(cells).toHaveLength(3)
    const [leftWidth, centerWidth, rightWidth] = cells.map(cellWidth)
    expect(leftWidth! + centerWidth! + rightWidth!).toBe(9355)
    expect(Math.abs(leftWidth! - rightWidth!)).toBeLessThanOrEqual(1)

    expect(xml).toContain('<w:tblLayout w:type="fixed"/>')
    expect(xml).toContain('<w:top w:val="none" w:sz="0" w:space="0" w:color="auto"/>')
    expect(xml).toContain('<w:vAlign w:val="center"/>')

    const leftPara = findChild(cells[0]!, 'w:p')!
    expect(findChild(leftPara, 'w:r')).toBeUndefined()

    const centerPara = findChild(cells[1]!, 'w:p')!
    expect(findChild(findChild(centerPara, 'w:pPr')!, 'w:jc')?.attrs['w:val']).toBe('center')
    expect(findChild(centerPara, 'm:oMathPara')).toBeDefined()
    expect(findChild(centerPara, 'w:r')).toBeUndefined()

    const rightPara = findChild(cells[2]!, 'w:p')!
    const tabs = findChild(findChild(rightPara, 'w:pPr')!, 'w:tabs')!
    const tabAttrs = tabs.children
      .filter((child): child is XmlElement => child.kind === 'element' && child.name === 'w:tab')
      .map((tab) => tab.attrs)
    expect(tabAttrs).toContainEqual({ 'w:val': 'clear', 'w:pos': '4677' })
    expect(tabAttrs).toContainEqual({ 'w:val': 'clear', 'w:pos': '9355' })
    expect(tabAttrs).toContainEqual({ 'w:val': 'right', 'w:leader': 'dot', 'w:pos': String(rightWidth) })
    expect(xml).toContain('<w:t xml:space="preserve">（A.1）</w:t>')

    expect(xml).toContain('<w:pStyle w:val="SesWhereLabel"/>')
    expect(xml).toContain('<w:t xml:space="preserve">式中：</w:t>')
    expect(xml).toContain('<w:pStyle w:val="SesWhereItem"/>')
    expect(xml).toContain('<w:tab w:val="left" w:pos="735"/>')
    expect(xml).toContain('<w:ind w:left="1155" w:hanging="735"/>')
    expect(xml).toContain('——')
    expect(ctx.warnings).toEqual([])
  })

  it('OMML 缺失时写 LaTeX 文本并记录公式降级告警', () => {
    const ctx = createRenderContext(LABELS)
    const xml = renderFormula(ctx, { ...FORMULA, whereList: [] })

    expect(xml).toContain('<w:tbl>')
    expect(xml).toContain('<w:t xml:space="preserve">x &lt; 0</w:t>')
    expect(xml).toContain('<w:t xml:space="preserve">（A.1）</w:t>')
    expect(ctx.warnings).toEqual([{
      code: 'formula-missing-omml',
      nodeId: 'f-a1',
      message: '公式 "f-a1" 缺少 OMML，已回退为 LaTeX 源码文本',
    }])
  })

  it('未编号公式输出独立居中 m:oMathPara 段落，不包表格、不含制表符或 w:r', () => {
    const ctx = createRenderContext({})
    const xml = renderFormula(ctx, { ...FORMULA, numbered: false, whereList: [] }, '<m:oMath/>')

    expect(xml).not.toContain('<w:tbl>')
    expect(xml).not.toContain('<w:tab')
    expect(xml).not.toContain('<w:r>')
    expect(xml).toContain('<w:jc w:val="center"/>')
    expect(xml).toContain('<m:oMathPara><m:oMath/></m:oMathPara>')
    expect(xml).not.toContain('（A.1）')
    expect(ctx.warnings).toEqual([])
  })

  it('编号公式缺少 label 时退回独立居中段落、省略编号并记 label-missing', () => {
    const ctx = createRenderContext({})
    const xml = renderFormula(ctx, { ...FORMULA, whereList: [] }, '<m:oMath/>')

    expect(xml).not.toContain('<w:tbl>')
    expect(xml).not.toContain('<w:tab')
    expect(xml).not.toContain('<w:r>')
    expect(xml).toContain('<m:oMathPara><m:oMath/></m:oMathPara>')
    expect(ctx.warnings).toEqual([{
      code: 'label-missing',
      nodeId: 'f-a1',
      message: '公式 "f-a1" 需要编号但 labels 中没有 label，不写编号',
    }])
  })

  it('已包含 m:oMathPara 的 OMML 不重复包裹', () => {
    const ctx = createRenderContext({})
    const xml = renderFormula(
      ctx,
      { ...FORMULA, numbered: false, whereList: [] },
      '<m:oMathPara><m:oMath><m:r><m:t>x</m:t></m:r></m:oMath></m:oMathPara>',
    )
    expect(xml.match(/<m:oMathPara\b/g)).toHaveLength(1)
  })

  it('列宽分配支持横排（252mm）、窄容器与超宽公式，始终保持三列正整数且总宽守恒', () => {
    const landscapeXml = renderFormula(
      createRenderContext(LABELS),
      { ...FORMULA, whereList: [] },
      '<m:oMath><m:f><m:num><m:r><m:t>2A+B</m:t></m:r></m:num><m:den><m:r><m:t>N</m:t></m:r></m:den></m:f></m:oMath>',
      252,
    )
    const landscapeCells = cellsOfFirstTable(landscapeXml)
    const lw = landscapeCells.map(cellWidth)
    expect(lw[0]! + lw[1]! + lw[2]!).toBe(14287)
    expect(Math.abs(lw[0]! - lw[2]!)).toBeLessThanOrEqual(1)

    const [wideLeft, wideCenter, wideRight] = computeFormulaColumnWidths(9355, 9000, '（12）')
    expect(wideLeft).toBeGreaterThanOrEqual(1)
    expect(wideCenter).toBeGreaterThanOrEqual(1)
    expect(wideRight).toBeGreaterThanOrEqual(1050)
    expect(wideLeft + wideCenter + wideRight).toBe(9355)

    const [tinyLeft, tinyCenter, tinyRight] = computeFormulaColumnWidths(1200, 3000, '（A.10）')
    expect(tinyLeft).toBeGreaterThanOrEqual(1)
    expect(tinyCenter).toBeGreaterThanOrEqual(1)
    expect(tinyRight).toBeGreaterThanOrEqual(1)
    expect(tinyLeft + tinyCenter + tinyRight).toBe(1200)
  })

  it('数据表后紧接编号公式、以及连续两个编号公式时，不产生 </w:tbl><w:tbl>', () => {
    const labels: Record<string, ResolvedLabel> = {
      t1: { label: '表1', xmlId: 'tbl_1', refText: '表1' },
      f1: { label: '(1)', xmlId: 'formula_1', refText: '公式(1)' },
      f2: { label: '(2)', xmlId: 'formula_2', refText: '公式(2)' },
    }
    const table: IRTable = {
      kind: 'table',
      id: 't1',
      caption: [{ text: '示例表' }],
      orientation: 'portrait',
      headerRowCount: 1,
      rows: [{ id: 'r1', cells: [{ id: 'c1', colspan: 1, rowspan: 1, header: true, content: [{ kind: 'paragraph', id: 'p1', content: [{ text: '列' }] }] }] }],
      notes: [],
    }
    const f1: IRFormula = { kind: 'formula', id: 'f1', latex: 'a=b', numbered: true, whereList: [] }
    const f2: IRFormula = { kind: 'formula', id: 'f2', latex: 'c=d', numbered: true, whereList: [] }

    const ctx = createRenderContext(labels, new Map(), {
      images: {},
      formulaOmml: { f1: '<m:oMath/>', f2: '<m:oMath/>' },
    })
    const xml = renderBlocks(ctx, [table, f1, f2], { scopeKey: 'ch1' })

    expect(xml.match(/<w:tbl>/g)).toHaveLength(3)
    expect(xml).not.toContain('</w:tbl><w:tbl>')
    expect(() => parseFragment(xml)).not.toThrow()
  })

  it('文档末尾为编号公式时，keepLastContentWithEndMark 为末行写入 keepNext 且通过结构校验', () => {
    const doc: IRDoc = {
      schemaVersion: 1,
      meta: { standardType: 'gb', title: '末段公式测试', stdCode: 'GB/T 1—2026' },
      front: { foreword: [], introduction: [] },
      body: [{
        kind: 'chapter',
        id: 'ch1',
        secType: 'general',
        title: [{ text: '计算' }],
        children: [{
          kind: 'formula',
          id: 'f-end',
          latex: String.raw`\frac{a}{b}`,
          numbered: true,
          whereList: [],
        }],
      }],
      appendices: [],
      bibliography: [],
    }
    const { labels } = resolve(doc)
    const { pkg } = renderDocxTraced(doc, labels, {
      formulaOmml: { 'f-end': '<m:oMath><m:f><m:num><m:r><m:t>a</m:t></m:r></m:num><m:den><m:r><m:t>b</m:t></m:r></m:den></m:f></m:oMath>' },
      images: {},
      stage: 'approval_draft',
      createdAt: '2026-10-18T00:00:00Z',
    })

    const documentXml = pkg.parts['word/document.xml']!
    const lastTbl = documentXml.match(/<w:tbl>[\s\S]*?<\/w:tbl>(?=<w:p><w:pPr><w:pStyle w:val="SesEndMark"\/>)/)?.[0]
    expect(lastTbl).toBeDefined()
    expect(lastTbl!.match(/<w:keepNext\/>/g)).toHaveLength(3)
    expect(() => assertWellFormed(pkg)).not.toThrow()
    expect(() => assertChildOrder(pkg)).not.toThrow()
    expect(() => assertNumberingIntegrity(pkg)).not.toThrow()
  })

  it('表注末尾为无式中条目的编号公式时，表注单元格末尾补写空段落，不产生 </w:tbl></w:tc>', () => {
    const tableWithFormulaNote: IRTable = {
      kind: 'table',
      id: 't-note',
      caption: [{ text: '含公式表注的表格' }],
      orientation: 'portrait',
      headerRowCount: 1,
      rows: [{
        id: 'r1',
        cells: [{
          id: 'c1',
          colspan: 1,
          rowspan: 1,
          header: true,
          content: [{ kind: 'paragraph', id: 'p1', content: [{ text: '列' }] }],
        }],
      }],
      notes: [{
        kind: 'note',
        id: 'n1',
        content: [
          { kind: 'paragraph', id: 'np1', content: [{ text: '计算公式见下：' }] },
          { kind: 'formula', id: 'nf1', latex: String.raw`\frac{a}{b}`, numbered: true, whereList: [] },
        ],
      }],
    }
    const labels: Record<string, ResolvedLabel> = {
      't-note': { label: '表1', xmlId: 'tbl_1', refText: '表1' },
      n1: { label: '注：', xmlId: 'note_1', refText: '注' },
      nf1: { label: '(1)', xmlId: 'formula_1', refText: '公式(1)' },
    }
    const ctx = createRenderContext(labels, new Map(), {
      images: {},
      formulaOmml: { nf1: '<m:oMath><m:f><m:num><m:r><m:t>a</m:t></m:r></m:num><m:den><m:r><m:t>b</m:t></m:r></m:den></m:f></m:oMath>' },
    })

    const xml = renderBlocks(ctx, [tableWithFormulaNote], { scopeKey: 'ch1' })
    expect(xml).not.toContain('</w:tbl></w:tc>')
    expect(xml).toContain('</w:tbl><w:p/></w:tc>')
    expect(() => parseFragment(xml)).not.toThrow()

    const doc: IRDoc = {
      schemaVersion: 1,
      meta: { standardType: 'gb', title: '表注公式测试', stdCode: 'GB/T 1—2026' },
      front: { foreword: [], introduction: [] },
      body: [{
        kind: 'chapter',
        id: 'ch1',
        secType: 'general',
        title: [{ text: '计算' }],
        children: [tableWithFormulaNote],
      }],
      appendices: [],
      bibliography: [],
    }
    const resolved = resolve(doc)
    const { pkg } = renderDocxTraced(doc, resolved.labels, {
      formulaOmml: { nf1: '<m:oMath><m:f><m:num><m:r><m:t>a</m:t></m:r></m:num><m:den><m:r><m:t>b</m:t></m:r></m:den></m:f></m:oMath>' },
      images: {},
      stage: 'approval_draft',
      createdAt: '2026-10-18T00:00:00Z',
    })
    const documentXml = pkg.parts['word/document.xml']!
    expect(documentXml).not.toContain('</w:tbl></w:tc>')
    expect(documentXml).not.toContain('</w:tbl><w:tbl>')
    expect(() => assertWellFormed(pkg)).not.toThrow()
    expect(() => assertChildOrder(pkg)).not.toThrow()
    expect(() => assertNumberingIntegrity(pkg)).not.toThrow()
  })

  it('编号公式不因三列表格重复记账三次，且每条式中均向 pageFlow 记账', () => {
    const omml = '<m:oMathPara><m:oMath><m:r><m:t>x&lt;0</m:t></m:r></m:oMath></m:oMathPara>'
    const oneWhere: IRFormula = { ...FORMULA, whereList: [FORMULA.whereList[0]!] }
    const twoWhere: IRFormula = FORMULA
    const numberedCtx = createRenderContext(LABELS)
    numberedCtx.pageFlow.startSection()
    renderFormula(numberedCtx, { ...FORMULA, whereList: [] }, omml)

    const unnumberedCtx = createRenderContext(LABELS)
    unnumberedCtx.pageFlow.startSection()
    renderFormula(unnumberedCtx, { ...FORMULA, numbered: false, whereList: [] }, omml)
    expect(numberedCtx.pageFlow.availableMm).toBeCloseTo(unnumberedCtx.pageFlow.availableMm!, 6)

    const ctxOne = createRenderContext(LABELS)
    ctxOne.pageFlow.startSection()
    renderFormula(ctxOne, oneWhere, omml)

    const ctxTwo = createRenderContext(LABELS)
    ctxTwo.pageFlow.startSection()
    renderFormula(ctxTwo, twoWhere, omml)

    expect(ctxOne.pageFlow.availableMm!).toBeLessThan(numberedCtx.pageFlow.availableMm!)
    expect(ctxTwo.pageFlow.availableMm!).toBeLessThan(ctxOne.pageFlow.availableMm!)
  })
})
