import type { IRClause, IRClauseChild, IRDoc, IRTermEntry, NodeId } from '../ir/types'

type TocSubheading = IRClause | IRTermEntry

const BODY_CHARACTER_LIMIT = 10_000
const MIN_CLAUSE_DEPTH = 3
const LETTER_OR_NUMBER = /[\p{L}\p{N}]/u

function hasClauseTitle(clause: IRClause): boolean {
  return clause.titled && clause.title.some(run =>
    run.text.trim() || run.marks?.some(mark => mark.type === 'crossRef'),
  )
}

function hasDeepHeading(children: readonly IRClauseChild[], depth = 1): boolean {
  return children.some(child => child.kind === 'clause' && (
    (depth >= MIN_CLAUSE_DEPTH && hasClauseTitle(child)) ||
    hasDeepHeading(child.children, depth + 1)
  ))
}

function hasLongBody(body: IRDoc['body']): boolean {
  let count = 0
  const visit = (value: unknown): boolean => {
    if (value === null || typeof value !== 'object') return false
    if (Array.isArray(value)) return value.some(visit)

    // 正文章节中的正文和标题都存在文本节点中，仅统计其中的字母和数字。
    if ('text' in value && typeof value.text === 'string') {
      for (const character of value.text) {
        if (!LETTER_OR_NUMBER.test(character)) continue
        count += 1
        if (count > BODY_CHARACTER_LIMIT) return true
      }
    }
    return Object.values(value).some(visit)
  }
  return visit(body)
}

/** 按实际结构判断是否展开目次，并保留章、附录直属条目的顺序。 */
export function collectTocSubheadings(doc: IRDoc): ReadonlyMap<NodeId, readonly TocSubheading[]> {
  const subheadings = new Map<NodeId, TocSubheading[]>()
  if (!doc.body.some(chapter => hasDeepHeading(chapter.children)) || !hasLongBody(doc.body)) {
    return subheadings
  }

  for (const section of [...doc.body, ...doc.appendices]) {
    if (section.kind === 'chapter' && section.secType === 'terms') continue

    const headings: TocSubheading[] = []
    for (const child of section.children) {
      if (child.kind === 'clause' && hasClauseTitle(child)) {
        headings.push(child)
      } else if (section.kind === 'appendix' && child.kind === 'termEntry') {
        headings.push(child)
      }
    }
    if (headings.length > 0) subheadings.set(section.id, headings)
  }

  return subheadings
}
