// @vitest-environment happy-dom
import { getSchema } from '@tiptap/core'
import { describe, expect, it } from 'vitest'
import { createEditorExtensions } from '../extensions/editorExtensions'
import { createWp6Fixture } from '../extensions/__fixtures__/wp6'
import { createWp8mG3Fixture, figure, legendItem } from '../extensions/__fixtures__/wp8m-g3'
import { diffDocuments, docToText } from './docDiff'

const schema = getSchema(createEditorExtensions())

describe('版本对比文本', () => {
  it.each([
    ['完整文档', createWp6Fixture],
    ['图例与行内图', createWp8mG3Fixture],
  ] as const)('%s', (_, fixture) => {
    const doc = schema.nodeFromJSON(fixture())
    doc.check()
    expect(docToText(doc.toJSON())).toMatchSnapshot()
  })

  it('单段修改的行号与统计', () => {
    const build = (text: string) => schema.nodeFromJSON({
      type: 'doc',
      content: [{ type: 'chapter', content: [
        { type: 'chapterTitle', content: [{ type: 'text', text: '范围' }] },
        { type: 'stdParagraph', content: [{ type: 'text', text }] },
      ] }],
    }).toJSON()
    expect(diffDocuments(build('原文'), build('修订'))).toMatchSnapshot()
  })
})

it('根级正文独立成行，插入章节之间时保留位置', () => {
  const paragraph = { type: 'paragraph', content: [{ type: 'text', text: '模板正文' }] }
  const chapter = (text: string) => ({
    type: 'chapter', content: [{ type: 'chapterTitle', content: [{ type: 'text', text }] }],
  })
  expect(docToText(checkedDoc(paragraph))).toBe('模板正文')
  const before = checkedDoc(chapter('甲'), chapter('乙'))
  const after = checkedDoc(chapter('甲'), paragraph, chapter('乙'))
  expect(diffDocuments(before, after).lines).toContainEqual({ type: 'added', text: '模板正文', newLineNo: 3 })
  expect(diffDocuments(after, before).lines).toContainEqual({ type: 'removed', text: '模板正文', oldLineNo: 3 })
})

function checkedDoc(...content: unknown[]) {
  const doc = schema.nodeFromJSON({ type: 'doc', content })
  doc.check()
  return doc.toJSON()
}

const leaf = (type: string, text: string) => ({ type, content: [{ type: 'text', text }] })
const list = (text: string, type = 'bulletList') => ({
  type, content: [{ type: 'listItem', content: [leaf('paragraph', text)] }],
})

it('根级列表项修改进入版本对比', () => {
  const before = checkedDoc(list('before'))
  const after = checkedDoc(list('after'))
  expect(docToText(before)).toBe('• before')
  expect(diffDocuments(before, after).stats).toEqual({ removed: 1, added: 1, unchanged: 0 })
})

const grid = (text: string) => ({
  type: 'table', content: [{ type: 'tableRow', content: [
    { type: 'tableCell', content: [leaf('paragraph', text)] },
  ] }],
})

it.each([
  ['普通表格', grid],
  ['标准表格', (text: string) => ({ type: 'stdTable', content: [leaf('tableCaption', '表题'), grid(text)] })],
  ['条', (text: string) => ({ type: 'clause', content: [leaf('clauseTitle', text)] })],
  ['术语', (text: string) => ({ type: 'termDef', content: [leaf('termName', '名称'), leaf('termDefinition', text)] })],
  ['字段组', (text: string) => ({ type: 'whereItem', content: [leaf('whereTerm', 'X'), leaf('whereDefinition', text)] })],
  ['图片替代文字', (text: string) => ({ type: 'image', attrs: { src: '/image', alt: text } })],
] as const)('根级%s的改动只出现一次', (_, make) => {
  const before = checkedDoc(make('修改前'))
  const after = checkedDoc(make('修改后'))
  expect(docToText(before).match(/修改前/g)).toHaveLength(1)
  expect(docToText(after).match(/修改后/g)).toHaveLength(1)
  expect(diffDocuments(before, after).stats).toMatchObject({ removed: 1, added: 1 })
})

