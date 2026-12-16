import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import * as shared from '../index'
import {
  UnsupportedOutputError,
  assertOutputSupported,
  getOutputSupportProblems,
  type OutputBoundaryFormat,
} from './outputBoundary'
import {
  XML46687_DECLARED_DIFFERENCES,
  describeBoundaryDifference,
  findDeclaredDifference,
  stripPathIndices,
  type Xml46687DeclaredDifference,
} from './xml46687Boundary'
import {
  describeDeclared, expectDeclarationCoverage, pathsOf,
} from './__tests__/xml46687BoundaryKit'
import type { IRDoc, IRInline, IRMark, IRParagraph } from '../ir/types'

/**
 * XML46687 输出边界（WP8.2 设计 §1.3.2～§1.3.4）。
 */

const base = (): IRDoc => ({
  schemaVersion: 1, meta: { standardType: 'gb' },
  front: { foreword: [], introduction: [] },
  body: [{ kind: 'chapter', id: 'chapter', secType: 'scope', title: [{ text: '范围' }], children: [{ kind: 'paragraph', id: 'p1', content: [{ text: '原正文' }] }] }],
  appendices: [], bibliography: [],
})

function setParagraph(doc: IRDoc, content: IRInline[]): IRDoc {
  const paragraph = doc.body[0]!.children[0]
  if (paragraph?.kind !== 'paragraph') throw new Error('test setup: paragraph missing')
  paragraph.content = content
  return doc
}

function pushChild(doc: IRDoc, child: unknown): IRDoc {
  doc.body[0]!.children.push(child as IRDoc['body'][number]['children'][number])
  return doc
}

/** 包含多种 WP6 扩展字段、元数据与行内数据的文档：各格式的问题集合互不相同。 */
function richDoc(): IRDoc {
  const doc = base() as IRDoc & Record<string, unknown>
  Object.assign(doc.meta, { applicant: '起草单位', proposer: '提出单位', technicalCommittee: '归口单位', legacyExtra: '未知元数据' })
  setParagraph(doc, [
    { text: '样式', style: { color: '#ff0000' } } as IRInline,
    { text: '上下标', marks: [{ type: 'sub' }, { type: 'sup' }] },
    { text: '文献', marks: [{ type: 'bibRef', targetId: 'chapter' }] },
    { text: '双引用', marks: [
      { type: 'crossRef', targetId: 'chapter', targetKind: 'chapter' },
      { type: 'crossRef', targetId: 'figure1', targetKind: 'figure' },
    ] },
    { text: '换行\n引用', marks: [{ type: 'crossRef', targetId: 'chapter', targetKind: 'chapter' }] },
  ])
  pushChild(doc, { kind: 'formula', id: 'formula1', latex: 'x', numbered: true, whereList: [], mathml: '<math xmlns="http://www.w3.org/1998/Math/MathML"><mi>x</mi></math>', sourceInlines: [{ text: 'y' }] })
  pushChild(doc, {
    kind: 'table', id: 'table1', caption: [], orientation: 'portrait', headerRowCount: 1, notes: [],
    rows: [{ id: 'row1', cells: [{ id: 'cell1', colspan: 1, rowspan: 1, header: false, columnWidths: [70], content: [] }] }],
  })
  pushChild(doc, { kind: 'figure', id: 'figure1', caption: [], orientation: 'portrait', src: '', notes: [], groups: [{ id: 'group1', descriptions: [], resourceRefs: [] }] })
  pushChild(doc, { kind: 'termEntry', id: 'term-plain', term: [{ text: '术语' }], definition: [], notes: [], examples: [], tailOrder: [{ kind: 'note', index: 0 }] })
  pushChild(doc, {
    kind: 'termEntry', id: 'term-lang', term: [{ text: '术语' }], definition: [], notes: [], examples: [],
    languageSets: [{ id: 'lang-fr', language: 'fr', groups: [{ id: 'tig-fr', terms: [{ id: 'variant-fr', content: [{ text: 'terme' }], descriptors: [] }] }] }],
    tailOrder: [{ kind: 'languageSet', index: 0 }],
  })
  doc.index = { id: 'index1', groups: [{ id: 'index-group1', entries: [{ id: 'entry1', term: [{ text: '正文' }], targets: ['p1'], seeAlso: [] }] }] }
  doc.unsupportedContent = [{ nodeId: 'p1', path: 'doc.body[0].children[0]', nodeType: 'oddNode', reason: '无法映射' }]
  return doc
}

