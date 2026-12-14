import { describe, expect, it } from 'vitest'
import { pmToIr, resolve, type PMJsonNode } from '@ses/shared'
import { buildDocx } from '../docx'
import { buildXml46687Package } from '../xml46687Package'
import { applyDocumentOperations } from './apply'
import { parseDocumentOperations } from './operations'
import { readNode } from './readNode'
import {
  cell, chapter, clone, deepFreeze, doc, node, para, richDocument, row, seqIds, simpleTable, table, text,
} from './testFixtures'
import type {
  ApplyDocumentOperationsOptions, ApplyDocumentOperationsSuccess, DocumentOperationIssue,
} from './types'

function ok(
  source: PMJsonNode,
  operations: unknown,
  options: ApplyDocumentOperationsOptions = {},
): ApplyDocumentOperationsSuccess {
  const result = applyDocumentOperations(deepFreeze(clone(source)), operations, {
    generateId: seqIds(),
    ...options,
  })
  if (!result.ok) throw new Error(JSON.stringify(result.issues, null, 2))
  return result
}

function failure(
  source: PMJsonNode,
  operations: unknown,
  options: ApplyDocumentOperationsOptions = {},
): DocumentOperationIssue[] {
  const result = applyDocumentOperations(deepFreeze(clone(source)), operations, {
    generateId: seqIds(),
    ...options,
  })
  if (result.ok) throw new Error('预期失败，实际成功')
  return result.issues
}

function byId(pm: PMJsonNode, id: string): PMJsonNode | undefined {
  if (pm.attrs?.nodeId === id) return pm
  for (const child of pm.content ?? []) {
    const found = byId(child, id)
    if (found) return found
  }
  return undefined
}

function textOf(pm: PMJsonNode | undefined): string {
  if (!pm) return ''
  if (pm.text) return pm.text
  if (pm.type === 'formulaInline') return typeof pm.attrs?.latex === 'string' ? pm.attrs.latex : ''
  return (pm.content ?? []).map(textOf).join('')
}

function makeStyledMergedDoc(): PMJsonNode {
  const styledTable = table(
    'tab-main',
    '核心性能表',
    [
      row(
        'r-head',
        cell('tableHeader', 'h-1', '分类', { colspan: 2, colwidth: [110, 140], backgroundColor: '#eee' }),
        cell('tableHeader', 'h-3', '限值', { colwidth: [200] }),
      ),
      row(
        'r-1',
        cell('tableCell', 'c-1-0', '指标A', { rowspan: 2, colwidth: [110], verticalAlign: 'bottom' }),
        cell('tableCell', 'c-1-1', '常温', { colwidth: [140], backgroundColor: '#f5f5f5' }),
        cell('tableCell', 'c-1-2', '10', { colwidth: [200], textAlign: 'right' }),
      ),
      row(
        'r-2',
        cell('tableCell', 'c-2-1', '高温', { colwidth: [140] }),
        cell('tableCell', 'c-2-2', '12', { colwidth: [200] }),
      ),
      row(
        'r-3',
        cell('tableCell', 'c-3-0', '寿命', { colwidth: [110] }),
        cell('tableCell', 'c-3-1', '低温', { colwidth: [140] }),
        cell('tableCell', 'c-3-2', '8', { colwidth: [200] }),
      ),
    ],
    {
      attrs: {
        orientation: 'landscape',
        columns: [{ width: 25, widthUnit: '%' }, { width: 35, widthUnit: '%' }, { width: 40, widthUnit: '%' }],
        unit: 'h',
      },
      notes: [['n-0', '原有表注。']],
    },
  )
  return doc(chapter('ch-1', '范围', para('p-1', text('正文内容。'))), chapter('ch-2', '要求', styledTable))
}

