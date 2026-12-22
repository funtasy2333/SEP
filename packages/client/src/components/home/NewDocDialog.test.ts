// @vitest-environment happy-dom
import { createApp, h, nextTick, ref } from 'vue'
import ElementPlus from 'element-plus'
import { expect, it } from 'vitest'
import { DocumentStage, instantiateTemplateDocument, StandardType, type StandardTemplate } from '@ses/shared'
import NewDocDialog from './NewDocDialog.vue'
import { createNewDocument, type NewDocForm } from '../../utils/newDocument'

it('实际表单提交新增两字段和单位，重新打开不沿用上一份的填写值', async () => {
  const root = document.createElement('div')
  document.body.append(root)
  const visible = ref(false)
  const submitted: NewDocForm[] = []
  const app = createApp({ setup: () => () => h(NewDocDialog, {
    modelValue: visible.value,
    initialType: 'group',
    'onUpdate:modelValue': (value: boolean) => { visible.value = value },
    onCreate: (form: NewDocForm) => { submitted.push({ ...form }) },
  }) })
  app.use(ElementPlus).mount(root)
  const settle = async () => { await nextTick(); await new Promise((resolve) => setTimeout(resolve, 25)); await nextTick() }
  const input = async (placeholder: string, value: string) => {
    const el = document.querySelector<HTMLInputElement>(`input[placeholder="${placeholder}"]`)!
    expect(el).not.toBeNull()
    el.value = value
    el.dispatchEvent(new Event('input', { bubbles: true }))
    await nextTick()
  }
  const selectType = async (name: string) => {
    const trigger = document.querySelector<HTMLButtonElement>('[data-testid="new-doc-template-picker-trigger"]')!
    expect(trigger).not.toBeNull()
    trigger.click()
    await settle()
    const option = [...document.querySelectorAll<HTMLButtonElement>('.stp-type-item')]
      .find((item) => item.querySelector('.stp-type-name')?.textContent?.trim() === name)!
    expect(option).not.toBeNull()
    option.click()
    await settle()
    const defaultOpt = document.querySelector<HTMLButtonElement>('[data-testid="new-doc-template-picker-default-option"]')
    if (defaultOpt) {
      defaultOpt.click()
      await settle()
    }
  }
  const setDesignation = async (value: string) => {
    const el = document.querySelector<HTMLInputElement>('input[aria-label="标准类型名称"]')!
    expect(el).not.toBeNull()
    el.value = value
    el.dispatchEvent(new Event('input', { bubbles: true }))
    await settle()
  }
  try {
    visible.value = true
    await settle()
    expect(document.querySelector('.stdno')!.textContent).toContain('T/XXX XXXXX—XXXX')
    const designation = document.querySelector<HTMLInputElement>('input[aria-label="标准类型名称"]')!
    expect(designation).not.toBeNull()
    designation.value = '电子信息协会'
    designation.dispatchEvent(new Event('input', { bubbles: true }))
    await settle()
    expect(document.querySelector('.designation-cn')!.textContent).toContain('电子信息协会团体标准')
    await selectType('企业标准')
    expect(document.querySelector<HTMLInputElement>('input[aria-label="标准类型名称"]')!.value).toBe('')
    await setDesignation('企业研究所')
    await selectType('行业标准')
    expect(document.querySelector<HTMLInputElement>('input[aria-label="标准类型名称"]')!.value).toBe('')
    await setDesignation('装备制造')
    await selectType('地方标准')
    expect(document.querySelector<HTMLInputElement>('input[aria-label="标准类型名称"]')!.value).toBe('')
    await setDesignation('杭州市')
    await selectType('企业标准')
    expect(document.querySelector<HTMLInputElement>('input[aria-label="标准类型名称"]')!.value).toBe('企业研究所')
    await setDesignation('企业研究所修订')
    await selectType('团体标准')
    expect(document.querySelector<HTMLInputElement>('input[aria-label="标准类型名称"]')!.value).toBe('电子信息协会')
    await setDesignation('电子信息协会修订')
    await selectType('行业标准')
    expect(document.querySelector<HTMLInputElement>('input[aria-label="标准类型名称"]')!.value).toBe('装备制造')
    await selectType('地方标准')
    expect(document.querySelector<HTMLInputElement>('input[aria-label="标准类型名称"]')!.value).toBe('杭州市')
    await selectType('团体标准')
    expect(document.querySelector<HTMLInputElement>('input[aria-label="标准类型名称"]')!.value).toBe('电子信息协会修订')
    await input('例：信息技术 标准化文件编辑系统 通用要求', '表单提交验收')
    await input('如 GB/T 12345—2020', 'T/ABC 123—2020')
    await input('如 （ISO 1234:2020，MOD）', '（ISO 1234:2020，MOD）')
    await input('如 工业和信息化部', '测试提出单位')
    await input('如 全国信息技术标准化技术委员会（SAC/TC 28）', '测试归口单位')
    await input('如 中国电子技术标准化研究院', '测试起草单位')
    const create = [...document.querySelectorAll<HTMLButtonElement>('button')].find((button) => button.textContent?.includes('创建草案'))!
    create.click()
    await settle()
    expect(submitted).toHaveLength(1)
    const saved = createNewDocument(submitted[0]!)
    expect(saved.meta).toMatchObject({ standardType: 'group', standardNo: 'T/XXX XXXXX—XXXX',
      replaces: 'T/ABC 123—2020', consistency: '（ISO 1234:2020，MOD）', proposer: '测试提出单位',
      technicalCommittee: '测试归口单位', applicant: '测试起草单位',
      coverDesignation: '电子信息协会修订团体标准' })
    const foreword = saved.content.content!.find((node) => node.type === 'foreword')!
    expect(JSON.stringify(foreword)).toContain('本文件起草单位：测试起草单位。')
    visible.value = false
    await settle()
    visible.value = true
    await settle()
    expect(document.querySelector<HTMLInputElement>('input[aria-label="标准类型名称"]')!.value).toBe('')
    expect(document.querySelector<HTMLInputElement>('input[placeholder="如 GB/T 12345—2020"]')!.value).toBe('')
    expect(document.querySelector<HTMLInputElement>('input[placeholder="如 （ISO 1234:2020，MOD）"]')!.value).toBe('')
    await setDesignation('重置后团体')
    await selectType('企业标准')
    await setDesignation('临时企业名称')
    await selectType('团体标准')
    expect(document.querySelector<HTMLInputElement>('input[aria-label="标准类型名称"]')!.value).toBe('重置后团体')
    await setDesignation('')
    await selectType('企业标准')
    expect(document.querySelector<HTMLInputElement>('input[aria-label="标准类型名称"]')!.value).toBe('临时企业名称')
    await selectType('团体标准')
    expect(document.querySelector<HTMLInputElement>('input[aria-label="标准类型名称"]')!.value).toBe('')
    visible.value = false
    await settle()
    visible.value = true
    await settle()
    expect(document.querySelector<HTMLInputElement>('input[aria-label="标准类型名称"]')!.value).toBe('')
    await selectType('企业标准')
    expect(document.querySelector<HTMLInputElement>('input[aria-label="标准类型名称"]')!.value).toBe('')
  } finally {
    app.unmount()
    root.remove()
  }
}, 15_000)

