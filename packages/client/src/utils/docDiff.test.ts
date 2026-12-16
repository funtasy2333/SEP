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
  const build = (...content: unknown[]) => {
    const doc = schema.nodeFromJSON({ type: 'doc', content })
    doc.check()
    return doc.toJSON()
  }
  expect(docToText(build(paragraph))).toBe('模板正文')
  const before = build(chapter('甲'), chapter('乙'))
  const after = build(chapter('甲'), paragraph, chapter('乙'))
  expect(diffDocuments(before, after).lines).toContainEqual({ type: 'added', text: '模板正文', newLineNo: 3 })
  expect(diffDocuments(after, before).lines).toContainEqual({ type: 'removed', text: '模板正文', oldLineNo: 3 })
})
