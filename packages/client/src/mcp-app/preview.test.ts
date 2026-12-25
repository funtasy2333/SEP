// @vitest-environment happy-dom
import { expect, it } from 'vitest'
import { renderPreview, previewQuote } from './preview'

const page = { documentId: 3, uid: 'doc', revision: 7, blocks: [
  { text: '🌸'.repeat(40) + '宜使用', nodeId: 'p1', clauseLabel: '2.1' },
  { text: '<b>器材</b>' },
] }

it('renders text only and quotes a single identifiable paragraph with Unicode context', () => {
  const root = document.createElement('div')
  renderPreview(root, page)
  expect(root.querySelector('b')).toBeNull()
  const range = document.createRange()
  const text = root.firstChild!.firstChild!
  range.setStart(text, 80)
  range.setEnd(text, 81)
  expect(previewQuote(root, page, '草案', range)).toMatchObject({
    selectedText: '宜', prefix: '🌸'.repeat(32), suffix: '使用', revision: 7,
    anchor: { nodeId: 'p1' }, clauseLabel: '2.1', mode: 'located',
  })
  range.setEnd(root.lastChild!.firstChild!, 4)
  const multi = previewQuote(root, page, '草案', range)
  expect(multi?.mode).toBe('reference-only')
  expect(multi?.anchor).toBeUndefined()
  range.collapse(true)
  expect(previewQuote(root, page, '草案', range)).toBeUndefined()
})

it('shows each consecutive clause number once without changing paragraph anchors or text offsets', () => {
  const root = document.createElement('div')
  const preview = { ...page, blocks: [
    { text: '前言', clauseLabel: '前言' },
    { text: '范围', clauseLabel: '1', nodeId: 'chapter' },
    { text: '本文件规定了检查要求。', clauseLabel: '1', nodeId: 'body' },
    { text: '1.1　检查方法', clauseLabel: '1.1', nodeId: 'sub' },
    { text: '试验结束后，应记录结果。', clauseLabel: '1', nodeId: 'end' },
  ] }
  renderPreview(root, preview)
  const paragraphs = Array.from(root.querySelectorAll('p'))
  expect(paragraphs.map(p => p.textContent)).toEqual(preview.blocks.map(b => b.text))
  expect(paragraphs.map(p => p.dataset.number)).toEqual([undefined, '1', undefined, undefined, '1'])
  expect(paragraphs.map(p => p.classList.contains('preview-heading'))).toEqual([true, true, false, true, false])
  const range = document.createRange()
  range.setStart(paragraphs[2].firstChild!, 6)
  range.setEnd(paragraphs[2].firstChild!, 8)
  expect(previewQuote(root, preview, '草案', range)).toMatchObject({
    selectedText: '检查', prefix: '本文件规定了', suffix: '要求。', clauseLabel: '1', anchor: { nodeId: 'body' },
  })
})