describe('parseDocumentOperations: patch_table 结构校验', () => {
  it('校验必填字段、未知字段、无效 action 及批量缺失', () => {
    const emptyPatches = parseDocumentOperations([{ op: 'patch_table', nodeId: 't1', patches: [] }])
    expect(emptyPatches.ok).toBe(false)
    if (!emptyPatches.ok) expect(emptyPatches.issues[0]?.code).toBe('empty-value')

    const bad = parseDocumentOperations([
      {
        op: 'patch_table',
        nodeId: 't1',
        extraField: true,
        patches: [
          { action: 'bogus' },
          { action: 'set_cell', row: 0, col: '1', content: 'x', extra: 1 },
          { action: 'insert_row', at: 'end', cells: [] },
          { action: 'set_caption' },
          { action: 'set_unit', unit: 123 },
          { action: 'delete_footnote', footnoteId: 'fn-1', removeRefs: 'yes' },
        ],
      },
    ])
    expect(bad.ok).toBe(false)
    if (!bad.ok) {
      expect(bad.issues.map(i => [i.path, i.code])).toEqual([
        ['operations[0].extraField', 'unknown-field'],
        ['operations[0].patches[0].action', 'invalid-value'],
        ['operations[0].patches[1].extra', 'unknown-field'],
        ['operations[0].patches[1].col', 'invalid-type'],
        ['operations[0].patches[2].cells', 'empty-value'],
        ['operations[0].patches[3].caption', 'missing-field'],
        ['operations[0].patches[4].unit', 'invalid-type'],
        ['operations[0].patches[5].removeRefs', 'invalid-type'],
      ])
    }
  })

  it('合法的 11 种补丁动作都能解析通过', () => {
    const parsed = parseDocumentOperations([
      {
        op: 'patch_table',
        nodeId: 'tab-1',
        patches: [
          { action: 'set_cell', row: 0, col: 0, content: 'A' },
          { action: 'insert_row', at: 'end', cells: ['x', 'y'], header: false },
          { action: 'delete_row', row: 1 },
          { action: 'add_note', content: '注', at: 0 },
          { action: 'update_note', index: 0, content: '新注' },
          { action: 'delete_note', index: 0 },
          { action: 'add_footnote', id: 'fn-1', content: '脚注' },
          { action: 'update_footnote', footnoteId: 'fn-1', content: '新脚注' },
          { action: 'delete_footnote', footnoteId: 'fn-1', removeRefs: true },
          { action: 'set_caption', caption: '表题', captionEn: null },
          { action: 'set_unit', unit: null },
        ],
      },
    ])
    expect(parsed.ok).toBe(true)
  })
})

describe('readNode: tableLayout 只读摘要', () => {
  it('返回 0-based 行列坐标、合并覆盖关系、表注与表脚注（含引用计数与标签），且不破坏 replaceability', () => {
    const rich = richDocument()
    const outlined = readNode(rich, 'tbl-styled')
    expect(outlined.ok).toBe(true)
    if (!outlined.ok) return
    expect(outlined.node.replaceable).toBe(false)
    expect(outlined.node.tableLayout).toEqual({
      rowCount: 2,
      colCount: 2,
      headerRowCount: 1,
      rows: [
        {
          row: 0,
          cells: [
            { col: 0, colspan: 1, rowspan: 1, header: true, text: '项目' },
            { col: 1, colspan: 1, rowspan: 1, header: true, text: '值' },
          ],
        },
        {
          row: 1,
          cells: [
            { col: 0, colspan: 1, rowspan: 1, header: false, text: '甲' },
            { col: 1, colspan: 1, rowspan: 1, header: false, text: '乙' },
          ],
        },
      ],
      notes: [],
      footnotes: [],
    })

    const merged = makeStyledMergedDoc()
    const mergedRead = readNode(merged, 'tab-main')
    expect(mergedRead.ok).toBe(true)
    if (!mergedRead.ok) return
    expect(mergedRead.node.tableLayout).toMatchObject({
      rowCount: 4,
      colCount: 3,
      headerRowCount: 1,
      rows: [
        {
          row: 0,
          cells: [
            { col: 0, colspan: 2, rowspan: 1, header: true, text: '分类' },
            { col: 1, coveredBy: { row: 0, col: 0 } },
            { col: 2, colspan: 1, rowspan: 1, header: true, text: '限值' },
          ],
        },
        {
          row: 1,
          cells: [
            { col: 0, colspan: 1, rowspan: 2, header: false, text: '指标A' },
            { col: 1, colspan: 1, rowspan: 1, header: false, text: '常温' },
            { col: 2, colspan: 1, rowspan: 1, header: false, text: '10' },
          ],
        },
        {
          row: 2,
          cells: [
            { col: 0, coveredBy: { row: 1, col: 0 } },
            { col: 1, colspan: 1, rowspan: 1, header: false, text: '高温' },
            { col: 2, colspan: 1, rowspan: 1, header: false, text: '12' },
          ],
        },
        {
          row: 3,
          cells: [
            { col: 0, colspan: 1, rowspan: 1, header: false, text: '寿命' },
            { col: 1, colspan: 1, rowspan: 1, header: false, text: '低温' },
            { col: 2, colspan: 1, rowspan: 1, header: false, text: '8' },
          ],
        },
      ],
      notes: [{ index: 0, id: 'n-0', text: '原有表注。' }],
      footnotes: [],
    })
  })
})

