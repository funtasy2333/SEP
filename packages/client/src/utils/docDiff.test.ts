// @vitest-environment happy-dom
import { getSchema } from '@tiptap/core'
import { describe, expect, it } from 'vitest'
import { createEditorExtensions } from '../extensions/editorExtensions'
import { createWp6Fixture } from '../extensions/__fixtures__/wp6'
import { createWp8mG3Fixture } from '../extensions/__fixtures__/wp8m-g3'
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
