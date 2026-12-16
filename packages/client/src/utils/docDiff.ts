/**
 * 文档差异比对工具
 * 将 ProseMirror JSON 文档转为结构化文本，然后进行逐行 diff
 */

import { diffLines, type Change } from 'diff'
import { renderPmText, type PMJsonNode } from '@ses/shared'

/** 差异行类型 */
export type DiffLineType = 'added' | 'removed' | 'unchanged'

/** 差异行 */
export interface DiffLine {
  type: DiffLineType
  text: string
  /** 左侧行号（旧版本） */
  oldLineNo?: number
  /** 右侧行号（新版本） */
  newLineNo?: number
}

/** 差异统计 */
export interface DiffStats {
  added: number
  removed: number
  unchanged: number
}

/** 差异结果 */
export interface DiffResult {
  lines: DiffLine[]
  stats: DiffStats
}

/**
 * 将 ProseMirror JSON 文档转为可读的结构化纯文本
 * 保留标题层级和缩进，方便 diff
 */
export function docToText(doc: Record<string, unknown>): string {
  return renderPmText(doc as unknown as PMJsonNode)
}

/**
 * 比对两个 ProseMirror JSON 文档的差异
 */
export function diffDocuments(
  oldDoc: Record<string, unknown>,
  newDoc: Record<string, unknown>,
): DiffResult {
  const oldText = docToText(oldDoc)
  const newText = docToText(newDoc)

  const changes: Change[] = diffLines(oldText, newText)
  const lines: DiffLine[] = []
  const stats: DiffStats = { added: 0, removed: 0, unchanged: 0 }

  let oldLineNo = 1
  let newLineNo = 1

  for (const change of changes) {
    const changeLines = change.value.split('\n')
    // 最后一个空行由换行符产生，跳过
    if (changeLines[changeLines.length - 1] === '') {
      changeLines.pop()
    }

    for (const text of changeLines) {
      if (change.added) {
        lines.push({ type: 'added', text, newLineNo: newLineNo++ })
        stats.added++
      } else if (change.removed) {
        lines.push({ type: 'removed', text, oldLineNo: oldLineNo++ })
        stats.removed++
      } else {
        lines.push({ type: 'unchanged', text, oldLineNo: oldLineNo++, newLineNo: newLineNo++ })
        stats.unchanged++
      }
    }
  }

  return { lines, stats }
}
