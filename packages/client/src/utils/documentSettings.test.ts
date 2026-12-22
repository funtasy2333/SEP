// @vitest-environment happy-dom
import { getSchema } from '@tiptap/core'
import { describe, expect, it } from 'vitest'
import { buildXml46687Package } from '@ses/io'
import {
  DocumentStage,
  StandardType,
  getBuiltinTemplate,
  getCoverDesignation,
  irMetaFromDocumentMeta,
  pmToIr,
  renderCoverHtml,
  type DocumentMeta,
  type PMJsonNode,
  type StandardTemplate,
} from '@ses/shared'
import { createEditorExtensions } from '../extensions/editorExtensions'
import { exportSemanticJson } from '../serializer'
import { prepareDocxInput } from '../serializer/docxExporter'
import {
  applyTemplateToSettingsDraft,
  cloneDocumentSettingsDraft,
  documentMetaFromSettingsDraft,
  documentSettingsDraftFromDocument,
  sameCoverLayout,
  sameDocumentSettingsDraft,
  synchronizeCoverMetadata,
} from './documentSettings'

const schema = getSchema(createEditorExtensions())

function legacyContent(withCover = true) {
  const content: PMJsonNode[] = []
  if (withCover) {
    content.push({
      type: 'coverPage',
      attrs: {
        standardType: 'industry', standardNo: 'HG/T 1000—2020', titleCn: '旧封面题名',
        titleEn: 'Old English title', icsCode: '35.240', ccsCode: 'L 70', issuer: '旧发布单位',
        replaces: 'HG/T 900—2018', consistency: '（ISO 1234:2020，MOD）', filingNo: '备案 123',
        industryName: '机械', regionName: '浙江省', coverDesignation: '中华人民共和国先进装备行业标准',
      },
      content: [{ type: 'paragraph' }],
    })
  }
  content.push({
    type: 'foreword',
    content: [{
      type: 'paragraph', attrs: { nodeId: 'foreword-node-keep' },
      content: [{ type: 'text', text: '人工改写的前言', marks: [{ type: 'bold' }] }],
    }],
  })
  content.push({
    type: 'chapter', attrs: { number: '1', nodeId: 'chapter-node-keep' },
    content: [
      { type: 'chapterTitle', attrs: { nodeId: 'chapter-title-keep' }, content: [{ type: 'text', text: '范围' }] },
      { type: 'stdParagraph', attrs: { nodeId: 'paragraph-node-keep' }, content: [{ type: 'text', text: '正文节点保留' }] },
    ],
  })
  return schema.nodeFromJSON({ type: schema.topNodeType.name, content }).toJSON()
}

const documentMeta = {
  standardType: 'national',
  titleCn: '数据库题名',
  titleEn: 'Database English title',
  icsCode: '',
  customSettingsEvidence: { preserved: true },
} as DocumentMeta