it('根级块保留源顺序，缺少 ID 时也不会改变正文的编号和列表样式', () => {
  const standard = { type: 'stdList', attrs: { listType: 'alpha' }, content: [leaf('stdListItem', '标准项')] }
  const doc = checkedDoc(
    list('开头'),
    { type: 'chapter', content: [leaf('chapterTitle', '甲'), standard] },
    { type: 'foreword', content: [leaf('paragraph', '说明')] },
    { ...list('中间', 'orderedList'), attrs: { start: 3 } },
    standard,
    { type: 'chapter', content: [leaf('chapterTitle', '乙')] },
    leaf('note', '结尾'),
  )
  expect(docToText(doc).split('\n')).toEqual([
    '• 开头', '1 甲', '  a） 标准项', '', '[前言]', '  说明', '',
    '3. 中间', 'a） 标准项', '2 乙', '', '注：结尾',
  ])
})

it('重复前言之间的列表仍在两个容器之间', () => {
  const foreword = (text: string) => ({ type: 'foreword', content: [leaf('paragraph', text)] })
  const doc = checkedDoc(foreword('前一段'), list('中间项'), foreword('后一段'))
  expect(docToText(doc)).toBe('[前言]\n  前一段\n\n• 中间项\n[前言]\n  后一段\n')
})

it.each([
  ['chapter', [leaf('chapterTitle', '章')]],
  ['clause', [leaf('clauseTitle', '条')]],
  ['foreword', []],
  ['warning', []],
  ['quoteBlock', []],
  ['introduction', []],
  ['appendix', [leaf('appendixLabel', '资料性'), leaf('appendixTitle', '附录')]],
] as const)('%s 内的普通表格保留位置和单元格修改', (type, titles) => {
  const build = (text: string) => checkedDoc({
    type, content: [...titles, leaf('paragraph', '前文'), grid(text), leaf('paragraph', '后文')],
  })
  const before = build('修改前')
  expect(docToText(before)).toMatch(/前文\s+\[表\]\s+\| 修改前 \|\s+后文/)
  expect(diffDocuments(before, build('修改后')).stats).toMatchObject({ removed: 1, added: 1 })
})

it('引言中条和段落换位可见，条编号保持不变', () => {
  const clause = { type: 'clause', content: [leaf('clauseTitle', '标题')] }
  const paragraph = leaf('paragraph', '段落')
  const before = checkedDoc({ type: 'introduction', content: [clause, paragraph] })
  const after = checkedDoc({ type: 'introduction', content: [paragraph, clause] })
  expect(docToText(before)).toBe('[引言]\n  0.1 标题\n  段落\n')
  expect(docToText(after)).toBe('[引言]\n  段落\n  0.1 标题\n')
  expect(diffDocuments(before, after).stats).toMatchObject({ removed: 1, added: 1 })
})

it.each(['listItem', 'tableCell', 'tableHeader'])('%s 内嵌表的修改只出现一次', type => {
  const build = (text: string) => {
    const item = { type, content: [leaf('paragraph', '内容'), grid(text)] }
    return checkedDoc(type === 'listItem'
      ? { type: 'bulletList', content: [item] }
      : { type: 'table', content: [{ type: 'tableRow', content: [item] }] })
  }
  const before = build('修改前')
  expect(docToText(before).match(/修改前/g)).toHaveLength(1)
  expect(diffDocuments(before, build('修改后')).stats).toMatchObject({ removed: 1, added: 1 })
})

it('术语尾部保留交错的注、段落、示例和来源', () => {
  const note = leaf('note', '说明')
  const paragraph = leaf('stdParagraph', '补充')
  const term = (...tail: unknown[]) => checkedDoc({
    type: 'termDef', content: [
      leaf('termName', '术语'), leaf('termDefinition', '定义'), ...tail,
      leaf('example', '举例'),
      leaf('termSource', '来源甲'), note, leaf('termSource', '来源乙'),
    ],
  })
  expect(docToText(term(note, paragraph))).toContain('  注：说明\n  补充\n  示例：举例\n  来源甲\n  注：说明\n  来源乙')
  expect(diffDocuments(term(note, paragraph), term(paragraph, note)).stats.added).toBeGreaterThan(0)
})