// ---------------------------------------------------------------------------
// T2.4a 声明项的“安装器”：给 base() 加上恰好触发该声明项的最小内容
// ---------------------------------------------------------------------------

type Install = (doc: IRDoc) => void
const pushRun = (doc: IRDoc, text: string, ...marks: IRMark[]): void => {
  ;(doc.body[0]!.children[0] as IRParagraph).content.push({ text, marks })
}
const linkRun = (doc: IRDoc, extra: Record<string, unknown>): void => pushRun(doc, '链接', { type: 'externalLink', href: 'https://example.org/', ...extra } as IRMark)
const para = (id: string, text: string): IRParagraph => ({ kind: 'paragraph', id, content: [{ text }] })

const installSharedFootnote = (doc: IRDoc) => {
  const content = (doc.body[0]!.children[0] as IRParagraph).content
  if (content.some(run => run.footnoteDefinition?.id === 'shared-fn')) return
  content.push({text:'',footnoteRef:{targetId:'shared-fn',refText:'1)'}},{text:'',footnoteDefinition:{id:'shared-fn',content:[{text:'脚注'}]}})
}

const INSTALLERS: Record<string, Install> = {
  'field:footnoteRef': installSharedFootnote,
  'field:footnoteDefinition': installSharedFootnote,
  'field:titleParts': doc => { doc.meta.titleParts = [{ id: 'tp1', lang: 'zh', role: 'full', content: [{ text: '题名' }] }] },
  'field:identifiers': doc => {
    doc.meta.identifiers = [{ id: 'ident1', scheme: 'dated', value: 'GB/T 1—2026', parts: [{ id: 'identp1', kind: 'doc-type', position: 1, content: [{ text: 'GB/T' }] }] }]
  },
  'field:languages': doc => { doc.meta.languages = [{ id: 'lang1', tag: 'zh', usage: 'primary' }] },
  'field:publishers': doc => { doc.meta.publishers = [{ id: 'pub1', name: [{ text: '机构' }], role: 'lead', identifier: 'SAC' }] },
  'field:copyrights': doc => { doc.meta.copyrights = [{ id: 'cp1', statement: [{ text: '版权专有' }], year: '2026', holder: [{ text: '单位' }] }] },
  'field:replacedStandards': doc => { doc.meta.replacedStandards = [{ id: 'rs1', reference: 'GB/T 2—2020', relation: 'replaces' }] },
  'field:adoptions': doc => { doc.meta.adoptions = [{ id: 'ad1', reference: 'ISO 1', degree: 'IDT', language: 'en' }] },
  'field:proposer': doc => { doc.meta.proposer = '提出单位' },
  'field:technicalCommittee': doc => { doc.meta.technicalCommittee = '归口单位' },
  'field:introductionClauses': doc => {
    doc.front.introductionClauses = [{ kind: 'clause', id: 'ic1', level: 1, titled: true, title: [{ text: '背景' }], children: [para('ic1-p', '引言条')] }]
  },
  'kind:warning': doc => { pushChild(doc, { kind: 'warning', id: 'w1', content: [para('w1-p', '警告')] }) },
  'kind:quote': doc => { pushChild(doc, { kind: 'quote', id: 'q1', content: [para('q1-p', '摘录')] }) },
  'kind:code': doc => { pushChild(doc, { kind: 'code', id: 'c1', language: 'ts', text: 'a < b' }) },
  'field:listType': doc => {
    pushChild(doc, { kind: 'list', id: 'roman-list', listType: 'roman', items: [{ id: 'roman-item', content: [para('roman-item.p0', '项')] }] })
  },
  // issue #70：继续前一列项编号（先放一个同类型列表作接续目标，避免 orphan 警告）
  'field:continueNumbering': doc => {
    pushChild(doc, { kind: 'list', id: 'cont-a', listType: 'alpha', items: [{ id: 'cont-a1', content: [para('cont-a1.p0', '甲')] }] })
    pushChild(doc, { kind: 'list', id: 'cont-b', listType: 'alpha', continueNumbering: true, items: [{ id: 'cont-b1', content: [para('cont-b1.p0', '乙')] }] })
  },
  'markType:strike': doc => pushRun(doc, '删', { type: 'strike' }),
  'markType:code': doc => pushRun(doc, 'x', { type: 'code' }),
  'markType:variable': doc => pushRun(doc, 'x', { type: 'variable' }),
  'markType:externalLink': doc => linkRun(doc, {}),
  'markType:bibRef': doc => {
    doc.bibliography = [{ kind: 'bibEntry', id: 'bib1', content: [{ text: '文献一' }] }]
    pushRun(doc, '[1]', { type: 'bibRef', targetId: 'bib1' })
  },
  'markType:termRef': doc => {
    doc.body.push({ kind: 'chapter', id: 'chapter-terms', secType: 'terms', title: [{ text: '术语' }], children: [
      { kind: 'termEntry', id: 'term1', term: [{ text: '术语一' }], definition: [para('term1-def', '定义')], notes: [], examples: [] },
    ] })
    pushRun(doc, '术语一', { type: 'termRef', targetId: 'term1' })
  },
  'markType:stdRef': doc => pushRun(doc, 'GB/T 1', { type: 'stdRef' }),
  'markType:mixedCitation': doc => pushRun(doc, '原有格式', { type: 'mixedCitation' }),
  'field:href': doc => linkRun(doc, {}),
  'field:title': doc => linkRun(doc, { title: '提示' }),
  'field:target': doc => linkRun(doc, { target: '_blank' }),
  'field:rel': doc => linkRun(doc, { rel: 'noopener' }),
  'field:kind': doc => pushRun(doc, 'x', { type: 'variable', kind: 'quantity' }),
  'field:name': doc => pushRun(doc, 'x', { type: 'variable', name: 'x' }),
  'field:formula': doc => { (doc.body[0]!.children[0] as IRParagraph).content.push({ text: '', formula: { id: 'inline-f1', latex: 'x^2' } }) },
}

