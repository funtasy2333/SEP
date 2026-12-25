import type { Editor } from '@tiptap/core'
import { TextSelection, type Selection, type Transaction } from '@tiptap/pm/state'
import type { Anchor, DocRef, Quote } from '@ses/shared'
import type { DocumentData } from '@/api/document'
import type { DocumentPersistence } from '@/composables/useDocumentPersistence'
import { resolveEditorLabels } from '@/utils/semanticLabels'

const containers = { foreword: '前言', introduction: '引言', bibliography: '参考文献' } as const
const scopes = new Set(['chapter', 'clause', 'appendix', 'termDef'])

export function selectionQuote(selection: Selection, saved: Pick<DocumentData, 'id' | 'uid' | 'content' | 'title' | 'revision'>): Quote | null {
  if (!(selection instanceof TextSelection) || selection.empty || !saved.id || !saved.uid) return null
  const { $from, $to, from, to } = selection
  const doc = $from.doc
  const selectedText = doc.textBetween(from, to, '\n', '\uFFFC')
  if (!selectedText.trim() || selectedText.includes('\uFFFC')) return null
  const stored = doc.type.schema.nodeFromJSON(saved.content)
  if (stored.content.size < to || stored.textBetween(from, to, '\n', '\uFFFC') !== selectedText) return null
  const plain: Quote = {
    documentId: saved.id, uid: saved.uid, title: saved.title, revision: saved.revision,
    mode: 'reference-only', selectedText,
    prefix: Array.from($from.parent.textBetween(0, $from.parentOffset)).slice(-32).join(''),
    suffix: Array.from($to.parent.textBetween($to.parentOffset, $to.parent.content.size)).slice(0, 32).join(''),
  }
  if (!$from.sameParent($to)) return plain
  let anchor: Anchor | undefined
  let clauseLabel: string | undefined
  const labels = resolveEditorLabels(doc)
  for (let depth = $from.depth; depth > 0; depth--) {
    const node = $from.node(depth)
    const name = node.type.name
    if (['tableCell','tableHeader','stdTable','coverPage','metadataBlock'].includes(name)) return plain
    if (name === 'foreword' || name === 'introduction' || name === 'bibliography') {
      anchor = { container: name }
      clauseLabel = containers[name]
      break
    }
    const id = node.attrs.nodeId
    if (typeof id !== 'string' || !id.trim()) continue
    anchor ??= { nodeId: id }
    if (scopes.has(name)) clauseLabel ??= labels[id]?.label
  }
  if (!anchor) return plain
  // 编辑器可能刚为旧稿在内存中分配了 ID，只有保存过的唯一锚点才能交给模型。
  let matches = 0
  let text = ''
  stored.descendants(node => {
    if ('nodeId' in anchor ? node.attrs.nodeId === anchor.nodeId : node.type.name === anchor.container) {
      matches++
      text = node.textBetween(0, node.content.size, '\n')
    }
  })
  const context = plain.prefix + selectedText + plain.suffix
  if (matches !== 1 || !text.includes(context) || text.indexOf(context) !== text.lastIndexOf(context)) return plain
  return { ...plain, mode: 'located', anchor, clauseLabel }
}

export async function prepareQuote(editor: Editor, ref: DocRef, p: DocumentPersistence,
  current: () => DocumentData | null, landscapeDirty: () => boolean): Promise<Quote | null> {
  const { selection, doc } = editor.state
  if (!(selection instanceof TextSelection) || selection.empty) return null
  const text = doc.textBetween(selection.from, selection.to, '\n', '\uFFFC')
  if (!text.trim() || text.includes('\uFFFC')) return null
  const version = p.bodyChangeVersion.value
  const blocked = () => editor.isDestroyed || p.saveConflict.value || p.documentUnavailable.value ||
    p.bodyChangeVersion.value !== version || landscapeDirty() || current()?.uid !== ref.uid || current()?.id !== ref.documentId
  if (blocked()) return null
  let bookmark = selection.getBookmark()
  // 保存会同步封面，映射位置而不改变选中的正文。
  const map = ({ transaction }: { transaction: Transaction }) => { bookmark = bookmark.map(transaction.mapping) }
  editor.on('transaction', map)
  try {
    const saving = p.persistenceOperation.value === 'body-save'
    await p.waitForLocalWrites()
    if (blocked()) return null
    if (p.dirty.value && (saving || !await p.handleSave())) return null
    await p.waitForLocalWrites()
    if (blocked() || p.dirty.value || p.persistenceOperation.value) return null
    const resolved = bookmark.resolve(editor.state.doc)
    if (!resolved.eq(editor.state.selection)) return null
    const quote = selectionQuote(resolved, current()!)
    return quote?.selectedText === text ? quote : null
  } finally { editor.off('transaction', map) }
}