it('交叉引用跨格式比较完整文本，保留不同目标、间隔和未解析文本', () => {
  const ref = (text: string, targetId = 'a', bold = false) => ({
    type: 'text', text, marks: [
      ...(bold ? [{ type: 'bold' }] : []),
      { type: 'crossRef', attrs: { targetId, refType: 'chapter' } },
    ],
  })
  const build = (...content: unknown[]) => checkedDoc(
    { type: 'chapter', attrs: { nodeId: 'a' }, content: [leaf('chapterTitle', '甲'), { type: 'stdParagraph', content }] },
    { type: 'chapter', attrs: { nodeId: 'b' }, content: [leaf('chapterTitle', '乙')] },
  )
  expect(docToText(build(ref('第'), ref('1章', 'a', true)))).toBe(docToText(build(ref('第1章'))))
  expect(docToText(build(ref('第1章第'), ref('1章', 'a', true)))).toContain('第1章第1章\n')
  expect(docToText(build(ref('首'), { type: 'hardBreak' }, ref('章')))).toContain('首（第1章）\n章（第1章）')
  expect(docToText(build(ref('首'), ref('章', 'a', true), ref('次章', 'b'), ref('未知', 'missing'),
    ref('甲'), { type: 'text', text: '和' }, ref('乙')))).toContain('首章（第1章）次章（第2章）未知甲（第1章）和乙（第1章）')
})

describe('参考文献的行内顺序', () => {
  const plain = { type: 'text', text: 'Plain' }
  const structured = (text: string) => ({
    type: 'bibStructured', content: [
      { type: 'bibField', attrs: { name: 'title' }, content: [{ type: 'text', text }] },
    ],
  })
  function render(...entries: unknown[][]) {
    const doc = schema.nodeFromJSON({ type: 'doc', content: entries.map((content, i) => ({
      type: 'bibliography', content: [
        { type: 'bibliographyTitle' },
        { type: 'bibEntry', attrs: { nodeId: 'entry-' + i }, content },
      ],
    })) })
    doc.check()
    return docToText(doc.toJSON())
  }

  it('移动结构化字段会改变版本文本', () => {
    const field = structured('Structured')
    expect(render([plain, field])).toContain('[1] Plain Structured')
    expect(render([field, plain])).toContain('[1] Structured Plain')
  })

  it('重复容器中的多段字段与不同格式的正文交错', () => {
    const bold = { type: 'text', text: 'Bold', marks: [{ type: 'bold' }] }
    expect(render([plain], [structured('A'), plain, bold, structured('B'), plain]))
      .toContain('[2] A PlainBold B Plain')
  })
})

it.each(['footnoteRef', 'tableFootnoteRef'])('含 %s 的参考文献标题仍保留可见文本', type => {
  const title = { type: 'bibliographyTitle', content: [
    { type: 'text', text: '书目' },
    { type, attrs: { nodeId: 'n', targetId: 't', content: [{ type: 'text', text: '附注' }] } },
  ] }
  const doc = checkedDoc({ type: 'bibliography', content: [title, leaf('bibEntry', '甲')] })
  expect(docToText(doc)).toContain(type === 'footnoteRef' ? '[书目[脚注：附注]]' : '[书目]')
})

it('结构化字段分隔同一目标的引用并保留脚注位置', () => {
  const ref = (text: string) => ({
    type: 'text', text, marks: [{ type: 'crossRef', attrs: { targetId: 'a', refType: 'chapter' } }],
  })
  const doc = checkedDoc(
    { type: 'chapter', attrs: { nodeId: 'a' }, content: [leaf('chapterTitle', '甲')] },
    { type: 'bibliography', content: [{ type: 'bibliographyTitle' }, { type: 'bibEntry', content: [
      ref('首'),
      { type: 'bibStructured', content: [leaf('bibField', '文献')] },
      ref('次'),
      { type: 'footnoteRef', attrs: { nodeId: 'n', content: [{ type: 'text', text: '附注' }] } },
    ] }] },
  )
  expect(docToText(doc)).toContain('首（第1章） 文献 次（第1章）[脚注：附注]')
})