describe('patch_table 执行与属性保留', () => {
  it('set_cell 修改单元格内容（含富文本/公式/列项）并完整保留 colwidth、columns、单元格样式、colspan/rowspan 与 orientation', async () => {
    const source = makeStyledMergedDoc()
    const res = ok(source, [
      {
        op: 'patch_table',
        nodeId: 'tab-main',
        patches: [
          {
            action: 'set_cell',
            row: 1,
            col: 2,
            content: [
              { text: '≥ ' },
              { text: '', formula: { latex: 'x \\ge 20' } },
            ],
          },
          {
            action: 'set_cell',
            row: 2,
            col: 1,
            content: [
              { kind: 'paragraph', content: '段一' },
              { kind: 'list', listType: 'alpha', items: ['分项a', '分项b'] },
            ],
          },
        ],
      },
    ])

    expect(res.operations).toEqual([
      { index: 0, op: 'patch_table', inserted: [], removed: [], moved: [], patched: ['tab-main'] },
    ])

    const patchedTable = byId(res.doc, 'tab-main')!
    expect(patchedTable.attrs?.orientation).toBe('landscape')
    expect(patchedTable.attrs?.columns).toEqual([
      { width: 25, widthUnit: '%' },
      { width: 35, widthUnit: '%' },
      { width: 40, widthUnit: '%' },
    ])
    // 未改动的格及自身 attrs 完整保留
    expect(byId(patchedTable, 'c-1-0')?.attrs).toMatchObject({ rowspan: 2, verticalAlign: 'bottom', colwidth: [110] })
    expect(byId(patchedTable, 'c-1-1')?.attrs).toMatchObject({ backgroundColor: '#f5f5f5', colwidth: [140] })
    expect(byId(patchedTable, 'c-1-2')?.attrs).toMatchObject({ textAlign: 'right', colwidth: [200] })
    expect(textOf(byId(patchedTable, 'c-1-2'))).toBe('≥ x \\ge 20')
    expect(byId(patchedTable, 'c-2-1')?.content?.map(b => b.type)).toEqual(['stdParagraph', 'stdList'])

    // XML46687 导出可无损保留样式与扩展属性；标准局部更新表支持 DOCX 导出
    const xmlPkg = await buildXml46687Package({
      pmDoc: res.doc,
      documentMeta: { titleCn: '测试标准', standardType: 'national', standardNo: 'GB/T 1—2026' },
    })
    expect(xmlPkg.problems.filter(p => p.severity === 'error')).toEqual([])
    expect(xmlPkg.xml).toContain('<table-wrap id="tab_1" orientation="landscape">')
    expect(xmlPkg.xml).toContain('<title>核心性能表</title>')

    const plainTableDoc = doc(chapter('ch-1', '要求', simpleTable('t-plain', '普通表')))
    const plainPatched = ok(plainTableDoc, [
      { op: 'patch_table', nodeId: 't-plain', patches: [{ action: 'set_cell', row: 1, col: 1, content: '0.2' }] },
    ])
    expect((await buildDocx({ pmDoc: plainPatched.doc })).bytes.byteLength).toBeGreaterThan(0)
  })

  it('insert_row 与 delete_row 继承列宽并维护 headerRowCount', () => {
    const source = makeStyledMergedDoc()
    const inserted = ok(source, [
      {
        op: 'patch_table',
        nodeId: 'tab-main',
        patches: [
          { action: 'insert_row', at: 0, header: true, cells: ['总分类', { content: '指标类型', colspan: 2 }] },
          { action: 'insert_row', at: 'end', cells: ['湿度', '标准', '95%'] },
          { action: 'delete_row', row: 4 },
        ],
      },
    ])

    const read = readNode(inserted.doc, 'tab-main')
    expect(read.ok).toBe(true)
    if (!read.ok) return
    expect(read.node.tableLayout?.headerRowCount).toBe(2)
    expect(read.node.tableLayout?.rowCount).toBe(5)
    expect(read.node.tableLayout?.rows[0]?.cells[0]).toMatchObject({ header: true, text: '总分类', colspan: 1 })
    expect(read.node.tableLayout?.rows[0]?.cells[1]).toMatchObject({ header: true, text: '指标类型', colspan: 2 })
    expect(read.node.tableLayout?.rows[4]?.cells.map(c => ('text' in c ? c.text : ''))).toEqual(['湿度', '标准', '95%'])

    const gridRows = byId(inserted.doc, 'tab-main')!.content!.find(c => c.type === 'table')!.content!
    // 继承对应列的 colwidth
    expect(gridRows[0]!.content![0]!.attrs?.colwidth).toEqual([110])
    expect(gridRows[0]!.content![1]!.attrs?.colwidth).toEqual([140, 200])
    expect(gridRows[4]!.content!.map(c => c.attrs?.colwidth)).toEqual([[110], [140], [200]])

    // delete_row 删掉第 0 行（表头之一）应使 headerRowCount 减 1
    const deletedHeader = ok(inserted.doc, [
      { op: 'patch_table', nodeId: 'tab-main', patches: [{ action: 'delete_row', row: 0 }] },
    ])
    const readAfterDel = readNode(deletedHeader.doc, 'tab-main')
    expect(readAfterDel.ok && readAfterDel.node.tableLayout?.headerRowCount).toBe(1)
  })

  it('表注的 add_note / update_note / delete_note（含行内公式、空表注行清理与旧 tableFootnote 升格）', () => {
    const base = doc(
      chapter(
        'ch-1',
        '要求',
        table(
          't-note',
          '注测试',
          [row('r1', cell('tableHeader', 'h1', '列1')), row('r2', cell('tableCell', 'c1', '值1'))],
          {},
        ),
      ),
    )

    // 新增两条表注（其中第一条带行内公式）→ 修改第 0 条 → 删除全部表注（清理 tableNoteRow）
    const added = ok(base, [
      {
        op: 'patch_table',
        nodeId: 't-note',
        patches: [
          { action: 'add_note', content: [{ text: '系数 ' }, { text: '', formula: { latex: '\\alpha' } }] },
          { action: 'add_note', at: 0, content: '前置表注' },
          { action: 'update_note', index: 0, content: '已更新前置表注' },
        ],
      },
    ])
    const r1 = readNode(added.doc, 't-note')
    expect(r1.ok && r1.node.tableLayout?.notes.map(n => n.text)).toEqual([
      '已更新前置表注',
      '系数 \\alpha',
    ])

    const cleared = ok(added.doc, [
      {
        op: 'patch_table',
        nodeId: 't-note',
        patches: [{ action: 'delete_note', index: 1 }, { action: 'delete_note', index: 0 }],
      },
    ])
    const tbl = byId(cleared.doc, 't-note')!
    expect(tbl.content!.some(c => c.type === 'tableNoteRow')).toBe(false)

    // 兼容旧 tableFootnote 节点：更新、在 index 0 前插入（保留原 id 并升格）及删除
    const withLegacy = clone(base)
    byId(withLegacy, 't-note')!.content!.push(node('tableFootnote', { nodeId: 'legacy-note-id' }, [text('旧格式表注')]))
    const updatedLegacy = ok(withLegacy, [
      { op: 'patch_table', nodeId: 't-note', patches: [{ action: 'update_note', index: 0, content: '改旧表注' }] },
    ])
    expect(textOf(byId(updatedLegacy.doc, 't-note')!.content!.find(c => c.type === 'tableFootnote'))).toBe('改旧表注')

    const promotedLegacy = ok(updatedLegacy.doc, [
      { op: 'patch_table', nodeId: 't-note', patches: [{ action: 'add_note', at: 0, content: '第一条' }] },
    ])
    const promotedRow = byId(promotedLegacy.doc, 't-note')!.content!.find(c => c.type === 'tableNoteRow')!
    expect(promotedRow.content?.map(n => n.attrs?.nodeId)[1]).toBe('legacy-note-id')
    expect(byId(promotedLegacy.doc, 't-note')!.content!.some(c => c.type === 'tableFootnote')).toBe(false)

    const deleteLegacy = ok(withLegacy, [
      { op: 'patch_table', nodeId: 't-note', patches: [{ action: 'delete_note', index: 0 }] },
    ])
    expect(byId(deleteLegacy.doc, 't-note')!.content!.some(c => c.type === 'tableFootnote')).toBe(false)
  })

  it('表脚注的 add_footnote / update_footnote / delete_footnote、同批引用与出现顺序重排', async () => {
    const source = doc(chapter('ch-1', '要求', simpleTable('t-fn', '脚注表')))

    // 1. 同批新增两个表脚注（一个自动生成 id，一个显式 id），并先在格子引用 fn-b、后引用自动 id
    const step1 = ok(source, [
      {
        op: 'patch_table',
        nodeId: 't-fn',
        patches: [
          { action: 'add_footnote', content: '后被引用的自动脚注' },
          { action: 'add_footnote', id: 'fn-b', content: '先被引用的显式脚注' },
          {
            action: 'set_cell',
            row: 0,
            col: 1,
            content: [{ text: '指标', marks: [{ type: 'tableFootnoteRef', targetId: 'fn-b' }] }],
          },
        ],
      },
    ])
    const autoFnId = step1.operations[0]!.addedFootnoteIds?.[0]
    expect(autoFnId).toBeTruthy()
    expect(step1.operations[0]!.addedFootnoteIds).toEqual([autoFnId, 'fn-b'])

    // 再引用 autoFnId（出现在 row 1 col 0，位于 row 0 col 1 之后），验证重排结果与 update_footnote / readNode
    const step2 = ok(step1.doc, [
      {
        op: 'patch_table',
        nodeId: 't-fn',
        patches: [
          {
            action: 'set_cell',
            row: 1,
            col: 0,
            content: [{ text: '精度', marks: [{ type: 'tableFootnoteRef', targetId: autoFnId }] }],
          },
          { action: 'update_footnote', footnoteId: 'fn-b', content: '更新后的显式脚注' },
        ],
      },
    ])
    const fnLayout = readNode(step2.doc, 't-fn')
    expect(fnLayout.ok).toBe(true)
    if (fnLayout.ok) {
      // 按表中出现顺序列出：fn-b 先于 autoFnId
      expect(fnLayout.node.tableLayout?.footnotes).toEqual([
        { footnoteId: 'fn-b', label: 'a', refCount: 1, text: '更新后的显式脚注' },
        { footnoteId: autoFnId, label: 'b', refCount: 1, text: '后被引用的自动脚注' },
      ])
    }

    // 2. delete_footnote 不带 removeRefs 拒绝
    const inUseIssues = failure(step2.doc, [
      { op: 'patch_table', nodeId: 't-fn', patches: [{ action: 'delete_footnote', footnoteId: 'fn-b' }] },
    ])
    expect(inUseIssues[0]?.code).toBe('footnote-in-use')

    // 3. 带 removeRefs: true 删除全部表脚注，自动清理引用标记和空 tableFootnoteRow，并可正常导出
    const cleared = ok(step2.doc, [
      {
        op: 'patch_table',
        nodeId: 't-fn',
        patches: [
          { action: 'delete_footnote', footnoteId: 'fn-b', removeRefs: true },
          { action: 'delete_footnote', footnoteId: autoFnId!, removeRefs: true },
        ],
      },
    ])
    const clearedTable = byId(cleared.doc, 't-fn')!
    expect(clearedTable.content!.some(c => c.type === 'tableFootnoteRow')).toBe(false)
    expect(JSON.stringify(clearedTable)).not.toContain('tableFootnoteRef')
    expect((await buildDocx({ pmDoc: cleared.doc })).bytes.byteLength).toBeGreaterThan(0)
    expect(resolve(pmToIr(cleared.doc).doc).problems).toEqual([])
  })

  it('set_caption 与 set_unit 更新中英文表题（含保留自身 nodeId 与清除英文题）及单位', () => {
    const source = doc(
      chapter(
        'ch-1',
        '要求',
        table('t-cap', '原标题', [row('r1', cell('tableCell', 'c1', '内容'))], {
          captionEn: 'Old Caption',
          attrs: { unit: 'mm', headerRowCount: 0 },
        }),
      ),
    )
    byId(source, 't-cap')!.content![0]!.attrs = { nodeId: 'cap-id-1' }

    const updated = ok(source, [
      {
        op: 'patch_table',
        nodeId: 't-cap',
        patches: [
          { action: 'set_caption', caption: '新中文表题', captionEn: 'New English Caption' },
          { action: 'set_unit', unit: 'cm' },
        ],
      },
    ])
    const tbl1 = byId(updated.doc, 't-cap')!
    expect(tbl1.content![0]!.attrs?.nodeId).toBe('cap-id-1')
    expect(textOf(tbl1.content![0])).toBe('新中文表题')
    expect(textOf(tbl1.content![1])).toBe('New English Caption')
    expect(tbl1.attrs?.unit).toBe('cm')

    // 清除英文表题和单位
    const cleared = ok(updated.doc, [
      {
        op: 'patch_table',
        nodeId: 't-cap',
        patches: [
          { action: 'set_caption', captionEn: null },
          { action: 'set_unit', unit: null },
        ],
      },
    ])
    const tbl2 = byId(cleared.doc, 't-cap')!
    expect(tbl2.content!.some(c => c.type === 'tableCaptionEn')).toBe(false)
    expect(tbl2.attrs?.unit).toBeNull()
  })
})

