import { normalizeCcsCode } from '@ses/shared'
import { CCS_GROUPS, CCS_ITEMS, CCS_MAJORS } from './ccsCatalogData'
import { ICS_CATALOG_ROWS } from './icsCatalogData'

export type ClassificationScheme = 'ics' | 'ccs'

export interface ClassificationMajor {
  code: string
  name: string
}

export interface ClassificationEntry {
  code: string
  name: string
  majorCode: string
  majorName: string
  parentLabel: string
  level: 1 | 2 | 3
}

export interface ClassificationTreeNode {
  code: string
  name: string
  level: 1 | 2 | 3
  selectable: boolean
  children?: ClassificationTreeNode[]
}

interface IndexedEntry {
  entry: ClassificationEntry
  codeLower: string
  codeCompact: string
  nameLower: string
  parentLower: string
  majorLower: string
  order: number
}

interface CatalogIndex {
  majors: readonly ClassificationMajor[]
  entries: readonly IndexedEntry[]
  byCode: ReadonlyMap<string, ClassificationEntry>
  tree: readonly ClassificationTreeNode[]
  pathByCode: ReadonlyMap<string, readonly ClassificationTreeNode[]>
}

function assertNeverScheme(scheme: never): never {
  throw new Error(`Unsupported classification scheme: ${String(scheme)}`)
}

function buildIcsIndex(): CatalogIndex {
  const nameByCode = new Map<string, string>()
  for (const [code, name] of ICS_CATALOG_ROWS) {
    nameByCode.set(code, name)
  }

  const majors: ClassificationMajor[] = []
  const entries: IndexedEntry[] = []
  const byCode = new Map<string, ClassificationEntry>()

  ICS_CATALOG_ROWS.forEach(([code, name], order) => {
    const parts = code.split('.')
    const level = parts.length as 1 | 2 | 3
    const majorCode = parts[0]!
    const majorName = nameByCode.get(majorCode) ?? ''
    if (level === 1) {
      majors.push({ code, name })
    }

    let parentLabel = ''
    if (level === 2) {
      parentLabel = `${majorCode} ${majorName}`.trim()
    } else if (level === 3) {
      const l2Code = `${majorCode}.${parts[1]!}`
      const l2Name = nameByCode.get(l2Code) ?? ''
      parentLabel = `${l2Code} ${l2Name}`.trim()
    }

    const entry: ClassificationEntry = {
      code,
      name,
      majorCode,
      majorName,
      parentLabel,
      level,
    }
    byCode.set(code, entry)
    entries.push({
      entry,
      codeLower: code.toLowerCase(),
      codeCompact: code.toLowerCase().replace(/\s+/g, ''),
      nameLower: name.toLowerCase(),
      parentLower: parentLabel.toLowerCase(),
      majorLower: majorName.toLowerCase(),
      order,
    })
  })

  const tree: ClassificationTreeNode[] = []
  const nodeByCode = new Map<string, ClassificationTreeNode>()
  const pathByCode = new Map<string, readonly ClassificationTreeNode[]>()

  for (const [code, name] of ICS_CATALOG_ROWS) {
    const level = code.split('.').length as 1 | 2 | 3
    nodeByCode.set(code, {
      code,
      name,
      level,
      selectable: true,
    })
  }

  for (const [code] of ICS_CATALOG_ROWS) {
    const node = nodeByCode.get(code)!
    const parts = code.split('.')
    if (node.level === 1) {
      tree.push(node)
      pathByCode.set(code, [node])
    } else if (node.level === 2) {
      const l1 = nodeByCode.get(parts[0]!)
      if (l1) {
        ;(l1.children ??= []).push(node)
        pathByCode.set(code, [l1, node])
      } else {
        tree.push(node)
        pathByCode.set(code, [node])
      }
    } else {
      const l1 = nodeByCode.get(parts[0]!)
      const l2 = nodeByCode.get(`${parts[0]!}.${parts[1]!}`)
      if (l2) {
        ;(l2.children ??= []).push(node)
      }
      if (l1 && l2) {
        pathByCode.set(code, [l1, l2, node])
      } else if (l2) {
        pathByCode.set(code, [l2, node])
      } else {
        pathByCode.set(code, [node])
      }
    }
  }

  return { majors, entries, byCode, tree, pathByCode }
}

