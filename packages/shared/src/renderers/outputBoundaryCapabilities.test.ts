import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { IRDoc, IRInline, IRTermEntry } from '../ir/types'
import {
  CAPABILITIES,
  getOutputSupportProblems,
  type FormatCapabilities,
  type OutputBoundaryFormat,
} from './outputBoundary'

const base = (): IRDoc => ({
  schemaVersion: 1,
  meta: { standardType: 'gb' },
  front: { foreword: [], introduction: [] },
  body: [{
    kind: 'chapter',
    id: 'chapter',
    secType: 'scope',
    title: [{ text: '范围' }],
    children: [{ kind: 'paragraph', id: 'p1', content: [{ text: '正文' }] }],
  }],
  appendices: [],
  bibliography: [],
})

function setParagraph(doc: IRDoc, content: IRInline[]): IRDoc {
  const paragraph = doc.body[0]!.children[0]
  if (paragraph?.kind !== 'paragraph') throw new Error('test setup: paragraph missing')
  paragraph.content = content
  return doc
}

function termsDoc(entry: IRTermEntry): IRDoc {
  return {
    schemaVersion: 1,
    meta: { standardType: 'gb' },
    front: { foreword: [], introduction: [] },
    body: [{
      kind: 'chapter',
      id: 'chapter-terms',
      secType: 'terms',
      title: [{ text: '术语和定义' }],
      children: [entry],
    }],
    appendices: [],
    bibliography: [],
  }
}