it('支持 initialTemplateId 预填自定义模板元信息、mini-cover 版式角标，并在卸载时移除 keydown 监听', async () => {
  const root = document.createElement('div')
  document.body.append(root)
  const visible = ref(false)
  const submitted: Array<{ form: NewDocForm; tplName?: string }> = []
  const customTemplate: StandardTemplate = {
    id: 42,
    uid: 'custom-group-tpl',
    name: '行业协会定制模板',
    description: '含定制徽标与封底',
    baseType: StandardType.GROUP,
    defaultStage: DocumentStage.APPROVAL_DRAFT,
    defaultMeta: {
      stdPrefix: 'T/CISA',
      standardNo: 'T/CCFAGS 032—2022\nT/CAPPMA 02—2022',
      titleEn: 'Association Custom Standard',
      proposer: '测试提出协会',
      issuer: '中国连锁经营协会\n中国水产流通与加工协会',
      icsCode: '35.240.01',
    },
    coverLayout: {
      notice: { text: '仅供内部征求意见', position: 'above_dates' as const },
      backCover: { enabled: true, title: '版权信息' },
    },
    content: {
      type: 'doc',
      content: [
        {
          type: 'foreword',
          content: [{ type: 'paragraph', content: [{ type: 'text', text: 'English title: {{titleEn}}' }] }],
        },
      ],
    },
    source: 'human',
    readonly: false,
    revision: 1,
  }

  const app = createApp({
    setup: () => () => h(NewDocDialog, {
      modelValue: visible.value,
      initialTemplateId: 42,
      templates: [customTemplate],
      'onUpdate:modelValue': (v: boolean) => { visible.value = v },
      onCreate: (form: NewDocForm, tpl?: { name?: string }) => {
        submitted.push({ form: { ...form }, tplName: tpl?.name })
      },
    }),
  })
  app.use(ElementPlus).mount(root)
  const settle = async () => { await nextTick(); await new Promise((r) => setTimeout(r, 20)); await nextTick() }

  try {
    visible.value = true
    await settle()

    expect(document.querySelector('[data-testid="mini-cover-layout-badges"]')?.textContent).toContain('含声明')
    expect(document.querySelector('[data-testid="mini-cover-layout-badges"]')?.textContent).toContain('含封底')
    expect(document.querySelector('.stdno')?.textContent).toContain(customTemplate.defaultMeta.standardNo)
    expect(document.querySelector<HTMLTextAreaElement>('textarea[aria-label="发布单位"]')?.value).toBe(customTemplate.defaultMeta.issuer)
    expect(document.querySelector<HTMLInputElement>('input[placeholder="例：信息技术 标准化文件编辑系统 通用要求"]')).not.toBeNull()

    const titleInput = document.querySelector<HTMLInputElement>('input[placeholder="例：信息技术 标准化文件编辑系统 通用要求"]')!
    titleInput.value = '基于模板的新标准'
    titleInput.dispatchEvent(new Event('input', { bubbles: true }))
    await settle()

    // 测试 Cmd/Ctrl+Enter 快捷键在挂载期间生效
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true }))
    await settle()
    expect(submitted).toHaveLength(1)
    expect(submitted[0]!.tplName).toBe('行业协会定制模板')
    expect(submitted[0]!.form.stdPrefix).toBe('T/CISA')
    expect(submitted[0]!.form.titleEn).toBe('Association Custom Standard')
    expect(submitted[0]!.form.proposer).toBe('测试提出协会')
    expect(submitted[0]!.form.stage).toBe('approval_draft')
    const instantiated = instantiateTemplateDocument(customTemplate, submitted[0]!.form)
    expect(instantiated.meta.titleEn).toBe('Association Custom Standard')
    expect(instantiated.meta.standardNo).toBe(customTemplate.defaultMeta.standardNo)
    expect(instantiated.meta.issuer).toBe(customTemplate.defaultMeta.issuer)
    expect(JSON.stringify(instantiated.content)).toContain('English title: Association Custom Standard')
  } finally {
    app.unmount()
    root.remove()
  }

  // 卸载后再次触发 Cmd/Ctrl+Enter 不应继续提交
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true }))
  await nextTick()
  expect(submitted).toHaveLength(1)
})