it('仅含结构化字段的参考文献标题仍保留可见文本', () => {
  const doc = checkedDoc({ type: 'bibliography', content: [
    { type: 'bibliographyTitle', content: [
      { type: 'bibStructured', content: [leaf('bibField', '参考书目')] },
    ] },
    leaf('bibEntry', '甲'),
  ] })
  expect(docToText(doc)).toContain('[参考书目]')
})

it('公式原文保留两端空格、行内图片和共享脚注引用', () => {
  const build = (alt: string) => checkedDoc({ type: 'formula', content: [
    { type: 'formulaContent', content: [
      { type: 'text', text: '  x' },
      { type: 'inlineImage', attrs: { src: '/image', alt } },
      { type: 'sharedFootnoteRef', attrs: { targetId: 'fn', refText: '1' } },
      { type: 'text', text: '  ' },
    ] },
  ] })
  expect(docToText(build('箭头'))).toBe('[公式]   x[行内图 箭头]1  ')
  expect(diffDocuments(build('箭头'), build('符号')).stats).toMatchObject({ added: 1, removed: 1 })
})

it('重复 ID 的公式分别保留说明和式中列表', () => {
  const formula = (value: string, description: string, ...tail: unknown[]) => ({
    type: 'formula', attrs: { nodeId: 'duplicate' }, content: [
      leaf('formulaContent', value), leaf('formulaDescription', description), ...tail,
    ],
  })
  const where = { type: 'whereList', content: [
    { type: 'whereItem', content: [leaf('whereTerm', 'X'), leaf('whereDefinition', '长度')] },
  ] }
  expect(docToText(checkedDoc(formula('X', '甲', where), formula('Y', '乙'))))
    .toBe('[公式] X\n  甲\n  式中：\n    X——长度\n[公式] Y\n  乙')
})

it('重复 ID 的普通列表分别保留起始序号和项目符号', () => {
  const ordered = (start: number) => ({ ...list('项目', 'orderedList'), attrs: { nodeId: 'dup', start } })
  const bullet = { ...list('末项'), attrs: { nodeId: 'dup' } }
  expect(docToText(checkedDoc(ordered(3), ordered(8), bullet))).toBe('3. 项目\n8. 项目\n• 末项')
})

it('行内嵌套文献字段在标题、段落和引用文件中按原序显示一次', () => {
  const nested = (type: string, text: string) => ({
    type, content: [{ type: 'text', text: '前' }, {
      type: 'bibStructured', content: [{ type: 'bibField', content: [leaf('bibField', text)] }],
    }, { type: 'text', text: '后' }],
  })
  const doc = checkedDoc(nested('paragraph', '甲'), {
    type: 'chapter', content: [nested('chapterTitle', '乙'), nested('stdParagraph', '丙'),
      { type: 'normRefList', content: [nested('normRefMixed', '丁')] }],
  })
  expect(docToText(doc).match(/前.后/g)).toEqual(['前甲后', '前乙后', '前丙后', '前丁后'])
})

it('仅含行内嵌套字段的英文名、领域和图例标题仍可比较', () => {
  const field = (type: string, text: string) => ({ type, content: [leaf('bibField', text)] })
  const doc = checkedDoc({ type: 'chapter', content: [
    leaf('chapterTitle', '术语'),
    { type: 'termDef', content: [
      leaf('termName', '关联'), field('termNameEn', 'association'),
      field('termSubjectField', '数学'), leaf('termDefinition', '定义'),
    ] },
    figure('fig', '示例', { type: 'figureLegend', content: [
      field('figureLegendTitle', '标识说明'), legendItem('item', 'A', '甲'),
    ] }),
  ] })
  const text = docToText(doc)
  expect(text).toContain('association')
  expect(text).toContain('〈数学〉')
  expect(text).toContain('[图例] 标识说明')
})