const keyOfEntry = (entry: Xml46687DeclaredDifference): string => `${entry.kind}:${entry.name}`
const OWN = XML46687_DECLARED_DIFFERENCES.filter(entry => entry.task === 'T2.4a')

/** 含全部 T2.4a 放行项的文档。 */
function releasedDoc(): IRDoc {
  const doc = base()
  for (const entry of OWN) INSTALLERS[keyOfEntry(entry)]!(doc)
  return doc
}

function installedDoc(entry: Xml46687DeclaredDifference): IRDoc {
  const doc = base()
  INSTALLERS[keyOfEntry(entry)]!(doc)
  return doc
}

/** 差异对照函数的测试文档：段落里依次有删除线、带 kind 的变量，块里有警告。 */
function releasedDocForHelpers(): IRDoc {
  const doc = base()
  INSTALLERS['markType:strike']!(doc)
  INSTALLERS['field:kind']!(doc)
  INSTALLERS['kind:warning']!(doc)
  return doc
}

describe('[M-4.3.2-30] XML46687_DECLARED_DIFFERENCES：导出自 shared，登记完整', () => {
  it('从 @ses/shared 的包入口可取到，且与边界模块是同一份常量', () => {
    expect(shared.XML46687_DECLARED_DIFFERENCES).toBe(XML46687_DECLARED_DIFFERENCES)
    expect(typeof shared.findDeclaredDifference).toBe('function')
  })

  it('每一项都有种类、名称、矩阵行、任务、原因；任务只能是 T2.4a/T2.4b/T2.4c；同一（种类，名称，后缀）不重复', () => {
    const seen = new Set<string>()
    for (const entry of XML46687_DECLARED_DIFFERENCES) {
      expect(['field', 'kind', 'markType']).toContain(entry.kind)
      expect(entry.name).not.toBe('')
      expect(entry.pathSuffix).not.toBe('')
      expect(entry.matrixIds.length, describeDeclared(entry)).toBeGreaterThan(0)
      expect(['T2.4a', 'T2.4b', 'T2.4c']).toContain(entry.task)
      expect(entry.reason).not.toBe('')
      const key = `${entry.kind}|${entry.name}|${entry.pathSuffix}`
      expect(seen.has(key), `重复的声明项 ${key}`).toBe(false)
      seen.add(key)
    }
  })

  it('声明项引用的矩阵行都存在于 docs/wp8.1 的矩阵（防笔误）', () => {
    const ids = new Set<string>()
    for (const file of ['matrix-S.json', 'matrix-T.json']) {
      const rows = JSON.parse(readFileSync(new URL(`../../../../docs/wp8.1/${file}`, import.meta.url), 'utf8')) as Array<{ id: string }>
      for (const row of rows) ids.add(row.id)
    }
    for (const entry of XML46687_DECLARED_DIFFERENCES) {
      for (const id of entry.matrixIds) expect(ids.has(id), `${describeDeclared(entry)} 引用了不存在的矩阵行 ${id}`).toBe(true)
    }
  })

  it('本文件为每个 T2.4a 声明项准备了安装器，也没有多余的安装器', () => {
    expect(OWN.length).toBeGreaterThan(0)
    expect(OWN.map(keyOfEntry).sort()).toEqual(Object.keys(INSTALLERS).sort())
  })
})

