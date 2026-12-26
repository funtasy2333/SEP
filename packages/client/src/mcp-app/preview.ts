import type { Preview, Quote } from '@ses/shared'

export function renderPreview(root: HTMLElement, page: Preview): void {
  const content = document.createDocumentFragment()
  let previousLabel: string | undefined
  for (const block of page.blocks) {
    if (!block || typeof block.text !== 'string') throw new Error('Invalid preview block')
    const paragraph = document.createElement('p')
    if (typeof block.nodeId === 'string') paragraph.dataset.nodeId = block.nodeId
    const label = typeof block.clauseLabel === 'string' ? block.clauseLabel : undefined
    if (label) paragraph.dataset.clauseLabel = label
    // 预览没有标题类型。仅为每组首段补显示编号，保留每段的原文、选区偏移和定位信息。
    if (label && label !== previousLabel) {
      const text = block.text.trim()
      if (!text.startsWith(label) || !/^(?:\s|$)/.test(text.slice(label.length))) paragraph.dataset.number = label
      if (text.length <= 40 && !/[。！？；\n]/.test(text)) paragraph.className = 'preview-heading'
    }
    previousLabel = label
    paragraph.textContent = block.text
    content.append(paragraph)
  }
  root.replaceChildren(content)
}

export function previewQuote(root: HTMLElement, page: Preview, title: string, range: Range): Quote | undefined {
  if (range.collapsed || !root.contains(range.commonAncestorContainer)) return
  const start = range.startContainer
  const end = range.endContainer
  const selectedText = range.toString()
  if (!selectedText.trim()) return
  const paragraph = start.parentElement
  const single = start === end && start.nodeType === Node.TEXT_NODE && paragraph?.parentElement === root
  const text = single ? start.textContent ?? '' : ''
  const nodeId = single && !/\[.*\]/.test(text) ? paragraph.dataset.nodeId : undefined
  const located = nodeId && Array.from(root.children).filter(p => (p as HTMLElement).dataset.nodeId === nodeId).length === 1
  return {
    documentId: page.documentId, uid: page.uid, revision: page.revision, title, selectedText,
    prefix: Array.from(text.slice(0, range.startOffset)).slice(-32).join(''),
    suffix: Array.from(text.slice(range.endOffset)).slice(0, 32).join(''),
    clauseLabel: single ? paragraph.dataset.clauseLabel : undefined,
    ...(located ? { mode: 'located', anchor: { nodeId } } : { mode: 'reference-only' }),
  }
}

/** Only the active preview owns the timer. Focus checks continue after the polling window. */
export function previewRefresh(visible: () => boolean, check: () => Promise<void>) {
  let until = 0
  let timer: number | undefined
  function pause() {
    window.clearTimeout(timer)
  }
  function schedule() {
    pause()
    if (!visible() || Date.now() + 5000 > until) return
    timer = window.setTimeout(() => {
      if (!visible() || Date.now() > until) return
      void check().finally(schedule)
    }, 5000)
  }
  return {
    start() { until = Date.now() + 60000; schedule() },
    resume() { if (visible()) void check().finally(schedule) },
    pause,
    stop() { until = 0; pause() },
  }
}
