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