describe('XML46687 输出边界：声明项覆盖', () => {
  it('富文档覆盖提出单位、归口单位，边界检查不修改输入', () => {
    const doc = richDoc()
    const before = JSON.stringify(doc)
    expect(getOutputSupportProblems(doc, 'XML46687').length).toBeGreaterThan(0)
    const triggered = expectDeclarationCoverage(doc, [])
    // 既有富文档里至少触发了提出单位、归口单位这两项
    expect([...triggered].map(entry => entry.name)).toEqual(expect.arrayContaining(['proposer', 'technicalCommittee']))
    expect(JSON.stringify(doc)).toBe(before)
  })

  it('T2.4a 放行项的富文档：全部 T2.4a 声明项都被触发，XML46687 一条都不阻断', () => {
    const doc = releasedDoc()
    const triggered = expectDeclarationCoverage(doc, OWN)
    expect([...triggered].filter(entry => entry.task === 'T2.4a')).toHaveLength(OWN.length)
    expect(getOutputSupportProblems(doc, 'XML46687')).toEqual([])
  })

  it.each(OWN.map(entry => [describeDeclared(entry), entry] as const))('逐项正例 [%s]：最小文档里 XML46687 放行', (_title, entry) => {
    const doc = installedDoc(entry)
    const paired = ['footnoteRef','footnoteDefinition'].includes(entry.name) ? OWN.filter(x => ['footnoteRef','footnoteDefinition'].includes(x.name)) : [entry]
    expectDeclarationCoverage(doc, paired)
    expect(getOutputSupportProblems(doc, 'XML46687')).toEqual([])
  })

  it('声明集合能区分 proposer 与未登记路径', () => {
    const doc = installedDoc(OWN.find(entry => entry.name === 'proposer')!)
    const path = 'doc.meta.proposer'
    expect(findDeclaredDifference(doc, path)?.name).toBe('proposer')
    // 对照：没有声明项能覆盖一个“假想的”路径
    expect(findDeclaredDifference(doc, 'doc.meta.notDeclared')).toBeUndefined()
  })
})