function buildCcsIndex(): CatalogIndex {
  const majors: ClassificationMajor[] = CCS_MAJORS.map(([code, name]) => ({ code, name }))
  const majorMap = new Map<string, string>(CCS_MAJORS)
  const groupMap = new Map<string, { name: string; majorCode: string }>()
  for (const [groupCode, name, majorCode] of CCS_GROUPS) {
    groupMap.set(groupCode, { name, majorCode })
  }

  const entries: IndexedEntry[] = []
  const byCode = new Map<string, ClassificationEntry>()

  CCS_ITEMS.forEach(([code, name, groupCode], order) => {
    const group = groupMap.get(groupCode)
    const majorCode = group?.majorCode ?? code[0]!
    const majorName = majorMap.get(majorCode) ?? ''
    const parentLabel = group ? `${groupCode} ${group.name}` : groupCode

    const entry: ClassificationEntry = {
      code,
      name,
      majorCode,
      majorName,
      parentLabel,
      level: 3,
    }
    byCode.set(code, entry)
    entries.push({
      entry,
      codeLower: code.toLowerCase(),
      codeCompact: code.toLowerCase().replace(/\s+/g, ''),
      nameLower: name.toLowerCase(),
      parentLower: parentLabel.toLowerCase(),
      majorLower: majorName.toLowerCase(),
      order,
    })
  })

  const tree: ClassificationTreeNode[] = []
  const l1ByCode = new Map<string, ClassificationTreeNode>()
  const l2ByCode = new Map<string, ClassificationTreeNode>()
  const pathByCode = new Map<string, readonly ClassificationTreeNode[]>()

  for (const [code, name] of CCS_MAJORS) {
    const node: ClassificationTreeNode = {
      code,
      name,
      level: 1,
      selectable: false,
    }
    tree.push(node)
    l1ByCode.set(code, node)
  }

  for (const [groupCode, name, majorCode] of CCS_GROUPS) {
    const l1 = l1ByCode.get(majorCode)
    const node: ClassificationTreeNode = {
      code: groupCode,
      name,
      level: 2,
      selectable: false,
    }
    if (l1) {
      ;(l1.children ??= []).push(node)
    }
    l2ByCode.set(groupCode, node)
  }

  for (const [code, name, groupCode] of CCS_ITEMS) {
    const l2 = l2ByCode.get(groupCode)
    const group = groupMap.get(groupCode)
    const majorCode = group?.majorCode ?? code[0]!
    const l1 = l1ByCode.get(majorCode)
    const node: ClassificationTreeNode = {
      code,
      name,
      level: 3,
      selectable: true,
    }
    if (l2) {
      ;(l2.children ??= []).push(node)
    }
    if (l1 && l2) {
      pathByCode.set(code, [l1, l2, node])
    } else if (l2) {
      pathByCode.set(code, [l2, node])
    } else {
      pathByCode.set(code, [node])
    }
  }

  return { majors, entries, byCode, tree, pathByCode }
}

const ICS_INDEX = buildIcsIndex()
const CCS_INDEX = buildCcsIndex()

function getIndex(scheme: ClassificationScheme): CatalogIndex {
  switch (scheme) {
    case 'ics':
      return ICS_INDEX
    case 'ccs':
      return CCS_INDEX
    default:
      return assertNeverScheme(scheme)
  }
}

export function getClassificationMajors(scheme: ClassificationScheme): readonly ClassificationMajor[] {
  return getIndex(scheme).majors
}

export function getCatalogTotalCount(scheme: ClassificationScheme): number {
  return getIndex(scheme).entries.length
}

export function findClassificationEntry(scheme: ClassificationScheme, code: string): ClassificationEntry | undefined {
  const trimmed = code.trim()
  if (!trimmed) return undefined
  return getIndex(scheme).byCode.get(trimmed)
}

export function findClassificationByNormalized(scheme: ClassificationScheme, code: string): ClassificationEntry | undefined {
  const direct = findClassificationEntry(scheme, code)
  if (direct) return direct
  if (scheme === 'ccs') {
    const normalized = normalizeCcsCode(code)
    if (normalized) return getIndex(scheme).byCode.get(normalized)
  }
  return undefined
}

export function getClassificationTree(scheme: ClassificationScheme): readonly ClassificationTreeNode[] {
  return getIndex(scheme).tree
}

export function findClassificationPath(scheme: ClassificationScheme, code: string): readonly ClassificationTreeNode[] {
  const trimmed = code.trim()
  if (!trimmed) return []
  const index = getIndex(scheme)
  const direct = index.pathByCode.get(trimmed)
  if (direct) return direct
  if (scheme === 'ccs') {
    const normalized = normalizeCcsCode(trimmed)
    if (normalized) {
      return index.pathByCode.get(normalized) ?? []
    }
  }
  return []
}

export interface SearchClassificationOptions {
  query?: string
  majorCode?: string
  selectedCode?: string
  limit?: number
}

export interface SearchClassificationResult {
  items: ClassificationEntry[]
  totalMatched: number
}

export function searchClassifications(
  scheme: ClassificationScheme,
  options: SearchClassificationOptions = {},
): SearchClassificationResult {
  const index = getIndex(scheme)
  const limit = Math.max(1, options.limit ?? 80)
  const majorFilter = options.majorCode?.trim() || ''
  const rawQuery = (options.query ?? '').trim().toLowerCase()
  const compactQuery = rawQuery.replace(/\s+/g, '')
  const selectedCode = options.selectedCode?.trim() || ''

  const matched: Array<{ indexed: IndexedEntry; rank: number }> = []
  for (const indexed of index.entries) {
    if (majorFilter && indexed.entry.majorCode !== majorFilter) continue
    if (!rawQuery) {
      matched.push({ indexed, rank: 5 })
      continue
    }

    let rank = -1
    if (indexed.codeLower === rawQuery || (compactQuery && indexed.codeCompact === compactQuery)) {
      rank = 0
    } else if (
      indexed.codeLower.startsWith(rawQuery)
      || (compactQuery && indexed.codeCompact.startsWith(compactQuery))
    ) {
      rank = 1
    } else if (indexed.nameLower.startsWith(rawQuery)) {
      rank = 2
    } else if (indexed.codeLower.includes(rawQuery) || indexed.nameLower.includes(rawQuery)) {
      rank = 3
    } else if (indexed.parentLower.includes(rawQuery) || indexed.majorLower.includes(rawQuery)) {
      rank = 4
    }

    if (rank >= 0) {
      matched.push({ indexed, rank })
    }
  }

  if (rawQuery) {
    matched.sort((a, b) => a.rank - b.rank || a.indexed.order - b.indexed.order)
  }

  const items = matched.slice(0, limit).map((m) => m.indexed.entry)
  if (!rawQuery && selectedCode) {
    const selectedEntry = findClassificationEntry(scheme, selectedCode)
    if (
      selectedEntry
      && (!majorFilter || selectedEntry.majorCode === majorFilter)
      && !items.some((item) => item.code === selectedEntry.code)
    ) {
      items.unshift(selectedEntry)
      if (items.length > limit) items.pop()
    }
  }

  return {
    items,
    totalMatched: matched.length,
  }
}