describe('patch_table 错误处理与整批原子性', () => {
  it('覆盖全部引擎错误码并保持失败时原文档零改动', () => {
    const source = makeStyledMergedDoc()
    const snapshot = JSON.stringify(source)

    expect(failure(source, [{ op: 'patch_table', nodeId: 'p-1', patches: [{ action: 'set_unit', unit: 'm' }] }])[0]?.code)
      .toBe('not-a-table')

    expect(failure(source, [{ op: 'patch_table', nodeId: 'tab-main', patches: [{ action: 'set_cell', row: 9, col: 0, content: 'x' }] }])[0]?.code)
      .toBe('row-out-of-range')

    expect(failure(source, [{ op: 'patch_table', nodeId: 'tab-main', patches: [{ action: 'set_cell', row: 0, col: 5, content: 'x' }] }])[0]?.code)
      .toBe('col-out-of-range')

    // 合并覆盖格 (0, 1) 与 (2, 0)
    expect(failure(source, [{ op: 'patch_table', nodeId: 'tab-main', patches: [{ action: 'set_cell', row: 0, col: 1, content: 'x' }] }])[0]?.code)
      .toBe('merged-cell-covered')
    expect(failure(source, [{ op: 'patch_table', nodeId: 'tab-main', patches: [{ action: 'set_cell', row: 2, col: 0, content: 'x' }] }])[0]?.code)
      .toBe('merged-cell-covered')

    // insert_row 穿过跨行合并 (row 2) / 列数不对 / rowspan > 1
    expect(failure(source, [{ op: 'patch_table', nodeId: 'tab-main', patches: [{ action: 'insert_row', at: 2, cells: ['a', 'b', 'c'] }] }])[0]?.code)
      .toBe('span-conflict')
    expect(failure(source, [{ op: 'patch_table', nodeId: 'tab-main', patches: [{ action: 'insert_row', at: 'end', cells: ['a', 'b'] }] }])[0]?.code)
      .toBe('span-conflict')
    expect(failure(source, [{ op: 'patch_table', nodeId: 'tab-main', patches: [{ action: 'insert_row', at: 'end', cells: [{ content: 'a', rowspan: 2 }, 'b', 'c'] }] }])[0]?.code)
      .toBe('span-conflict')

    // delete_row 遇到跨行起格 (1)、覆盖格 (2)、或只剩最后 1 行
    expect(failure(source, [{ op: 'patch_table', nodeId: 'tab-main', patches: [{ action: 'delete_row', row: 1 }] }])[0]?.code)
      .toBe('span-conflict')
    expect(failure(source, [{ op: 'patch_table', nodeId: 'tab-main', patches: [{ action: 'delete_row', row: 2 }] }])[0]?.code)
      .toBe('span-conflict')
    const oneRowDoc = doc(chapter('c1', '章', table('t-one', '单行表', [row('r1', cell('tableCell', 'c1', '唯一行'))], { attrs: { headerRowCount: 0 } })))
    expect(failure(oneRowDoc, [{ op: 'patch_table', nodeId: 't-one', patches: [{ action: 'delete_row', row: 0 }] }])[0]?.code)
      .toBe('invalid-table-state')

    // 表头连续性检查：即使没有显式 headerRowCount（按顶行 tableHeader 推算）也不能插非表头到顶部或插表头到表体中
    const inferredHeaderDoc = clone(source)
    delete byId(inferredHeaderDoc, 'tab-main')!.attrs!.headerRowCount
    expect(failure(inferredHeaderDoc, [{ op: 'patch_table', nodeId: 'tab-main', patches: [{ action: 'insert_row', at: 0, header: false, cells: ['a', 'b', 'c'] }] }])[0]?.code)
      .toBe('invalid-table-state')
    expect(failure(inferredHeaderDoc, [{ op: 'patch_table', nodeId: 'tab-main', patches: [{ action: 'insert_row', at: 'end', header: true, cells: ['a', 'b', 'c'] }] }])[0]?.code)
      .toBe('invalid-table-state')

    // 表注/表脚注不存在 & add_footnote id 冲突 / 保留字 & 脚注禁止引用未支持内容 & add_note/set_caption 禁止建 tableFootnoteRef
    expect(failure(source, [{ op: 'patch_table', nodeId: 'tab-main', patches: [{ action: 'delete_note', index: 5 }] }])[0]?.code)
      .toBe('note-not-found')
    expect(failure(source, [{ op: 'patch_table', nodeId: 'tab-main', patches: [{ action: 'update_footnote', footnoteId: 'missing', content: 'x' }] }])[0]?.code)
      .toBe('footnote-not-found')
    expect(failure(source, [{ op: 'patch_table', nodeId: 'tab-main', patches: [{ action: 'add_footnote', id: 'body', content: 'x' }] }])[0]?.code)
      .toBe('invalid-id')
    expect(failure(source, [{ op: 'patch_table', nodeId: 'tab-main', patches: [{ action: 'add_footnote', id: 'p-1', content: 'x' }] }])[0]?.code)
      .toBe('id-conflict')
    expect(failure(source, [{ op: 'patch_table', nodeId: 'tab-main', patches: [
      { action: 'add_footnote', id: 'dup-fn', content: '一' },
      { action: 'add_footnote', id: 'dup-fn', content: '二' },
    ] }])[0]?.code).toBe('duplicate-id')
    expect(failure(source, [{ op: 'patch_table', nodeId: 'tab-main', patches: [{ action: 'add_footnote', content: [{ text: '坏', marks: [{ type: 'strike' }] }] }] }])[0]?.code)
      .toBe('inline-projection')

    const withFn = ok(source, [{ op: 'patch_table', nodeId: 'tab-main', patches: [{ action: 'add_footnote', id: 'fn-x', content: '脚注' }] }]).doc
    expect(failure(withFn, [{ op: 'patch_table', nodeId: 'tab-main', patches: [{ action: 'add_note', content: [{ text: '注', marks: [{ type: 'tableFootnoteRef', targetId: 'fn-x' }] }] }] }])[0]?.code)
      .toBe('unsupported-field')
    expect(failure(withFn, [{ op: 'patch_table', nodeId: 'tab-main', patches: [{ action: 'set_caption', caption: [{ text: '题', marks: [{ type: 'tableFootnoteRef', targetId: 'fn-x' }] }] }] }])[0]?.code)
      .toBe('unsupported-field')

    // 坏 KaTeX LaTeX 拦截
    const katexIssue = failure(source, [{ op: 'patch_table', nodeId: 'tab-main', patches: [{ action: 'set_cell', row: 1, col: 1, content: [{ text: '', formula: { latex: '\\frac{1' } }] }] }])[0]
    expect(katexIssue?.code).toBe('invalid-value')
    expect(katexIssue?.reason).toContain('KaTeX')

    // 批内前一个补丁合法、后一个失败时整体回滚，不修改原文档
    expect(failure(source, [
      { op: 'patch_table', nodeId: 'tab-main', patches: [{ action: 'set_unit', unit: 'kg' }, { action: 'delete_note', index: 9 }] },
    ])[0]?.code).toBe('note-not-found')
    expect(JSON.stringify(source)).toBe(snapshot)
  })
})