describe('差异对照函数（describeBoundaryDifference / findDeclaredDifference / stripPathIndices）', () => {
  const doc = releasedDocForHelpers()

  it('stripPathIndices 去掉全部 [n] 下标', () => {
    expect(stripPathIndices('doc.body[0].children[12].content[3].marks[1].type')).toBe('doc.body.children.content.marks.type')
    expect(stripPathIndices('doc.meta.proposer')).toBe('doc.meta.proposer')
  })

  it('以 .kind 结尾且父对象不是 mark → 块 kind；以 marks[n].type 结尾 → mark 类型；mark 的 kind 字段仍是字段；其余按字段名', () => {
    const blocks = doc.body[0]!.children
    const warningIndex = blocks.findIndex(block => block.kind === 'warning')
    expect(describeBoundaryDifference(doc, `doc.body[0].children[${warningIndex}].kind`)).toEqual({ kind: 'kind', name: 'warning' })
    const runs = (blocks[0] as IRParagraph).content
    const strikeIndex = runs.findIndex(entry => entry.marks?.some(mark => mark.type === 'strike'))
    expect(describeBoundaryDifference(doc, `doc.body[0].children[0].content[${strikeIndex}].marks[0].type`)).toEqual({ kind: 'markType', name: 'strike' })
    const variableIndex = runs.findIndex(entry => entry.marks?.some(mark => mark.type === 'variable' && 'kind' in mark))
    expect(describeBoundaryDifference(doc, `doc.body[0].children[0].content[${variableIndex}].marks[0].kind`)).toEqual({ kind: 'field', name: 'kind' })
    expect(describeBoundaryDifference(doc, 'doc.meta.proposer')).toEqual({ kind: 'field', name: 'proposer' })
  })

  it('路径解析不到时按字段名处理，不抛错；没有声明项覆盖时 findDeclaredDifference 返回 undefined', () => {
    expect(describeBoundaryDifference(doc, 'resolver.problems[dangling-typed-ref]')).toEqual({ kind: 'field', name: 'problems[dangling-typed-ref]' })
    expect(describeBoundaryDifference(doc, 'doc.nowhere[3].kind')).toEqual({ kind: 'field', name: 'kind' })
    expect(findDeclaredDifference(doc, 'resolver.problems[dangling-typed-ref]')).toBeUndefined()
  })
})

