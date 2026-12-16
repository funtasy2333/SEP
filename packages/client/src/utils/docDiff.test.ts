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
