import { pmToIr, pmToIrWithSource } from '../../ir/pmToIr'
import { expect, it } from 'vitest'
import { resolve } from '../../ir/resolve'
import type { IRChapterChild, IRDoc, IRList } from '../../ir/types'
import { renderText } from '../text'

function render(...children: IRChapterChild[]): string {
  const doc: IRDoc = {
    schemaVersion: 1,
    meta: { standardType: 'gb' },
    front: { foreword: [], introduction: [] },
    body: [{ kind: 'chapter', id: 'ch', secType: 'general', title: [{ text: '要求' }], children }],
    appendices: [],
    bibliography: [],
  }
  return renderText(resolve(doc))
}

it('有序列项使用 Resolver 的连续编号', () => {
  const list = (id: string, continueNumbering = false): IRList => ({
    kind: 'list', id, listType: 'alpha', continueNumbering,
    items: [{ id: id + '-item', content: [{ kind: 'paragraph', id: id + '-p', content: [{ text: id }] }] }],
  })
  expect(render(list('甲'), list('乙', true), list('丙'))).toBe('1 要求\n  a） 甲\n  b） 乙\n  a） 丙\n')
})

it('交叉引用保留作者文字，同文字改目标可见，未解析时回退原文', () => {
  const build = (targetId: string) => render(
    { kind: 'paragraph', id: 'p', content: [{ text: '见下文', marks: [{ type: 'crossRef', targetId }] }] },
    { kind: 'clause', id: 'a', level: 1, titled: true, title: [{ text: '甲' }], children: [] },
    { kind: 'clause', id: 'b', level: 1, titled: true, title: [{ text: '乙' }], children: [] },
  )
  expect(build('a')).toContain('见下文（1.1）')
  expect(build('b')).toContain('见下文（1.2）')
  expect(build('missing')).toContain('  见下文\n')
})

it('保留独立块不改变持久化 IR、缺失 ID、诊断或编号', () => {
  const pm = { type: 'doc', content: [
    { type: 'bulletList', content: [{ type: 'listItem', content: [{ type: 'paragraph' }] }] },
    { type: 'chapter', content: [{ type: 'chapterTitle', content: [{ type: 'text', text: '范围' }] }] },
  ] }
  const original = pmToIr(pm)
  const { doc, warnings, source } = pmToIrWithSource(pm)
  expect(renderText(resolve(doc), source)).toContain('• ')
  expect({ doc, warnings }).toEqual(original)
  expect(resolve(doc)).toEqual(resolve(original.doc))
})

it('源投影保留嵌套普通表和引言悬置段，导出诊断、缺失 ID 与编号保持一致', () => {
  const leaf = (type: string, text: string) => ({ type, content: [{ type: 'text', text }] })
  const table = { type: 'table', content: [{ type: 'tableRow', content: [
    { type: 'tableCell', content: [leaf('paragraph', '单元格')] },
  ] }] }
  const pm = { type: 'doc', content: [
    { type: 'introduction', content: [
      { type: 'clause', content: [leaf('clauseTitle', '标题'), table] },
      leaf('paragraph', '悬置段'),
    ] },
    { type: 'chapter', content: [leaf('chapterTitle', '正文')] },
  ] }
  const original = pmToIr(pm)
  const { doc, warnings, source } = pmToIrWithSource(pm)
  expect({ doc, warnings }).toEqual(original)
  expect(doc.unsupportedContent).toContainEqual(expect.objectContaining({ reason: expect.stringContaining('悬置段') }))
  expect(resolve(doc)).toEqual(resolve(original.doc))
  expect(renderText(resolve(doc), source)).toMatch(/0\.1 标题\s+\[表\]\s+\| 单元格 \|\s+悬置段\s+1 正文/)
})

it('嵌套术语和重复来源保留原序，不改变导出 IR 和诊断', () => {
  const leaf = (type: string, text: string) => ({ type, content: [{ type: 'text', text }] })
  const pm = { type: 'doc', content: [{ type: 'chapter', content: [
    leaf('chapterTitle', '术语和定义'),
    { type: 'termDef', content: [
      leaf('termName', '外层'), leaf('termDefinition', '定义'), leaf('termSource', '来源甲'),
      { type: 'termDef', content: [leaf('termName', '内层'), leaf('termDefinition', '子定义')] },
      leaf('stdParagraph', '[来源：乙]'), leaf('note', '说明'), leaf('termSource', '来源丙'),
    ] },
  ] }] }
  const { doc, warnings, source } = pmToIrWithSource(pm)
  expect({ doc, warnings }).toEqual(pmToIr(pm))
  expect(doc.unsupportedContent?.filter(item => item.reason.includes('多个来源'))).toHaveLength(2)
  expect(renderText(resolve(doc), source)).toMatch(/来源甲\s+.*内层\s+子定义\s+\[来源：乙\]\s+注：说明\s+来源丙/)
})

it('旧术语缺少主定义时首个普通段只显示一次', () => {
  const { doc, source } = pmToIrWithSource({ type: 'doc', content: [{ type: 'termDef', content: [
    { type: 'termName', content: [{ type: 'text', text: '名称' }] },
    { type: 'stdParagraph', content: [{ type: 'text', text: '定义' }] },
  ] }] })
  expect(renderText(resolve(doc), source).trim()).toBe('名称\n  定义')
})

it('对比公式原文和自由说明不改变导出 IR 或诊断，缺少内容节点才回退 latex', () => {
  const image = { type: 'inlineImage', attrs: { src: '/image', alt: '符号' } }
  const pm = { type: 'doc', content: [{ type: 'chapter', content: [
    { type: 'chapterTitle' },
    { type: 'formula', content: [
      { type: 'formulaContent', content: [image] },
      { type: 'formulaDescription', content: [image] },
      { type: 'whereList', content: [{ type: 'whereItem', content: [
        { type: 'whereTerm', content: [{ type: 'text', text: 'X' }] },
        { type: 'whereDefinition', content: [{ type: 'text', text: '长度' }] },
      ] }] },
    ] },
    { type: 'formula', attrs: { latex: '已清空' }, content: [{ type: 'formulaContent' }] },
    { type: 'formula', attrs: { latex: '旧公式' } },
  ] }] }
  const { doc, warnings, source } = pmToIrWithSource(pm)
  expect({ doc, warnings }).toEqual(pmToIr(pm))
  const comparison = renderText(resolve(doc), source)
  expect(comparison).toMatch(/\[公式\] \[行内图 符号\]\s+\[行内图 符号\]\s+式中：\s+X——长度/)
  expect(comparison).toContain('[公式] 旧公式')
  expect(comparison).not.toContain('已清空')
})