describe('XML46687 输出边界：阻断路径和格式专属检查', () => {
  it('富文档确实覆盖了各类阻断，永久阻断项在 XML46687 下仍精确报出', () => {
    const found = pathsOf(getOutputSupportProblems(richDoc(), 'XML46687'))
    for (const expected of [
      'doc.meta.legacyExtra',
      'doc.body[0].children[0].content[0].style',
      'doc.body[0].children[1].sourceInlines',
      'doc.body[0].children[2].headerRowCount',
      'doc.body[0].children[3].groups',
      'doc.body[0].children[4].tailOrder',
      'doc.body[0].children[0]',
      'resolver.problems[dangling-typed-ref]',
    ]) expect(found, expected).toContain(expected)
    // 已放行的项不再出现
    expect(found).not.toContain('doc.meta.proposer')
    expect(found).not.toContain('doc.meta.technicalCommittee')
    expect(found).not.toContain('doc.body[0].children[0].content[2].marks[0].type')
  })

  it('消息中使用的是调用时传入的格式名', () => {
    const problems = getOutputSupportProblems(richDoc(), 'XML46687')
    expect(problems.some(problem => problem.message.includes('XML46687'))).toBe(true)
  })

  it('仅属于 DOCX 的检查（上下标并存）与仅属于 HTML/DOCX 的检查（多 crossRef、crossRef 换行）不对 XML46687 生效', () => {
    const found = paths(getOutputSupportProblems(richDoc(), 'XML46687'))
    expect(found).not.toContain('doc.body[0].children[0].content[1].marks[1]')
    expect(found).not.toContain('doc.body[0].children[0].content[3].marks[1]')
    expect(found).not.toContain('doc.body[0].children[0].content[4].text')
    // 对照：这些检查在 HTML/DOCX 中确实存在，证明富文档触发了它们
    expect(paths(getOutputSupportProblems(richDoc(), 'DOCX'))).toContain('doc.body[0].children[0].content[1].marks[1]')
    expect(paths(getOutputSupportProblems(richDoc(), 'HTML'))).toContain('doc.body[0].children[0].content[3].marks[1]')
    expect(paths(getOutputSupportProblems(richDoc(), 'HTML'))).toContain('doc.body[0].children[0].content[4].text')
  })

  it('打印元数据 proposer/technicalCommittee：HTML/DOCX 放行；XML46687 自 T2.4a-1 起放行（已声明）；applicant 各格式一致', () => {
    for (const field of ['proposer', 'technicalCommittee'] as const) {
      const doc = base()
      doc.meta[field] = '单位'
      expect(getOutputSupportProblems(doc, 'HTML')).toEqual([])
      expect(getOutputSupportProblems(doc, 'DOCX')).toEqual([])
      expect(getOutputSupportProblems(doc, 'XML46687')).toEqual([])
      expect(findDeclaredDifference(doc, `doc.meta.${field}`)).toMatchObject({ kind: 'field', name: field })
      doc.meta[field] = ''
      expect(getOutputSupportProblems(doc, 'XML46687')).toEqual([])
    }
    const doc = base()
    doc.meta.applicant = '起草单位'
    expect(getOutputSupportProblems(doc, 'XML46687')).toEqual([])
  })

  it('单元格列宽在 DOCX 和 XML46687 放行', () => {
    const doc = pushChild(base(), {
      kind: 'table', id: 'width-table', caption: [], orientation: 'portrait', headerRowCount: 0, notes: [],
      rows: [{ id: 'r', cells: [{ id: 'c', colspan: 1, rowspan: 1, header: false, columnWidths: [70], content: [] }] }],
    })
    expect(getOutputSupportProblems(doc, 'DOCX')).toEqual([])
    expect(getOutputSupportProblems(doc, 'XML46687')).toEqual([])
  })

  it('headerRowCount 仅在与旧表头推断一致时放行，一致时无问题', () => {
    const mismatch = pushChild(base(), {
      kind: 'table', id: 'mixed', caption: [], orientation: 'portrait', headerRowCount: 1, notes: [],
      rows: [{ id: 'row', cells: [{ id: 'cell', colspan: 1, rowspan: 1, header: false, content: [] }] }],
    })
    expect(paths(getOutputSupportProblems(mismatch, 'XML46687'))).toEqual(['doc.body[0].children[1].headerRowCount'])
    expect(getOutputSupportProblems(mismatch, 'HTML')).toEqual([])
    const consistent = pushChild(base(), {
      kind: 'table', id: 'consistent', caption: [], orientation: 'portrait', headerRowCount: 1, notes: [],
      rows: [{ id: 'row', cells: [{ id: 'cell', colspan: 1, rowspan: 1, header: true, content: [] }] }],
    })
    expect(getOutputSupportProblems(consistent, 'XML46687')).toEqual([])
  })

  it('干净文档、类型错误的引用、合法的类型化引用：分别校验', () => {
    const clean = base()
    const typedMismatch = setParagraph(base(), [{ text: '图引用', marks: [{ type: 'crossRef', targetId: 'chapter', targetKind: 'figure' }] }])
    const typedOk = setParagraph(base(), [{ text: '章引用', marks: [{ type: 'crossRef', targetId: 'chapter', targetKind: 'chapter' }] }])
    expect(getOutputSupportProblems(clean, 'XML46687')).toEqual([])
    expect(getOutputSupportProblems(typedOk, 'XML46687')).toEqual([])
    expect(paths(getOutputSupportProblems(typedMismatch, 'XML46687'))).toEqual(['resolver.problems[dangling-typed-ref]'])
  })

  it('assertOutputSupported(XML46687)：有问题时抛 UnsupportedOutputError 且 problems 与检查结果相同，无问题时通过', () => {
    const doc = richDoc()
    let caught: unknown
    try { assertOutputSupported(doc, 'XML46687') } catch (error) { caught = error }
    expect(caught).toBeInstanceOf(UnsupportedOutputError)
    expect((caught as UnsupportedOutputError).problems).toEqual(getOutputSupportProblems(doc, 'XML46687'))
    expect(() => assertOutputSupported(base(), 'XML46687')).not.toThrow()
    expect(() => assertOutputSupported(releasedDoc(), 'XML46687')).not.toThrow()
  })

  it('罗马列项（roman-lower，[M-5.7-04]）：XML46687 放行并登记为已声明差异', () => {
    const minimal = pushChild(base(), {
      kind: 'list', id: 'only-roman', listType: 'roman',
      items: [{ id: 'only-roman-i', content: [{ kind: 'paragraph', id: 'only-roman-i.p0', content: [{ text: '项' }] }] }],
    })
    expect(getOutputSupportProblems(minimal, 'XML46687')).toEqual([])
    expect(getOutputSupportProblems(minimal, 'HTML')).toEqual([])
    expect(getOutputSupportProblems(minimal, 'DOCX')).toEqual([])
    expect(() => assertOutputSupported(minimal, 'XML46687')).not.toThrow()
    expect(findDeclaredDifference(minimal, 'doc.body[0].children[1].listType')).toMatchObject({ kind: 'field', name: 'listType' })
  })

  it('OutputBoundaryFormat 三个取值均可传入', () => {
    const formats: OutputBoundaryFormat[] = ['DOCX', 'HTML', 'XML46687']
    for (const format of formats) expect(getOutputSupportProblems(base(), format)).toEqual([])
  })
})

