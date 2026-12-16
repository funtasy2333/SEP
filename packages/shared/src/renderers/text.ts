import { computeOrderedListMarkers, resolve } from '../ir/resolve'
import { pmToIrWithSource, type PMJsonNode, type PmSourceDetails } from '../ir/pmToIr'
import { orderedTermTail } from '../ir/termTailOrder'
import type { IRChapterChild, IRInline, IRLegend, ResolveResult } from '../ir/types'

export function renderPmText(pmDoc: PMJsonNode): string {
  const { doc, source } = pmToIrWithSource(pmDoc)
  return renderText(resolve(doc), source)
}

/** 用于逐行版本比较。编号取自 Resolver，不输出内部 ID 或资源数据。 */
export function renderText({ doc, labels }: ResolveResult, source?: PmSourceDetails): string {
  const label = (id: string) => labels[id]?.label ?? '?'

  const markers = computeOrderedListMarkers(doc)

  function text(runs: IRInline[] = []): string {
    return runs.map(run => {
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
      const ref = run.marks?.find(mark => mark.type === 'crossRef')
      const target = ref && labels[ref.targetId]?.refText
      if (target && target !== run.text) return run.text ? `${run.text}（${target}）` : target
      return run.footnoteRef?.refText ?? run.text
    }).join('')
  }

  function legend(value?: IRLegend): string[] {
    if (!value) return []
    return [
      `[图例] ${text(value.title)}`.trimEnd(),
      ...value.items.map(item => `  ${text(item.term)}：${text(item.definition)}`),
    ]
  }

  function children(nodes: IRChapterChild[], indent = ''): string[] {
    return nodes.flatMap(block).map(line => indent + line)
  }

  // 列项、注和示例共用首段同行、后续块缩进的规则。
  function labeled(marker: string, nodes: IRChapterChild[]): string[] {
    const [first, ...rest] = nodes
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
          `${label(node.id)} ${node.titled ? '' : '[无题条] '}${text(node.title)}`,
          ...children(node.children, '  '),
        ]
      case 'termEntry': {
        const lines = [`${label(node.id)} ${text(node.term)}`]
        if (text(node.termEn)) lines.push('  ' + text(node.termEn))
        if (text(node.subjectField)) lines.push(`  〈${text(node.subjectField)}〉`)
        if (node.definition[0]) lines.push(...children([node.definition[0]], '  '))
        for (const item of orderedTermTail(node, 'pm').items) {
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
        const list = source?.lists.get(node.id)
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
          `[表] ${text(node.caption)}`,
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
          ...legend(node.legend).map(line => '  ' + line),
          ...children(node.notes, '  '),
          ...children(node.examples ?? [], '  '),
          ...(node.descriptions ?? []).map(d => '  ' + text(d.content)),
          ...(node.groups ?? []).flatMap(g => g.descriptions.map(d => '  ' + text(d.content))),
        ]
      case 'formulaGroup':
        return children(node.formulas)
      case 'formula': {
        const lines = ['[公式] ' + (node.sourceInlines ? text(node.sourceInlines) : node.latex)]
        const desc = source?.descriptions.get(node.id)
        if (desc && text(desc.content)) lines.push('  ' + text(desc.content))
        for (const note of node.notes ?? []) lines.push('  注：' + text(note.content))
        if (node.whereList.length && (!desc || desc.hasWhereList)) {
          lines.push('  式中：')
          for (const item of node.whereList) lines.push(`    ${text(item.term)}——${text(item.definition)}`)
        }
        return lines
      }
      case 'defList':
        return ['[缩略语]', ...node.items.map(item => `  ${text(item.term)}：${text(item.definition)}`)]
      case 'normRefList':
        return node.entries.flatMap(entry => {
          // 引用文件每条一行，脚注另起一行，以免混入文件名称。
          const fields = entry.entryType === 'std' ? [entry.ref, entry.title] : [entry.content]
          const line = fields.map(field => text(field.filter(run => !run.footnote))).filter(Boolean).join('　')
          return [line, ...fields.flat().filter(run => run.footnote).map(run => '  ' + text([run]))]
        })
    }
  }

  const { meta, front, index } = doc
  const lines = [
    ...(meta.titleParts ?? []).map(part => text(part.content)),
    ...(meta.identifiers ?? []).map(id => id.parts.map(part => text(part.content)).join('') || id.value),
    ...(meta.publishers ?? []).map(org => text(org.name)),
    ...(meta.copyrights ?? []).map(c => text(c.statement)),
  ].filter((line): line is string => !!line)

  function appendParagraphs(section: object | null) {
    for (const runs of source?.paragraphsAfter.get(section) ?? []) {
      const line = text(runs)
      if (line) lines.push(line)
    }
  }

  appendParagraphs(null)
  const intro = [...front.introduction, ...front.introductionClauses ?? []]
  if (front.foreword.length) lines.push('[前言]', ...children(front.foreword, '  '), '')
  appendParagraphs(front.foreword)
  if (intro.length) lines.push('[引言]', ...children(intro, '  '), '')
  appendParagraphs(front.introduction)
  for (const chapter of doc.body) {
    lines.push(`${label(chapter.id)} ${text(chapter.title)}`, ...children(chapter.children, '  '), '')
    appendParagraphs(chapter)
  }
  for (const appendix of doc.appendices) {
    lines.push(label(appendix.id) + (appendix.normative ? '（规范性）' : '（资料性）'),
      text(appendix.title), ...children(appendix.children, '  '), '')
    appendParagraphs(appendix)
  }
  if (doc.bibliography.length || doc.bibliographyTitle) {
    lines.push(`[${text(doc.bibliographyTitle) || '参考文献'}]`)
    for (const entry of doc.bibliography) {
      const fields = entry.fields?.map(field => text(field.value)) ?? []
      lines.push(`  ${label(entry.id)} ${[text(entry.content), ...fields].filter(Boolean).join(' ')}`)
    }
    lines.push('')
  }
  appendParagraphs(doc.bibliography)
  if (index) {
    lines.push(`[${text(index.title) || '索引'}]`)
    for (const group of index.groups) {
      if (group.label) lines.push(text(group.label))
      for (const entry of group.entries) {
        lines.push('  ' + text(entry.term))
        for (const ref of entry.sourceReferences ?? []) lines.push('    ' + text(ref.content))
      }
    }
    appendParagraphs(index)
  }
  return lines.join('\n')
}