describe('文件设置草稿与封面同步', () => {
  it('保留联合发布编号和发布单位的顺序，并同步到封面元数据', () => {
    const content = legacyContent()
    const draft = documentSettingsDraftFromDocument({
      title: '联合发布标准', meta: { ...documentMeta, standardType: 'group' }, stage: 'working_draft', content,
    })
    draft.standardNo = ' T/CCFAGS 032—2022\r\n\r\n T/CAPPMA 02—2022 '
    draft.issuer = ' 中国连锁经营协会 \n 中国水产流通与加工协会 '

    const meta = documentMetaFromSettingsDraft(documentMeta, draft)
    const synced = synchronizeCoverMetadata(content, meta)
    expect(meta.standardNo).toBe('T/CCFAGS 032—2022\nT/CAPPMA 02—2022')
    expect(meta.issuer).toBe('中国连锁经营协会\n中国水产流通与加工协会')
    expect(pmToIr(synced as unknown as PMJsonNode).doc.meta).toMatchObject({ stdCode: meta.standardNo, issuer: meta.issuer })
    expect(documentSettingsDraftFromDocument({ title: '联合发布标准', meta, stage: 'working_draft', content: synced }))
      .toMatchObject({ standardNo: meta.standardNo, issuer: meta.issuer })
  })

  it('数据库明确值优先，旧文档缺失字段从有效封面回填，未知类型原样保留', () => {
    const content = legacyContent()
    const draft = documentSettingsDraftFromDocument({
      title: '库标题', meta: documentMeta, stage: 'working_draft', content,
    })

    expect(draft).toMatchObject({
      standardType: 'national',
      titleCn: '数据库题名',
      titleEn: 'Database English title',
      standardNo: 'HG/T 1000—2020',
      icsCode: '',
      ccsCode: 'L 70',
      issuer: '旧发布单位',
      replaces: 'HG/T 900—2018',
      coverDesignation: '中华人民共和国先进装备行业标准',
      publishDate: '',
      stage: 'working_draft',
    })

    const unknownTypeDraft = documentSettingsDraftFromDocument({
      title: '库标题',
      meta: { ...documentMeta, standardType: undefined } as unknown as DocumentMeta,
      stage: 'legacy_stage',
      content: { type: 'doc', attrs: { standardType: 'constructor' }, content: [] },
    })
    expect(unknownTypeDraft.standardType).toBe('constructor')
    expect(unknownTypeDraft.stage).toBe('legacy_stage')

    const rootFallbackDraft = documentSettingsDraftFromDocument({
      title: '库标题',
      meta: {} as DocumentMeta,
      stage: 'working_draft',
      content: {
        type: 'doc',
        attrs: { standardType: 'local', standardNo: 'DB33/T 100—2024', titleCn: '根属性题名', icsCode: '03.080' },
        content: [],
      },
    })
    expect(rootFallbackDraft).toMatchObject({
      standardType: 'local', standardNo: 'DB33/T 100—2024', titleCn: '根属性题名', icsCode: '03.080',
    })
  })

  it('设置保存把非空旧完整称谓规范成前后缀加片段，空覆盖值保持为空', () => {
    const draft = documentSettingsDraftFromDocument({
      title: '行业称谓规范化',
      meta: { ...documentMeta, standardType: 'industry' } as DocumentMeta,
      stage: 'working_draft',
      content: legacyContent(),
    })
    const normalized = documentMetaFromSettingsDraft(documentMeta, {
      ...draft,
      standardType: 'industry',
      coverDesignation: '先进装备行业标准',
      industryName: '旧行业名称',
    })
    expect(normalized).toMatchObject({
      coverDesignation: '中华人民共和国先进装备行业标准',
      industryName: '先进装备',
    })

    const cleared = documentMetaFromSettingsDraft(documentMeta, {
      ...draft,
      standardType: 'industry',
      coverDesignation: '',
      industryName: '',
    })
    expect(cleared.coverDesignation).toBe('')
    expect(cleared.industryName).toBe('')
  })

  it('空的可选字段显式清除，扩展元数据保留，生产 schema 下前言、正文和节点 ID不变', async () => {
    const original = legacyContent()
    const source = schema.nodeFromJSON(original)
    const draft = documentSettingsDraftFromDocument({
      title: '库标题', meta: documentMeta, stage: 'working_draft', content: original,
    })
    const meta = documentMetaFromSettingsDraft(documentMeta, {
      ...draft,
      standardType: 'industry',
      stage: 'review_draft',
      titleCn: '  更新后的标准题名  ',
      titleEn: '',
      standardNo: 'HG/T 1000—2026',
      icsCode: '',
      issuer: '',
      replaces: '',
      consistency: '',
      publishDate: '2026-05-01',
      coverDesignation: '',
    })
    const savedJson = synchronizeCoverMetadata(original, meta)
    const saved = schema.nodeFromJSON(savedJson)
    saved.check()

    expect(meta).toMatchObject({
      titleCn: '更新后的标准题名', titleEn: '', standardNo: 'HG/T 1000—2026',
      icsCode: '', issuer: '', replaces: '', consistency: '', publishDate: '2026-05-01', coverDesignation: '',
      customSettingsEvidence: { preserved: true },
    })
    expect(saved.child(1).toJSON()).toEqual(source.child(1).toJSON())
    expect(saved.child(2).toJSON()).toEqual(source.child(2).toJSON())

    const irMeta = pmToIr(saved.toJSON() as PMJsonNode).doc.meta
    expect(irMeta).toMatchObject({
      standardType: 'industry', title: '更新后的标准题名', stdCode: 'HG/T 1000—2026',
      ccsCode: 'L 70', publishDate: '2026-05-01',
    })
    expect(irMeta).not.toHaveProperty('issuer')
    expect(irMeta).not.toHaveProperty('replaces')

    const exported = await buildXml46687Package({ pmDoc: saved.toJSON() as PMJsonNode })
    expect(exported.problems.filter((problem) => problem.severity === 'error')).toEqual([])
    const xml = exported.xml!
    expect(xml).toContain('HG/T 1000—2026')
    expect(xml).toContain('更新后的标准题名')
    expect(xml).toContain('<release-date>2026-05-01</release-date>')
    expect(xml).not.toContain('旧发布单位')
    expect(xml).not.toContain('<meta-name>cover-designation</meta-name>')

    const semantic = exportSemanticJson(saved)
    expect(semantic.content?.[0]).toMatchObject({
      type: 'coverPage',
      attrs: { standardNo: 'HG/T 1000—2026', titleCn: '更新后的标准题名', issuer: '', coverDesignation: '' },
    })
    const docxMeta = prepareDocxInput(saved, meta).doc.meta
    expect(docxMeta).toMatchObject({ stdCode: 'HG/T 1000—2026', title: '更新后的标准题名', issuer: '', coverDesignation: '' })
    expect(getCoverDesignation(docxMeta)).toBe('中华人民共和国机械行业标准')
  })

  it('旧文档没有 coverPage 时插入封面且不丢正文，也不推测缺失日期', () => {
    const original = legacyContent(false)
    const originalBody = schema.nodeFromJSON(original).toJSON().content
    const meta: DocumentMeta = { standardType: 'guidance', titleCn: '无封面文档' }
    const synced = synchronizeCoverMetadata(original, meta)
    const saved = schema.nodeFromJSON(synced)
    saved.check()

    expect(saved.child(0).type.name).toBe('coverPage')
    expect(saved.child(0).attrs.standardType).toBe('guidance')
    expect(saved.child(0).attrs.publishDate).toBe('')
    expect(saved.toJSON().content?.slice(1)).toEqual(originalBody)
  })

  it('保留并深度比较 coverLayout，清除时以 null 通知服务端清空而非写入 coverPage/IR', () => {
    const coverLayout = {
      logo: {
        dataUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
        position: 'top_left' as const,
        widthMm: 24,
        heightMm: 12,
      },
      notice: { text: '试用版本', position: 'above_dates' as const },
      backCover: { enabled: true, title: '封底标题', copyrightNotice: '© 2026' },
    }
    const baseMeta = { ...documentMeta, standardType: 'group' as const, coverLayout } as DocumentMeta
    const draft = documentSettingsDraftFromDocument({
      title: '库标题',
      meta: baseMeta,
      stage: 'working_draft',
      content: legacyContent(),
    })
    const cloned = cloneDocumentSettingsDraft(draft)
    expect(sameDocumentSettingsDraft(draft, cloned)).toBe(true)
    expect(sameCoverLayout(draft.coverLayout, cloned.coverLayout)).toBe(true)

    cloned.coverLayout!.notice = { text: '变更后的声明', position: 'below_issuer' }
    expect(sameDocumentSettingsDraft(draft, cloned)).toBe(false)

    const updatedMeta = documentMetaFromSettingsDraft(baseMeta, cloned)
    expect(updatedMeta.coverLayout?.notice?.text).toBe('变更后的声明')
    // coverPage / IR 绝不写入 coverLayout
    const synced = synchronizeCoverMetadata(legacyContent(), updatedMeta)
    expect(JSON.stringify(synced)).not.toContain('变更后的声明')

    const clearedDraft = cloneDocumentSettingsDraft(draft)
    clearedDraft.coverLayout = undefined
    const clearedMeta = documentMetaFromSettingsDraft(baseMeta, clearedDraft)
    expect((clearedMeta as unknown as Record<string, unknown>).coverLayout).toBeNull()

    expect(
      sameCoverLayout(
        { watermark: { enabled: true, kind: 'text', frequency: 'alternate' }, notice: { text: 'a', position: 'above_dates' } },
        { notice: { text: 'a', position: 'above_dates' }, watermark: { enabled: true, kind: 'text', frequency: 'alternate' } },
      ),
    ).toBe(true)
  })

  it('规范 ICS/CCS 与 YYYY-MM-DD 日期在封面 HTML、DOCX 及 GB/T 46687.2 XML 导出中生效，留空日期显示 XXXX-XX-XX', async () => {
    const content = legacyContent()
    const draft = documentSettingsDraftFromDocument({
      title: '规范导出验证',
      meta: { standardType: 'national', titleCn: '规范导出验证' },
      stage: 'published',
      content,
    })
    draft.icsCode = '35.240.99'
    draft.ccsCode = 'L 70'
    draft.publishDate = '2026-03-05'
    draft.implementDate = '2026-10-01'

    const meta = documentMetaFromSettingsDraft({ standardType: 'national', titleCn: '规范导出验证' }, draft)
    const synced = synchronizeCoverMetadata(content, meta)
    const saved = schema.nodeFromJSON(synced).toJSON()

    const irMeta = { standardType: 'gb' as const, ...irMetaFromDocumentMeta(meta) }
    const coverHtml = renderCoverHtml(irMeta, 'published')
    expect(coverHtml).toContain('ICS 35.240.99')
    expect(coverHtml).toContain('CCS L 70')
    expect(coverHtml).toContain('2026-03-05 发布')
    expect(coverHtml).toContain('2026-10-01 实施')

    const docxMeta = prepareDocxInput(saved, meta).doc.meta
    expect(docxMeta).toMatchObject({
      icsCode: '35.240.99',
      ccsCode: 'L 70',
      publishDate: '2026-03-05',
      implementDate: '2026-10-01',
    })

    const exported = await buildXml46687Package({ pmDoc: saved as PMJsonNode, documentMeta: meta })
    expect(exported.problems.filter((p) => p.code === 'xml-date-invalid')).toEqual([])
    expect(exported.xml).toContain('<ics>35.240.99</ics>')
    expect(exported.xml).toContain('<ccs>L 70</ccs>')
    expect(exported.xml).toContain('<release-date>2026-03-05</release-date>')
    expect(exported.xml).toContain('<implementation-date>2026-10-01</implementation-date>')

    // 日期留空时封面渲染占位 XXXX-XX-XX
    const blankDraft = { ...draft, publishDate: '', implementDate: '' }
    const blankMeta = documentMetaFromSettingsDraft({ standardType: 'national', titleCn: '留空日期验证' }, blankDraft)
    const blankCover = renderCoverHtml({ standardType: 'gb', ...irMetaFromDocumentMeta(blankMeta) }, 'working_draft')
    expect(blankCover).toContain('XXXX-XX-XX 发布')
    expect(blankCover).toContain('XXXX-XX-XX 实施')
  })

  it('保留并比较 sourceTemplateUid 与 sourceTemplateName，清除时从文档元数据删除', () => {
    const baseMeta = {
      ...documentMeta,
      standardType: 'group' as const,
      sourceTemplateUid: '11111111-1111-4111-8111-111111111111',
      sourceTemplateName: '测试团体模板',
    } as DocumentMeta
    const draft = documentSettingsDraftFromDocument({
      title: '模板绑定测试',
      meta: baseMeta,
      stage: 'working_draft',
      content: legacyContent(),
    })
    expect(draft.sourceTemplateUid).toBe('11111111-1111-4111-8111-111111111111')
    expect(draft.sourceTemplateName).toBe('测试团体模板')

    const cloned = cloneDocumentSettingsDraft(draft)
    expect(sameDocumentSettingsDraft(draft, cloned)).toBe(true)

    cloned.sourceTemplateName = '改名后的模板'
    expect(sameDocumentSettingsDraft(draft, cloned)).toBe(false)

    const updatedMeta = documentMetaFromSettingsDraft(baseMeta, cloned)
    expect(updatedMeta.sourceTemplateUid).toBe('11111111-1111-4111-8111-111111111111')
    expect(updatedMeta.sourceTemplateName).toBe('改名后的模板')

    cloned.sourceTemplateUid = ''
    cloned.sourceTemplateName = ''
    const clearedMeta = documentMetaFromSettingsDraft(baseMeta, cloned)
    expect(clearedMeta.sourceTemplateUid).toBeUndefined()
    expect(clearedMeta.sourceTemplateName).toBeUndefined()
  })

  it('applyTemplateToSettingsDraft 支持 fill_empty / layout_only / overwrite、切回默认清空 coverLayout 与 national 降级', () => {
    const logoUrl =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
    const customGroupTpl: StandardTemplate = {
      id: 7,
      uid: '22222222-2222-4222-8222-222222222222',
      name: '团体定制模板',
      description: '',
      baseType: StandardType.GROUP,
      defaultStage: DocumentStage.APPROVAL_DRAFT,
      defaultMeta: {
        stdPrefix: 'T/TEST',
        issuer: '模板发布协会',
        icsCode: '35.240.99',
        proposer: '模板提出单位',
      },
      coverLayout: {
        logo: { dataUrl: logoUrl, position: 'replace_mark', widthMm: 28, heightMm: 14 },
        notice: { text: '模板声明', position: 'above_dates' },
      },
      content: { type: 'doc', content: [] },
      source: 'human',
      readonly: false,
      revision: 1,
    }

    const baseDraft = documentSettingsDraftFromDocument({
      title: '已有标准',
      meta: {
        standardType: 'national',
        titleCn: '不可覆盖的中文题名',
        standardNo: 'GB/T XXXXX—XXXX',
        issuer: '原有发布单位',
        icsCode: '',
      },
      stage: 'review_draft',
      content: legacyContent(),
    })

    // fill_empty: fills empty icsCode/proposer, updates placeholder standardNo, preserves issuer/titleCn/stage
    const filled = applyTemplateToSettingsDraft(baseDraft, customGroupTpl, 'fill_empty')
    expect(filled.coverLayoutDowngraded).toBe(false)
    expect(filled.draft).toMatchObject({
      standardType: 'group',
      stage: 'review_draft',
      titleCn: '不可覆盖的中文题名',
      standardNo: 'T/TEST XXXXX—XXXX',
      issuer: '原有发布单位',
      icsCode: '35.240.99',
      proposer: '模板提出单位',
      sourceTemplateUid: customGroupTpl.uid,
      sourceTemplateName: customGroupTpl.name,
    })
    expect(filled.draft.coverLayout?.logo?.position).toBe('replace_mark')

    // layout_only: only updates binding, standardType, coverLayout
    const layoutOnly = applyTemplateToSettingsDraft(baseDraft, customGroupTpl, 'layout_only')
    expect(layoutOnly.draft).toMatchObject({
      standardType: 'group',
      standardNo: 'GB/T XXXXX—XXXX',
      issuer: '原有发布单位',
      icsCode: '',
      proposer: '',
      sourceTemplateUid: customGroupTpl.uid,
    })
    expect(layoutOnly.draft.coverLayout?.notice?.text).toBe('模板声明')

    // overwrite: overwrites issuer with template default, never overwrites titleCn
    const overwritten = applyTemplateToSettingsDraft(baseDraft, customGroupTpl, 'overwrite')
    expect(overwritten.draft).toMatchObject({
      titleCn: '不可覆盖的中文题名',
      issuer: '模板发布协会',
      standardNo: 'T/TEST XXXXX—XXXX',
      icsCode: '35.240.99',
      proposer: '模板提出单位',
    })

    // national guard downgrades replace_mark -> top_left
    const nationalTpl: StandardTemplate = {
      ...customGroupTpl,
      id: 8,
      uid: '33333333-3333-4333-8333-333333333333',
      name: '国标自定义模板',
      baseType: StandardType.NATIONAL,
    }
    const downgraded = applyTemplateToSettingsDraft(baseDraft, nationalTpl, 'fill_empty')
    expect(downgraded.coverLayoutDowngraded).toBe(true)
    expect(downgraded.draft.coverLayout?.logo?.position).toBe('top_left')

    // revert to builtin default removes coverLayout and outputs coverLayout: null on save
    const builtinNational = getBuiltinTemplate('builtin:national')!
    const reverted = applyTemplateToSettingsDraft(filled.draft, builtinNational, 'fill_empty')
    expect(reverted.draft.coverLayout).toBeUndefined()
    expect(reverted.draft.sourceTemplateUid).toBe(builtinNational.uid)
    expect(reverted.draft.sourceTemplateName).toBe(builtinNational.name)
    const savedMeta = documentMetaFromSettingsDraft(
      { standardType: 'group', titleCn: '不可覆盖的中文题名', coverLayout: customGroupTpl.coverLayout },
      reverted.draft,
    )
    expect((savedMeta as unknown as Record<string, unknown>).coverLayout).toBeNull()
  })
})