/** 仍阻断清单：永久阻断（丢弃会改变内容含义，或有用户已定决议），XML46687 精确报出路径。 */
const XML46687_STILL_BLOCKED: ReadonlyArray<{ name: string; build: () => IRDoc; paths: string[] }> = [
  {
    name: '行内样式（颜色、字号……）：D-S-06，5.1 只允许七种格式',
    build: () => setParagraph(base(), [{ text: '红字', style: { color: '#ff0000' } } as IRInline]),
    paths: ['doc.body[0].children[0].content[0].style'],
  },
  {
    name: 'figure.groups：多资源/分图本阶段不做（D-T-11、D-M-12）',
    build: () => pushChild(base(), { kind: 'figure', id: 'fig-groups', caption: [], orientation: 'portrait', src: '', notes: [], groups: [{ id: 'g1', descriptions: [], resourceRefs: [] }] }),
    paths: ['doc.body[0].children[1].groups'],
  },
  {
    name: 'termEntry.nestedEntries：D-T-09 不拍平',
    build: () => pushChild(base(), {
      kind: 'termEntry', id: 'term-nested', term: [{ text: '术语' }], definition: [], notes: [], examples: [],
      nestedEntries: [{ kind: 'termEntry', id: 'term-child', term: [{ text: '子术语' }], definition: [], notes: [], examples: [] }],
    }),
    paths: ['doc.body[0].children[1].nestedEntries'],
  },
  {
    name: 'pmToIr 的 unsupportedContent：无法表达的内容不得静默丢弃',
    build: () => { const doc = base(); doc.unsupportedContent = [{ nodeId: 'p1', path: 'doc.body[0].children[0]', nodeType: 'oddNode', reason: '无法映射' }]; return doc },
    paths: ['doc.body[0].children[0]'],
  },
  {
    name: '元数据里的未知字段',
    build: () => { const doc = base(); Object.assign(doc.meta, { legacyExtra: '未知元数据' }); return doc },
    paths: ['doc.meta.legacyExtra'],
  },
  {
    name: '带 marks 的行内公式：公式 run 不得同时带 marks',
    build: () => setParagraph(base(), [{ text: '', marks: [{ type: 'bold' }], formula: { id: 'f-marked', latex: 'x' } }]),
    paths: ['doc.body[0].children[0].content[0].marks'],
  },
  {
    name: '行内样式即使与已放行的 mark 同在一个 run 上',
    build: () => setParagraph(base(), [{ text: '粗红', marks: [{ type: 'strike' }], style: { color: '#f00' } } as IRInline]),
    paths: ['doc.body[0].children[0].content[0].style'],
  },
]

describe('XML46687 输出边界：仍阻断清单', () => {
  it.each(XML46687_STILL_BLOCKED.map(entry => [entry.name, entry] as const))('%s', (_title, entry) => {
    const doc = entry.build()
    const problems = getOutputSupportProblems(doc, 'XML46687')
    expect(paths(problems)).toEqual(entry.paths)
    for (const problem of problems) expect(problem.code).toBe('unsupported-output')
  })
})