describe('outputBoundary 按格式声明能力（R5）', () => {
  it('CAPABILITIES 完整声明全部格式的能力条目', () => {
    const table: Readonly<Record<OutputBoundaryFormat, FormatCapabilities>> = CAPABILITIES
    expect(Object.keys(table).sort()).toEqual(['DOCX', 'HTML', 'XML46687'])

    expect(table.DOCX.allowSimultaneousSubSup).toBe(false)
    expect(table.DOCX.termTailOrder).toEqual({
      mode: 'fixed',
      fallback: 'resolver',
      fixedOrderLabel: '定义→示例→注→来源',
    })
    expect(table.DOCX.tableColumnWidths).toBe('validate')
    expect(table.DOCX.inlineFootnoteAtomCheck).toBe(false)
    expect(table.DOCX.tableHeaderRowCount).toBe('explicit')
    expect(table.DOCX.inlineFormula).toBe('containers')
    expect([...table.DOCX.inlineFormulaAllowedMarks].sort()).toEqual(['bold', 'italic'])
    expect(table.DOCX.inlineFormulaRequiresLatex).toBe(true)
    expect([...table.DOCX.inlineImageSizes!].sort()).toEqual(['L', 'M', 'S'])
    expect([...table.DOCX.figureMeasureUnits!].sort()).toEqual(['cm', 'in', 'mm', 'pt', 'px'])
    expect(table.DOCX.crossRefRunProjectionCheck).toBe(true)
    expect(table.DOCX.footnoteResolverCheck).toBe(false)
    expect([...table.DOCX.cellTextAligns!].sort()).toEqual(['center', 'justify', 'left', 'right'])
    expect([...table.DOCX.cellVerticalAligns!].sort()).toEqual(['bottom', 'middle', 'top'])
    expect(table.DOCX.shapeRules).toEqual([])
    expect([...table.DOCX.plainKindShapes]).toEqual(['mark'])

    expect(table.HTML.allowSimultaneousSubSup).toBe(true)
    expect(table.HTML.termTailOrder).toEqual({
      mode: 'fixed',
      fallback: 'html',
      fixedOrderLabel: '定义→来源→注→示例',
    })
    expect(table.HTML.tableColumnWidths).toBe('validate')
    expect(table.HTML.inlineFootnoteAtomCheck).toBe(false)
    expect(table.HTML.tableHeaderRowCount).toBe('explicit')
    expect(table.HTML.inlineFormula).toBe('containers')
    expect([...table.HTML.inlineFormulaAllowedMarks].sort()).toEqual(['bold', 'italic'])
    expect(table.HTML.inlineFormulaRequiresLatex).toBe(true)
    expect([...table.HTML.inlineImageSizes!].sort()).toEqual(['L', 'M', 'S'])
    expect([...table.HTML.figureMeasureUnits!].sort()).toEqual(['cm', 'in', 'mm', 'pt', 'px'])
    expect(table.HTML.crossRefRunProjectionCheck).toBe(true)
    expect(table.HTML.footnoteResolverCheck).toBe(false)
    expect([...table.HTML.cellTextAligns!].sort()).toEqual(['center', 'justify', 'left', 'right'])
    expect([...table.HTML.cellVerticalAligns!].sort()).toEqual(['bottom', 'middle', 'top'])
    expect(table.HTML.shapeRules).toEqual([])
    expect([...table.HTML.plainKindShapes]).toEqual(['mark'])

    expect(table.XML46687.allowSimultaneousSubSup).toBe(true)
    expect(table.XML46687.termTailOrder).toEqual({
      mode: 'authored',
      fallback: 'resolver',
    })
    expect(table.XML46687.tableColumnWidths).toBe('passthrough')
    expect(table.XML46687.inlineFootnoteAtomCheck).toBe(true)
    expect(table.XML46687.tableHeaderRowCount).toBe('inferred')
    expect(table.XML46687.inlineFormula).toBe('anywhere')
    expect(table.XML46687.inlineFormulaAllowedMarks.size).toBe(0)
    expect(table.XML46687.inlineFormulaRequiresLatex).toBe(false)
    expect(table.XML46687.inlineImageSizes).toBeNull()
    expect(table.XML46687.figureMeasureUnits).toBeNull()
    expect(table.XML46687.crossRefRunProjectionCheck).toBe(false)
    expect(table.XML46687.footnoteResolverCheck).toBe(true)
    expect(table.XML46687.cellTextAligns).toBeNull()
    expect(table.XML46687.cellVerticalAligns).toBeNull()
    expect(table.XML46687.shapeRules.length).toBeGreaterThan(0)
    expect([...table.XML46687.plainKindShapes]).toEqual(
      expect.arrayContaining(['mark', 'identifierPart', 'termDescriptor']),
    )
  })

  it('outputBoundary.ts 不再包含任何 format === / format !== 分支', () => {
    const source = readFileSync(new URL('./outputBoundary.ts', import.meta.url), 'utf8')
    expect(/\bformat\s*[!=]==/.test(source)).toBe(false)
  })

  it('inlineFormulaAllowedMarks：DOCX/HTML 允许行内公式附带 bold/italic 但拒绝 underline，XML46687 全部拒绝', () => {
    for (const markType of ['bold', 'italic'] as const) {
      const doc = setParagraph(base(), [{ text: '', marks: [{ type: markType }], formula: { id: 'f1', latex: 'x' } }])
      expect(getOutputSupportProblems(doc, 'DOCX')).toEqual([])
      expect(getOutputSupportProblems(doc, 'HTML')).toEqual([])
      expect(getOutputSupportProblems(doc, 'XML46687').map(problem => problem.path)).toEqual([
        'doc.body[0].children[0].content[0].marks',
      ])
    }

    const underlined = setParagraph(base(), [{ text: '', marks: [{ type: 'underline' }], formula: { id: 'f2', latex: 'x' } }])
    for (const format of ['DOCX', 'HTML', 'XML46687'] as const) {
      expect(getOutputSupportProblems(underlined, format).map(problem => problem.path)).toEqual([
        'doc.body[0].children[0].content[0].marks',
      ])
    }
  })

  it('figureMeasureUnits：DOCX/HTML 校验图宽高单位与正数，XML46687 跳过此校验', () => {
    const invalidUnit = base()
    invalidUnit.body[0]!.children.push({
      kind: 'figure',
      id: 'fig-unit',
      caption: [],
      orientation: 'portrait',
      src: '',
      notes: [],
      imageWidth: { value: 10, unit: 'em' as never },
    })
    for (const format of ['DOCX', 'HTML'] as const) {
      expect(getOutputSupportProblems(invalidUnit, format).map(problem => problem.path)).toEqual([
        'doc.body[0].children[1].imageWidth',
      ])
    }
    expect(getOutputSupportProblems(invalidUnit, 'XML46687')).toEqual([])

    const nonPositive = base()
    nonPositive.body[0]!.children.push({
      kind: 'figure',
      id: 'fig-zero',
      caption: [],
      orientation: 'portrait',
      src: '',
      notes: [],
      imageWidth: { value: 0, unit: 'mm' },
    })
    for (const format of ['DOCX', 'HTML'] as const) {
      expect(getOutputSupportProblems(nonPositive, format).map(problem => problem.path)).toEqual([
        'doc.body[0].children[1].imageWidth',
      ])
    }
    expect(getOutputSupportProblems(nonPositive, 'XML46687')).toEqual([])
  })

  it('inlineImageSizes：DOCX/HTML 拒绝 S/M/L 之外的 size，XML46687 跳过枚举校验', () => {
    const doc = setParagraph(base(), [{ text: '', image: { src: 'a.png', size: 'XL' as never } }])
    for (const format of ['DOCX', 'HTML'] as const) {
      expect(getOutputSupportProblems(doc, format).map(problem => problem.path)).toEqual([
        'doc.body[0].children[0].content[0].image.size',
      ])
    }
    expect(getOutputSupportProblems(doc, 'XML46687')).toEqual([])
  })

  it('termTailOrder：按各格式固定次序或作者次序校验，错误提示包含各格式固定顺序文案', () => {
    const languageSets: NonNullable<IRTermEntry['languageSets']> = [{
      id: 'ls1',
      language: 'en',
      groups: [{ id: 'g1', terms: [{ id: 'v1', content: [{ text: 'term' }], descriptors: [] }] }],
    }]
    const makeEntry = (tailOrder: IRTermEntry['tailOrder']): IRTermEntry => ({
      kind: 'termEntry',
      id: 't1',
      term: [{ text: '术语' }],
      definition: [{ kind: 'paragraph', id: 't1-d', content: [{ text: '定义' }] }],
      source: [{ text: 'GB/T 1' }],
      notes: [],
      examples: [{ kind: 'example', id: 'ex1', content: [{ kind: 'paragraph', id: 'ex1-p', content: [{ text: '示例' }] }] }],
      languageSets,
      tailOrder,
    })

    const htmlOrderDoc = termsDoc(makeEntry([
      { kind: 'source', index: 0 },
      { kind: 'example', index: 0 },
      { kind: 'languageSet', index: 0 },
    ]))
    expect(getOutputSupportProblems(htmlOrderDoc, 'DOCX')).toContainEqual(expect.objectContaining({
      path: 'doc.body[0].children[0].tailOrder',
      message: expect.stringContaining('定义→示例→注→来源'),
    }))
    expect(getOutputSupportProblems(htmlOrderDoc, 'HTML').some(problem => problem.path === 'doc.body[0].children[0].tailOrder')).toBe(false)
    expect(getOutputSupportProblems(htmlOrderDoc, 'XML46687')).toEqual([])

    const docxOrderDoc = termsDoc(makeEntry([
      { kind: 'example', index: 0 },
      { kind: 'source', index: 0 },
      { kind: 'languageSet', index: 0 },
    ]))
    expect(getOutputSupportProblems(docxOrderDoc, 'HTML')).toContainEqual(expect.objectContaining({
      path: 'doc.body[0].children[0].tailOrder',
      message: expect.stringContaining('定义→来源→注→示例'),
    }))
    expect(getOutputSupportProblems(docxOrderDoc, 'DOCX').some(problem => problem.path === 'doc.body[0].children[0].tailOrder')).toBe(false)
    expect(getOutputSupportProblems(docxOrderDoc, 'XML46687')).toEqual([])
  })

  it('cellTextAligns / cellVerticalAligns：DOCX/HTML 仅放行合法对齐字段和取值，XML46687 保留自身边界规则', () => {
    const tableWithStyle = (style: Record<string, unknown>): IRDoc => {
      const doc = base()
      doc.body[0]!.children.push({
        kind: 'table', id: 'align-tbl', caption: [], orientation: 'portrait', headerRowCount: 0, notes: [],
        rows: [{
          id: 'r0',
          cells: [{ id: 'c0', colspan: 1, rowspan: 1, header: false, content: [{ kind: 'paragraph', id: 'c0.p0', content: [{ text: '文本' }] }], style: style as never }],
        }],
      })
      return doc
    }

    for (const textAlign of ['left', 'center', 'right', 'justify']) {
      for (const verticalAlign of ['top', 'middle', 'bottom']) {
        const valid = tableWithStyle({ textAlign, verticalAlign })
        expect(getOutputSupportProblems(valid, 'DOCX')).toEqual([])
        expect(getOutputSupportProblems(valid, 'HTML')).toEqual([])
        expect(getOutputSupportProblems(valid, 'XML46687')).toEqual([])
      }
    }

    for (const invalidTextAlign of ['char', 123]) {
      const doc = tableWithStyle({ textAlign: invalidTextAlign, verticalAlign: 'middle' })
      for (const format of ['DOCX', 'HTML'] as const) {
        expect(getOutputSupportProblems(doc, format).map(problem => problem.path)).toEqual([
          'doc.body[0].children[1].rows[0].cells[0].style.textAlign',
        ])
      }
      expect(getOutputSupportProblems(doc, 'XML46687')).toEqual([])
    }

    for (const invalidVerticalAlign of ['baseline', 'center', true]) {
      const doc = tableWithStyle({ textAlign: 'left', verticalAlign: invalidVerticalAlign })
      for (const format of ['DOCX', 'HTML'] as const) {
        expect(getOutputSupportProblems(doc, format).map(problem => problem.path)).toEqual([
          'doc.body[0].children[1].rows[0].cells[0].style.verticalAlign',
        ])
      }
      expect(getOutputSupportProblems(doc, 'XML46687')).toEqual([])
    }

    const withUnsupported = tableWithStyle({ textAlign: 'right', verticalAlign: 'top', backgroundColor: '#EFEFEF', borderTopStyle: 'dashed' })
    for (const format of ['DOCX', 'HTML'] as const) {
      expect(getOutputSupportProblems(withUnsupported, format).map(problem => problem.path)).toEqual([
        'doc.body[0].children[1].rows[0].cells[0].style.backgroundColor',
        'doc.body[0].children[1].rows[0].cells[0].style.borderTopStyle',
      ])
    }
    expect(getOutputSupportProblems(withUnsupported, 'XML46687')).toEqual([])
  })
})