it('元数据按原序交错显示，编号组成合并为一行', () => {
  const identifier = {
    type: 'standardIdentifier',
    content: ['GB', '123'].map(kind => ({ ...leaf('identifierPart', kind), attrs: { kind } })),
  }
  const fields = [
    leaf('publisher', '甲'), leaf('titlePart', '乙'), identifier,
    leaf('copyright', '丙'), leaf('titlePart', '丁'),
  ]
  const render = (content: typeof fields) => docToText(checkedDoc({ type: 'metadataBlock', content }))
  expect(render(fields)).not.toEqual(render([...fields.slice(1), fields[0]!]))
  expect(render(fields)).toContain('甲\n乙\nGB123\n丙\n丁')
})

it('图说明与组合图说明排在英文图题之后、图例和图注之前', () => {
  const doc = checkedDoc(figure('fig', '示例',
    leaf('figureCaptionEn', 'Sample'), leaf('figureDescription', '图说明'),
    { type: 'figureGroup', content: [leaf('figureDescription', '组合图说明')] },
    { type: 'figureLegend', content: [legendItem('item', 'A', '甲')] },
    leaf('note', '图注'),
  ))
  expect(docToText(doc)).toContain('Sample\n  图说明\n  组合图说明\n  [图例]')
})

function appendixDoc(label: unknown, normative = false) {
  return checkedDoc({ type: 'appendix', attrs: { normative }, content: [
    typeof label === 'string' ? leaf('appendixLabel', label) : label,
    leaf('appendixTitle', '说明'),
  ] })
}

it('附录默认标识和旧编号不重复显示，编号与性质取自解析结果和属性', () => {
  for (const label of ['（规范性）', '（资料性）', '附录A', '附录 B（规范性）']) {
    expect(docToText(appendixDoc(label))).toBe('附录A（资料性）\n说明\n')
  }
  expect(docToText(appendixDoc('附录B', true))).toBe('附录A（规范性）\n说明\n')
})

it('附录标识的自定义文字与行内公式参与比对', () => {
  const before = appendixDoc('（资料性）原文')
  const after = appendixDoc('修订')
  expect(diffDocuments(before, after).lines).toEqual(expect.arrayContaining([
    { type: 'removed', oldLineNo: 1, text: '附录A（资料性） 原文' },
    { type: 'added', newLineNo: 1, text: '附录A（资料性） 修订' },
  ]))
  expect(docToText(appendixDoc({ type: 'appendixLabel', content: [
    { type: 'formulaInline', attrs: { latex: 'x' } },
  ] }))).toContain('附录A（资料性） $x$')
})

it('引用文件仅将末尾脚注另起一行，中间脚注隔开同目标引用', () => {
  const ref = (text: string) => ({
    type: 'text', text, marks: [{ type: 'crossRef', attrs: { targetId: 'a', refType: 'chapter' } }],
  })
  const note = (text: string) => ({
    type: 'footnoteRef', attrs: { nodeId: text, content: [{ type: 'text', text }] },
  })
  const build = (end: boolean) => checkedDoc({
    type: 'chapter', attrs: { nodeId: 'a' }, content: [
      leaf('chapterTitle', '甲'),
      { type: 'normRefList', content: [
        { type: 'normRefMixed', content: end
          ? [ref('首'), ref('次'), note('注一')]
          : [ref('首'), note('注一'), ref('次')] },
        { type: 'normRefStd', content: [
          { type: 'normRefStdRef', content: [{ type: 'text', text: '编号' }, note('注二')] },
          { type: 'normRefStdTitle', content: [{ type: 'text', text: '名称' }, note('注三'), note('注四')] },
        ] },
      ] },
    ],
  })
  expect(docToText(build(false))).toContain('首（第1章）[脚注：注一]次（第1章）\n  编号[脚注：注二]　名称\n    [脚注：注三]\n    [脚注：注四]')
  expect(docToText(build(true))).toContain('首次（第1章）\n    [脚注：注一]')
})