it('支持在新建标准弹窗中通过列表检索并选择 ICS 与 CCS 分类号并同步预览与创建结果', async () => {
  const root = document.createElement('div')
  document.body.append(root)
  const visible = ref(false)
  const submitted: NewDocForm[] = []
  const app = createApp({
    setup: () => () => h(NewDocDialog, {
      modelValue: visible.value,
      'onUpdate:modelValue': (v: boolean) => { visible.value = v },
      onCreate: (form: NewDocForm) => { submitted.push({ ...form }) },
    }),
  })
  app.use(ElementPlus).mount(root)
  const settle = async () => { await nextTick(); await new Promise((r) => setTimeout(r, 25)); await nextTick() }
  const selectCode = async (testId: string, query: string, expectedCode: string) => {
    const field = document.querySelector<HTMLElement>(`[data-testid="${testId}"]`)!
    const input = field.querySelector<HTMLInputElement>(`[data-testid="${testId}-input"] input, input`)!
    input.focus()
    input.value = query
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await settle()
    const searchList = document.querySelector<HTMLElement>(`[data-testid="${testId}-search-list"]`)!
    expect(searchList).not.toBeNull()
    const option = [...searchList.querySelectorAll<HTMLElement>('.cascader-search-item')]
      .find((el) => el.dataset.code === expectedCode || el.textContent?.includes(expectedCode))!
    expect(option).not.toBeNull()
    option.click()
    await settle()
  }

  try {
    visible.value = true
    await settle()
    const titleInput = document.querySelector<HTMLInputElement>('input[placeholder="例：信息技术 标准化文件编辑系统 通用要求"]')!
    titleInput.value = '新建标准分类测试'
    titleInput.dispatchEvent(new Event('input', { bubbles: true }))
    await settle()

    await selectCode('new-doc-ics-select', '35.240.99', '35.240.99')
    await selectCode('new-doc-ccs-select', 'L 70', 'L 70')
    expect(document.querySelector('.mc-meta')?.textContent).toContain('35.240.99')
    expect(document.querySelector('.mc-meta')?.textContent).toContain('L 70')

    const createBtn = [...document.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.includes('创建草案'))!
    createBtn.click()
    await settle()

    expect(submitted).toHaveLength(1)
    const saved = createNewDocument(submitted[0]!)
    expect(saved.meta.icsCode).toBe('35.240.99')
    expect(saved.meta.ccsCode).toBe('L 70')
  } finally {
    app.unmount()
    root.remove()
  }
})

