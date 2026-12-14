import { describe, expect, it } from 'vitest'
import { applyDocumentOperations } from './apply'
import { readNode } from './readNode'
import { chapter, doc, node, row, cell, table, text } from './testFixtures'

describe('legacy table footnote placement', () => {
  it('protects a caption reference from silent replacement loss', () => {
    const sourceTable = table('tab', '题', [row('row', cell('tableCell', 'cell', '值'))])
    sourceTable.content![0]!.content!.push(node('tableFootnoteRef', { nodeId: 'ref', targetId: 'fn' }))
    sourceTable.content!.push(node('tableFootnoteRow', undefined, [
      node('tableFootnoteEntry', { nodeId: 'fn' }, [text('说明')]),
    ]))
    const source = doc(chapter('ch', '章', sourceTable))
    const read = readNode(source, 'tab')
    expect(read.ok && read.node.replaceable).toBe(false)
    const result = applyDocumentOperations(source, [{
      op: 'replace', nodeId: 'tab', content: [{ kind: 'table', caption: '替换', rows: [['值']] }],
    }])
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.issues[0]!.code).toBe('replace-loses-content')
  })

  it('protects unsupported footnote payload in an otherwise writable table', () => {
    const sourceTable = table('tab', '题', [row('row', cell('tableCell', 'cell', '值'))])
    const paragraph = sourceTable.content![1]!.content![0]!.content![0]!.content![0]!
    paragraph.content!.push(node('tableFootnoteRef', { nodeId: 'ref', targetId: 'fn' }))
    sourceTable.content!.push(node('tableFootnoteRow', undefined, [
      node('tableFootnoteEntry', { nodeId: 'fn' }, [
        { type: 'text', text: '说明', marks: [{ type: 'strike' }] },
      ]),
    ]))
    const source = doc(chapter('ch', '章', sourceTable))
    const read = readNode(source, 'tab')
    expect(read.ok && read.node.replaceable).toBe(false)
    const result = applyDocumentOperations(source, [{
      op: 'replace', nodeId: 'tab', content: [{ kind: 'table', caption: '替换', rows: [['值']] }],
    }])
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.issues[0]!.code).toBe('replace-loses-content')
  })
})
