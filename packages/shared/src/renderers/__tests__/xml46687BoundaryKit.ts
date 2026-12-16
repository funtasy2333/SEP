import { expect } from 'vitest'
import type { IRDoc } from '../../ir/types'
import { getOutputSupportProblems, type OutputSupportProblem } from '../outputBoundary'
import { findDeclaredDifference, type Xml46687DeclaredDifference } from '../xml46687Boundary'

export const pathsOf = (problems: OutputSupportProblem[]): string[] => problems.map(problem => problem.path)

// 通用字段的后缀可能出现在其他结构（例如章标题、行内公式），只计入声明对应的节点。
function matchesOwner(entry: Xml46687DeclaredDifference, parent: object, value: unknown): boolean {
  const kind = 'kind' in parent ? parent.kind : undefined
  switch (entry.pathSuffix) {
    case '.listType': return kind === 'list' && value === 'roman'
    case '.continueNumbering': return kind === 'list' && value === true
    case '.title': case '.alt': case '.examples': case '.resourceId': return kind === 'figure'
    case '.mathml': case '.notes': return kind === 'formula'
    case '.style': case '.width': case '.columns': return kind === 'table'
    case '.unit': return kind === 'figure' || kind === 'table'
    default: return true
  }
}

/** 从夹具本身收集已登记路径，独立于输出边界的放行结果。 */
export function expectDeclarationCoverage(
  doc: IRDoc,
  expected: readonly Xml46687DeclaredDifference[],
): Set<Xml46687DeclaredDifference> {
  const found = new Set<Xml46687DeclaredDifference>()
  function visit(value: unknown, path: string): void {
    if (Array.isArray(value)) {
      value.forEach((item, index) => visit(item, `${path}[${index}]`))
    } else if (value && typeof value === 'object') {
      for (const [key, child] of Object.entries(value)) {
        if (child == null || child === '' || (Array.isArray(child) && !child.length)) continue
        const childPath = `${path}.${key}`
        const entry = findDeclaredDifference(doc, childPath)
        if (entry && matchesOwner(entry, value, child)) found.add(entry)
        visit(child, childPath)
      }
    }
  }
  visit(doc, 'doc')
  for (const entry of expected) expect(found.has(entry), describeDeclared(entry)).toBe(true)
  return found
}

export function describeDeclared(entry: Xml46687DeclaredDifference): string {
  return `${entry.kind}:${entry.name}（${entry.pathSuffix}）`
}

export function expectReleased(doc: IRDoc, entry: Xml46687DeclaredDifference): void {
  expectDeclarationCoverage(doc, [entry])
  expect(getOutputSupportProblems(doc, 'XML46687'), describeDeclared(entry)).toEqual([])
}