it('方案 B 级联选择器：无自定义类别单击直选，有自定义展开选模板，切换回其他类别清空预设但保留题名', async () => {
  const root = document.createElement('div')
  document.body.append(root)
  const visible = ref(false)
  const submitted: Array<{ form: NewDocForm; tpl?: StandardTemplate }> = []
  const customGroupTpl: StandardTemplate = {
    id: 77,
    uid: 'custom-group-cascade-tpl',
    name: '智慧园区团体模板',
    description: '',
    baseType: StandardType.GROUP,
    defaultStage: DocumentStage.APPROVAL_DRAFT,
    defaultMeta: {
      stdPrefix: 'T/PARK',
      issuer: '智慧园区协会',
      proposer: '智慧园区提出单位',
    },
    coverLayout: {
      notice: { text: '园区声明', position: 'above_dates' },
    },
    content: { type: 'doc', content: [] },
    source: 'human',
    readonly: false,
    revision: 1,
  }

  const app = createApp({
    setup: () => () => h(NewDocDialog, {
      modelValue: visible.value,
      templates: [customGroupTpl],
      'onUpdate:modelValue': (v: boolean) => { visible.value = v },
      onCreate: (form: NewDocForm, tpl?: StandardTemplate) => {
        submitted.push({ form: { ...form }, tpl })
      },
    }),
  })
  app.use(ElementPlus).mount(root)
  const settle = async () => { await nextTick(); await new Promise((r) => setTimeout(r, 25)); await nextTick() }

  try {
    visible.value = true
    await settle()

    const titleInput = document.querySelector<HTMLInputElement>('input[placeholder="例：信息技术 标准化文件编辑系统 通用要求"]')!
    titleInput.value = '保留的标准题名'
    titleInput.dispatchEvent(new Event('input', { bubbles: true }))
    await settle()

    // 1. Open picker -> 0-custom 'industry' direct-selects without right column
    const trigger = document.querySelector<HTMLButtonElement>('[data-testid="new-doc-template-picker-trigger"]')!
    trigger.click()
    await settle()
    expect(document.querySelector('[data-testid="new-doc-template-picker-col-templates"]')).toBeNull()
    document.querySelector<HTMLButtonElement>('[data-testid="new-doc-template-picker-type-industry"]')!.click()
    await settle()
    expect(trigger.textContent).toContain('行业标准')
    expect(trigger.getAttribute('aria-expanded')).toBe('false')

    // 2. Open picker -> click 'group' -> expands right col -> select custom template
    trigger.click()
    await settle()
    document.querySelector<HTMLButtonElement>('[data-testid="new-doc-template-picker-type-group"]')!.click()
    await settle()
    const customBtn = document.querySelector<HTMLButtonElement>('[data-testid="new-doc-template-picker-tpl-77"]')!
    expect(customBtn.querySelector('.stp-tpl-name')?.textContent?.trim()).toBe('智慧园区团体模板')
    expect(customBtn.textContent).not.toContain('（团体标准 · 自定义）')
    customBtn.click()
    await settle()

    expect(trigger.querySelector('.stp-trigger-type')?.textContent?.trim()).toBe('团体标准')
    expect(trigger.querySelector('.stp-trigger-name')?.textContent?.trim()).toBe('智慧园区团体模板')
    expect(trigger.textContent).toContain('自定义')
    expect(document.querySelector<HTMLTextAreaElement>('textarea[aria-label="发布单位"]')?.value).toBe('智慧园区协会')
    expect(document.querySelector('[data-testid="mini-cover-layout-badges"]')?.textContent).toContain('含声明')

    // 3. Switch away to 'national' (0 custom templates) -> clears custom binding & presets, preserves titleCn
    trigger.click()
    await settle()
    document.querySelector<HTMLButtonElement>('[data-testid="new-doc-template-picker-type-national"]')!.click()
    await settle()
    expect(trigger.textContent).toContain('国家标准')
    expect(trigger.textContent).toContain('默认模板')
    expect(document.querySelector('[data-testid="mini-cover-layout-badges"]')).toBeNull()
    expect(document.querySelector<HTMLTextAreaElement>('textarea[aria-label="发布单位"]')?.value).toBe('')
    expect(titleInput.value).toBe('保留的标准题名')

    const createBtn = [...document.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.includes('创建草案'))!
    createBtn.click()
    await settle()
    expect(submitted).toHaveLength(1)
    expect(submitted[0]!.form.type).toBe('national')
    expect(submitted[0]!.form.issuer).toBe('')
    expect(submitted[0]!.form.proposer).toBe('')
    expect(submitted[0]!.tpl).toBeUndefined()
  } finally {
    app.unmount()
    root.remove()
  }
})

