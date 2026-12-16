import { computeOrderedListMarkers, resolve } from '../ir/resolve'
import { pmToIrWithSource, type PMJsonNode, type PmSourceDetails, type TextSection } from '../ir/pmToIr'
import { orderedTermTail } from '../ir/termTailOrder'
import type { IRChapterChild, IRDoc, IRInline, IRLegend, ResolveResult } from '../ir/types'

export function renderPmText(pmDoc: PMJsonNode): string {
  const { doc, source } = pmToIrWithSource(pmDoc)
  return renderText(resolve(doc), source)
}

function standardSections({ meta, front, body, appendices, bibliography, bibliographyTitle, index }: IRDoc): TextSection[] {
  const sections: TextSection[] = [
    { kind: 'metadata', meta },
    { kind: 'foreword', children: front.foreword },
    { kind: 'introduction', children: [...front.introduction, ...front.introductionClauses ?? []] },
    ...body, ...appendices,
    { kind: 'bibliography', title: bibliographyTitle, entries: bibliography },
  ]
  if (index) sections.push({ kind: 'index', index })
  return sections
}

/** 用于逐行版本比较。编号取自 Resolver，不输出内部 ID 或资源数据。 */
export function renderText({ doc, labels }: ResolveResult, source?: PmSourceDetails): string {
  const label = (id: string) => labels[id]?.label ?? '?'

  const markers = computeOrderedListMarkers(doc)
  const sections = source?.sections ?? standardSections(doc)
  const standalone = sections.filter(section => section.kind === 'blocks')
  if (standalone.length) {
    // 独立块只需列项标记，不让它们改变正文的章节、图表、交叉引用等编号。
    const body = standalone.map(({ children }) => ({
      kind: 'chapter' as const, id: '', secType: 'general' as const, title: [], children,
    }))
    Object.assign(markers, computeOrderedListMarkers({ ...doc, body, front: { foreword: [], introduction: [] }, appendices: [] }))
  }
  const prefix = (id: string) => labels[id] ? labels[id].label + ' ' : ''

  function sourceInlines(runs: IRInline[]): IRInline[] {
    return source?.inlines.get(runs) ?? runs
  }

  function text(runs: IRInline[] = []): string {
    runs = sourceInlines(runs)
    const parts: string[] = []
    for (let i = 0; i < runs.length; i++) {
      const run = runs[i]!
      const ref = reference(run)
      const target = ref && labels[ref.targetId]?.refText
      if (!ref || !target) {
        parts.push(single(run))
        continue
      }
      // 与编辑器一致，先拼接仅格式不同的相邻引用文本。
      const attrs = source?.referenceAttrs.get(ref)
      let display = run.text
      while (i + 1 < runs.length) {
        const next = reference(runs[i + 1]!)
        if (!next || next.targetId !== ref.targetId || next.targetKind !== ref.targetKind) break
        const other = source?.referenceAttrs.get(next)
        if (attrs?.refText !== other?.refText || attrs?.refType !== other?.refType ||
          attrs?.targetId !== other?.targetId || attrs?.refId !== other?.refId) break
        display += runs[++i]!.text
      }
      const count = display.length / target.length
      if (!display) parts.push(target)
      else if (Number.isInteger(count) && display === target.repeat(count)) parts.push(display)
      else parts.push(display + '（' + target + '）')
    }
    return parts.join('')
  }

  function reference(run: IRInline) {
    if (run.formula || run.image || run.footnote || run.footnoteDefinition || run.footnoteRef || run.text === '\n') return
    return run.marks?.find(mark => mark.type === 'crossRef')
  }

  function single(run: IRInline): string {
    if (run.formula) {
      const latex = run.formula.latex ?? run.formula.mathml ?? run.text
      return latex ? `$${latex}$` : ''
    }
    if (run.image) {
      const { alt, size, resourceId } = run.image
      return '[' + ['行内图', alt, size && `size=${size}`, resourceId && `res=${resourceId}`].filter(Boolean).join(' ') + ']'
    }
    const note = run.footnote ?? run.footnoteDefinition
    if (note) return `[脚注：${text(note.content)}]`
    return run.footnoteRef?.refText ?? run.text
  }

  function legend(value?: IRLegend): string[] {
    if (!value) return []
    return [
      `[图例] ${text(value.title ?? source?.legendTitles.get(value))}`.trimEnd(),
      ...value.items.map(item => `  ${text(item.term)}：${text(item.definition)}`),
    ]
  }

  function children(nodes: IRChapterChild[], indent = ''): string[] {
    return (source?.children.get(nodes) ?? nodes).flatMap(block).map(line => indent + line)
  }

  // 列项、注和示例共用首段同行、后续块缩进的规则。
  function labeled(marker: string, nodes: IRChapterChild[]): string[] {
    const [first, ...rest] = source?.children.get(nodes) ?? nodes
    return first?.kind === 'paragraph'
      ? [marker + text(first.content), ...children(rest, '  ')]
      : [marker, ...children(nodes, '  ')]
  }

  function block(node: IRChapterChild): string[] {
    switch (node.kind) {
      case 'paragraph':
        return [text(node.content)].filter(Boolean)
      case 'clause':
        return [
          `${prefix(node.id)}${node.titled ? '' : '[无题条] '}${text(node.title)}`,
          ...children(node.children, '  '),
        ]
      case 'termEntry': {
        const lines = [`${prefix(node.id)}${text(node.term)}`]
        const termEn = text(node.termEn ?? source?.termNamesEn.get(node))
        const subject = text(node.subjectField ?? source?.subjectFields.get(node))
        if (termEn) lines.push('  ' + termEn)
        if (subject) lines.push(`  〈${subject}〉`)
        if (node.definition[0]) lines.push(...children([node.definition[0]], '  '))
        for (const item of source?.termTails.get(node) ?? orderedTermTail(node, 'pm').items) {
          if (item.kind === 'source') lines.push('  ' + text(item.value))
          else if (item.kind === 'languageSet') {
            for (const group of item.value.groups) {
              for (const term of group.terms) {
                lines.push('  ' + [text(term.content), ...term.descriptors.map(d => text(d.value))].join(' '))
              }
            }
          } else lines.push(...children([item.value], '  '))
        }
        return lines
      }
      case 'note':
      case 'example':
        return labeled(node.kind === 'note' ? '注：' : '示例：', node.content)
      case 'warning':
      case 'quote':
        return labeled(node.kind === 'warning' ? '警告：' : '引文：', node.content)
      case 'code':
        return node.text.split('\n')
      case 'list': {
        const list = source?.lists.get(node)
        return node.items.flatMap((item, i) => {
          const marker = list?.ordered ? `${list.start + i}. ` : list ? '• ' : (markers[item.id] ?? '—') + ' '
          return labeled(marker, item.content)
        })
      }
      case 'array':
      case 'table': {
        const rows = node.rows.map(row => {
          const cells = row.cells.map(cell => children(cell.content).join(''))
          return `  | ${cells.join(' | ')} |`
        })
        if (node.kind === 'array') return ['[数组]', ...rows]
        return [
          `[表] ${text(node.caption)}`.trimEnd(),
          ...(node.captionEn ? ['  ' + text(node.captionEn)] : []),
          ...rows,
          ...children(node.notes, '  '),
          ...(node.footnotes ?? []).map(note => '  脚注：' + text(note.content)),
        ]
      }
      case 'figureSet':
        return [...legend(node.legend), ...children(node.figures)]
      case 'figure':
        return [
          `[图] ${text(node.caption)}`,
          ...(node.captionEn ? ['  ' + text(node.captionEn)] : []),
          ...(node.descriptions ?? []).map(d => '  ' + text(d.content)),
          ...(node.groups ?? []).flatMap(g => g.descriptions.map(d => '  ' + text(d.content))),
          ...legend(node.legend).map(line => '  ' + line),
          ...children(node.notes, '  '),
          ...children(node.examples ?? [], '  '),
        ]
      case 'formulaGroup':
        return children(node.formulas)
      case 'formula': {
        const original = source?.formulas.get(node)
        const content = original?.content ?? node.sourceInlines
        const lines = ['[公式] ' + (content ? text(content) : node.latex)]
        const description = text(original?.description)
        if (description) lines.push('  ' + description)
        for (const note of node.notes ?? []) lines.push('  注：' + text(note.content))
        if (node.whereList.length && (!original?.description || original.hasWhereList)) {
          lines.push('  式中：')
          for (const item of node.whereList) lines.push(`    ${text(item.term)}——${text(item.definition)}`)
        }
        return lines
      }
      case 'defList':
        return ['[缩略语]', ...node.items.map(item => `  ${text(item.term)}：${text(item.definition)}`)]
      case 'normRefList':
        return node.entries.flatMap(entry => {
          // 仅条目末尾连续的脚注另起一行。中间脚注保留原位，避免合并两侧的引用。
          const fields = (entry.entryType === 'std' ? [entry.ref, entry.title] : [entry.content]).map(sourceInlines)
          const notes: string[] = []
          for (let i = fields.length - 1; i >= 0; i--) {
            const field = fields[i]!
            let end = field.length
            while (end && field[end - 1]!.footnote) notes.push('  ' + single(field[--end]!))
            if (end < field.length) fields[i] = field.slice(0, end)
            if (end) break
          }
          return [fields.map(text).filter(Boolean).join('　'), ...notes.reverse()]
        })
    }
  }

  function sectionLines(section: TextSection): string[] {
    switch (section.kind) {
      case 'blocks':
        return children(section.children)
      case 'metadata': {
        const { meta } = section
        const items = section.items ?? [
          ...(meta.titleParts ?? []).map(part => part.content),
          ...(meta.identifiers ?? []),
          ...(meta.publishers ?? []).map(org => org.name),
          ...(meta.copyrights ?? []).map(c => c.statement),
        ]
        return items.map(item => Array.isArray(item)
          ? text(item)
          : item.parts.map(part => text(part.content)).join('') || item.value
        ).filter((line): line is string => !!line)
      }
      case 'foreword':
      case 'introduction':
        return section.children.length
          ? [section.kind === 'foreword' ? '[前言]' : '[引言]', ...children(section.children, '  '), '']
          : []
      case 'chapter':
        return [`${label(section.id)} ${text(section.title)}`, ...children(section.children, '  '), '']
      case 'appendix': {
        const heading = label(section.id) + (section.normative ? '（规范性）' : '（资料性）')
        // 旧文档可能保存了自动编号或性质。仅保留标识中额外输入的内容。
        const custom = text(source?.appendixLabels.get(section)).trim()
          .replace(/^附录\s*[A-Z]+(?=\s|[（(]|$)\s*/, '')
          .replace(/^[（(](?:规范性|资料性)[）)]\s*/, '')
        return [custom ? heading + ' ' + custom : heading,
          text(section.title), ...children(section.children, '  '), '']
      }
      case 'bibliography': {
        if (!section.entries.length && !section.title) return []
        const lines = [`[${text(section.title) || '参考文献'}]`]
        for (const entry of section.entries) {
          const parts = source?.bibliographyParts.get(entry)
            ?? [entry.content, ...(entry.fields ?? []).map(field => field.value)]
          lines.push(`  ${label(entry.id)} ${parts.map(text).filter(Boolean).join(' ')}`)
        }
        return [...lines, '']
      }
      case 'index': {
        const lines = [`[${text(section.index.title) || '索引'}]`]
        for (const group of section.index.groups) {
          if (group.label) lines.push(text(group.label))
          for (const entry of group.entries) {
            lines.push('  ' + text(entry.term))
            for (const ref of entry.sourceReferences ?? []) lines.push('    ' + text(ref.content))
          }
        }
        return lines
      }
    }
  }
  return sections.flatMap(sectionLines).join('\n')
}