describe('XML46687 输出边界：两处实现陷阱的回归', () => {
  it('[M-5.5-02] mark 对象的 kind 字段是数据，不是节点 kind：带 kind/name 的 variable mark 在 XML46687 下零问题', () => {
    const doc = setParagraph(base(), [{ text: 'x', marks: [{ type: 'variable', kind: 'quantity', name: 'x' }] }])
    expect(getOutputSupportProblems(doc, 'XML46687')).toEqual([])
    expect(paths(getOutputSupportProblems(doc, 'HTML'))).toContain('doc.body[0].children[0].content[0].marks[0].type')
  })

  it('[M-5.5-02] 被误读为节点 kind 的症状：mark 的 kind 取值恰好是块 kind（如 paragraph）也不改变结论', () => {
    const doc = setParagraph(base(), [{ text: 'x', marks: [{ type: 'variable', kind: 'paragraph' }] }])
    expect(getOutputSupportProblems(doc, 'XML46687')).toEqual([])
  })

  it('[M-7.1-04] 行内公式不再被 XML46687 提前拦截；HTML/DOCX 的容器限制不变', () => {
    const inParagraph = setParagraph(base(), [{ text: '', formula: { id: 'inline-f', latex: 'x^2' } }])
    expect(getOutputSupportProblems(inParagraph, 'XML46687')).toEqual([])
    expect(getOutputSupportProblems(inParagraph, 'HTML')).toEqual([])
    // 标题里的行内公式：HTML/DOCX 仍拒绝；XML46687 边界放行（纯文本型容器由渲染器报 formula-in-text-only，标题是 inline 容器本就可写）
    const inTitle = base()
    inTitle.body[0]!.title = [{ text: '', formula: { id: 'title-f', latex: 'x' } }]
    expect(getOutputSupportProblems(inTitle, 'HTML').some(problem => problem.message.includes('行内公式'))).toBe(true)
    expect(getOutputSupportProblems(inTitle, 'XML46687')).toEqual([])
  })

  it('[M-7.1-05] 行内公式在 XML46687 下不要求 latex（MathML 可用与否由渲染器核对）；同一 run 上的 marks/footnote 仍阻断', () => {
    const noLatex = setParagraph(base(), [{ text: '', formula: { id: 'inline-f' } }])
    expect(getOutputSupportProblems(noLatex, 'XML46687')).toEqual([])
    expect(getOutputSupportProblems(noLatex, 'HTML').some(problem => problem.path.endsWith('.formula.latex'))).toBe(true)
    const withFootnote = setParagraph(base(), [{ text: '', formula: { id: 'inline-f', latex: 'x' }, footnote: { id: 'fn1', content: [{ text: '注' }] } }])
    expect(paths(getOutputSupportProblems(withFootnote, 'XML46687'))).toEqual(['doc.body[0].children[0].content[0].footnote'])
  })
})

describe('DOCX/HTML/XML46687 格式差异', () => {
  it('富文档在三种格式下的阻断路径保持各自的格式差异', () => {
    const docx = paths(getOutputSupportProblems(richDoc(), 'DOCX'))
    const html = paths(getOutputSupportProblems(richDoc(), 'HTML'))
    const xml = paths(getOutputSupportProblems(richDoc(), 'XML46687'))
    expect(docx).not.toContain('doc.meta.proposer')
    expect(html).not.toContain('doc.meta.technicalCommittee')
    expect(xml).not.toContain('doc.meta.proposer')
    // 列宽由 DOCX 和 HTML 承认；headerRowCount 仅 XML 额外检查
    expect(docx).not.toContain('doc.body[0].children[2].rows[0].cells[0].columnWidths')
    expect(html).not.toContain('doc.body[0].children[2].rows[0].cells[0].columnWidths')
    expect(xml).not.toContain('doc.body[0].children[2].rows[0].cells[0].columnWidths')
    expect(docx).not.toContain('doc.body[0].children[2].headerRowCount')
    expect(html).not.toContain('doc.body[0].children[2].headerRowCount')
    expect(xml).toContain('doc.body[0].children[2].headerRowCount')
  })
})

function paths(problems: ReturnType<typeof getOutputSupportProblems>): string[] {
  return pathsOf(problems)
}