it('选择自定义模板后手动填写或修改字段，切换其他自定义模板或切回默认模板时仅回滚未改动预设', async () => {
  const root = document.createElement('div')
  document.body.append(root)
  const visible = ref(false)
  const submitted: Array<{ form: NewDocForm; tpl?: StandardTemplate }> = []
  const tplA: StandardTemplate = {
    id: 81,
    uid: 'custom-group-tpl-a',
    name: '团体模板A',
    description: '',
    baseType: StandardType.GROUP,
    defaultStage: DocumentStage.APPROVAL_DRAFT,
    defaultMeta: {
      stdPrefix: 'T/PARK',
      issuer: '智慧园区协会',
      proposer: '智慧园区提出单位',
    },
    content: { type: 'doc', content: [] },
    source: 'human',
    readonly: false,
    revision: 1,
  }
  const tplB: StandardTemplate = {
    id: 82,
    uid: 'custom-group-tpl-b',
    name: '团体模板B',
    description: '',
    baseType: StandardType.GROUP,
    defaultStage: DocumentStage.REVIEW_DRAFT,
    defaultMeta: {
      technicalCommittee: 'B技术委员会',
    },
    content: { type: 'doc', content: [] },
    source: 'human',
    readonly: false,
    revision: 1,
  }

  const app = createApp({
    setup: () => () => h(NewDocDialog, {
      modelValue: visible.value,
      templates: [tplA, tplB],
      'onUpdate:modelValue': (v: boolean) => { visible.value = v },
      onCreate: (form: NewDocForm, tpl?: StandardTemplate) => {
        submitted.push({ form: { ...form }, tpl })
      },
    }),
  })
  app.use(ElementPlus).mount(root)
  const settle = async () => { await nextTick(); await new Promise((r) => setTimeout(r, 25)); await nextTick() }
  const setInput = async (selector: string, value: string) => {
    const el = document.querySelector<HTMLInputElement | HTMLTextAreaElement>(selector)!
    expect(el).not.toBeNull()
    el.value = value
    el.dispatchEvent(new Event('input', { bubbles: true }))
    await settle()
  }
  const pickCustom = async (id: number) => {
    const trigger = document.querySelector<HTMLButtonElement>('[data-testid="new-doc-template-picker-trigger"]')!
    trigger.click()
    await settle()
    document.querySelector<HTMLButtonElement>('[data-testid="new-doc-template-picker-type-group"]')!.click()
    await settle()
    document.querySelector<HTMLButtonElement>(`[data-testid="new-doc-template-picker-tpl-${id}"]`)!.click()
    await settle()
  }

  try {
    visible.value = true
    await settle()

    // 1. Select custom group Template A
    await pickCustom(81)
    expect(document.querySelector<HTMLInputElement>('.prefix-input')?.value).toBe('T/PARK')
    expect(document.querySelector<HTMLTextAreaElement>('textarea[aria-label="发布单位"]')?.value).toBe('智慧园区协会')
    expect(document.querySelector<HTMLInputElement>('input[placeholder="如 工业和信息化部"]')?.value).toBe('智慧园区提出单位')

    // 2. Manually fill unconfigured fields and modify template-supplied issuer
    await setInput('input[placeholder="例：信息技术 标准化文件编辑系统 通用要求"]', '保留手动输入标准')
    await setInput('input[placeholder="例：Information technology — Standards Editor System — General requirements"]', 'Manual English Title')
    await setInput('input[placeholder="如 GB/T 12345—2020"]', 'GB/T 100—2020')
    await setInput('input[placeholder="如 中国电子技术标准化研究院"]', '手动起草单位')
    await setInput('textarea[aria-label="发布单位"]', '手动修改发布单位')

    // 3. Switch to custom group Template B: untouched A presets roll back, manual edits stay, B fills
    await pickCustom(82)
    expect(document.querySelector<HTMLInputElement>('.prefix-input')?.value).toBe('')
    expect(document.querySelector<HTMLInputElement>('input[placeholder="如 工业和信息化部"]')?.value).toBe('')
    expect(document.querySelector<HTMLInputElement>('input[placeholder="如 全国信息技术标准化技术委员会（SAC/TC 28）"]')?.value).toBe('B技术委员会')
    expect(document.querySelector<HTMLTextAreaElement>('textarea[aria-label="发布单位"]')?.value).toBe('手动修改发布单位')
    expect(document.querySelector<HTMLInputElement>('input[placeholder="例：Information technology — Standards Editor System — General requirements"]')?.value).toBe('Manual English Title')
    expect(document.querySelector<HTMLInputElement>('input[placeholder="如 GB/T 12345—2020"]')?.value).toBe('GB/T 100—2020')
    expect(document.querySelector<HTMLInputElement>('input[placeholder="如 中国电子技术标准化研究院"]')?.value).toBe('手动起草单位')

    // 4. Switch to default national template: untouched B presets & stage roll back, manual edits stay
    const trigger = document.querySelector<HTMLButtonElement>('[data-testid="new-doc-template-picker-trigger"]')!
    trigger.click()
    await settle()
    document.querySelector<HTMLButtonElement>('[data-testid="new-doc-template-picker-type-national"]')!.click()
    await settle()
    expect(document.querySelector<HTMLInputElement>('input[placeholder="如 全国信息技术标准化技术委员会（SAC/TC 28）"]')?.value).toBe('')

    const createBtn = [...document.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.includes('创建草案'))!
    createBtn.click()
    await settle()
    expect(submitted).toHaveLength(1)
    expect(submitted[0]!.tpl).toBeUndefined()
    expect(submitted[0]!.form).toMatchObject({
      type: 'national',
      stage: 'working_draft',
      titleCn: '保留手动输入标准',
      titleEn: 'Manual English Title',
      replaces: 'GB/T 100—2020',
      applicant: '手动起草单位',
      issuer: '手动修改发布单位',
      stdPrefix: '',
      proposer: '',
      technicalCommittee: '',
    })
  } finally {
    app.unmount()
    root.remove()
  }
}, 15_000)
