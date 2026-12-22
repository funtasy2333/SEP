// @vitest-environment happy-dom
import { createApp, h, nextTick, ref } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import ElementPlus, { ElMessage } from 'element-plus'
import { expect, it, vi } from 'vitest'
import { DocumentStage, StandardType, type StandardTemplate } from '@ses/shared'
import { templateApi } from '@/api/template'
import DocumentSettingsPanel from './DocumentSettingsPanel.vue'
import { documentMetaFromSettingsDraft, type DocumentSettingsDraft } from '@/utils/documentSettings'

it('支持逐行录入联合发布编号与发布单位并在封面预览中分行展示', async () => {
  const root = document.createElement('div')
  document.body.append(root)
  const draft = ref<DocumentSettingsDraft>({
    standardType: 'group', stage: 'working_draft', titleCn: '联合标准', titleEn: '',
    standardNo: 'T/AAA 001—2026', icsCode: '', ccsCode: '', issuer: '甲协会', applicant: '',
    proposer: '', technicalCommittee: '', replaces: '', consistency: '', publishDate: '', implementDate: '',
    filingNo: '', industryName: '', regionName: '', coverDesignation: '',
  })
  const app = createApp({ setup: () => () => h(DocumentSettingsPanel, {
    draft: draft.value, dirty: true, saving: false, saveError: false,
  }) })
  app.use(ElementPlus).mount(root)
  await nextTick()
  try {
    const standardNo = root.querySelector<HTMLTextAreaElement>('textarea[aria-label="完整标准编号"]')
    const issuer = root.querySelector<HTMLTextAreaElement>('textarea[aria-label="发布单位"]')
    expect(standardNo?.value).toBe('T/AAA 001—2026')
    expect(issuer?.value).toBe('甲协会')
    expect(root.textContent).toContain('每行填写一个完整标准编号')
    expect(root.textContent).toContain('每行填写一个发布单位')
    expect([...root.querySelectorAll('.preview-standard-no > div')].map((line) => line.textContent)).toEqual(['T/AAA 001—2026'])

    standardNo!.value = 'T/AAA 001—2026\nT/BBB 002—2026'
    standardNo!.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertLineBreak' }))
    issuer!.value = '甲协会\n乙协会'
    issuer!.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertFromPaste' }))
    await nextTick()
    expect(draft.value.standardNo).toBe('T/AAA 001—2026\nT/BBB 002—2026')
    expect(draft.value.issuer).toBe('甲协会\n乙协会')
    expect([...root.querySelectorAll('.preview-standard-no > div')].map((line) => line.textContent)).toEqual(['T/AAA 001—2026', 'T/BBB 002—2026'])
    expect([...root.querySelectorAll('.preview-issuer > div')].map((line) => line.textContent)).toEqual(['甲协会', '乙协会'])

    standardNo!.value = ''
    standardNo!.dispatchEvent(new Event('input', { bubbles: true }))
    await nextTick()
    expect(root.querySelector('.preview-standard-no')?.textContent).toContain('标准编号待填写')
  } finally {
    await nextTick()
    await nextTick()
    app.unmount()
    root.remove()
  }
})

it('文件设置通过真实类别选项切换并保留各类型名称，指导性文件仍显示固定称谓', async () => {
  const root = document.createElement('div')
  document.body.append(root)
  const draft = ref<DocumentSettingsDraft>({
    standardType: 'group',
    stage: 'working_draft',
    titleCn: '称谓缓存回归',
    titleEn: '',
    standardNo: '',
    icsCode: '',
    ccsCode: '',
    issuer: '',
    applicant: '',
    proposer: '',
    technicalCommittee: '',
    replaces: '',
    consistency: '',
    publishDate: '',
    implementDate: '',
    filingNo: '',
    industryName: '',
    regionName: '',
    coverDesignation: '初始协会团体标准',
  })
  const app = createApp({
    setup: () => () => h(DocumentSettingsPanel, {
      draft: draft.value,
      dirty: true,
      saving: false,
      saveError: false,
    }),
  })
  app.use(ElementPlus).mount(root)
  const settle = async () => {
    await nextTick()
    await new Promise((resolve) => setTimeout(resolve, 25))
    await nextTick()
  }
  const selectType = async (name: string) => {
    const trigger = root.querySelector<HTMLButtonElement>('[data-testid="settings-template-picker-trigger"]')!
    expect(trigger).not.toBeNull()
    trigger.click()
    await settle()
    const option = [...document.querySelectorAll<HTMLButtonElement>('.stp-type-item')]
      .find((item) => item.querySelector('.stp-type-name')?.textContent?.trim() === name)!
    expect(option).not.toBeNull()
    option.click()
    await settle()
    const defaultOpt = document.querySelector<HTMLButtonElement>('[data-testid="settings-template-picker-default-option"]')
    if (defaultOpt) {
      defaultOpt.click()
      await settle()
    }
  }
  const setDesignation = async (value: string) => {
    const input = root.querySelector<HTMLInputElement>('input[aria-label="标准类型名称"]')!
    expect(input).not.toBeNull()
    input.value = value
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await settle()
  }

  try {
    expect(root.querySelector<HTMLInputElement>('input[aria-label="标准类型名称"]')!.value).toBe('初始协会')

    await selectType('企业标准')
    expect(draft.value.standardType).toBe('enterprise')
    expect(root.querySelector<HTMLInputElement>('input[aria-label="标准类型名称"]')!.value).toBe('')
    await setDesignation('企业名称')

    await selectType('团体标准')
    expect(draft.value.standardType).toBe('group')
    expect(root.querySelector<HTMLInputElement>('input[aria-label="标准类型名称"]')!.value).toBe('初始协会')
    await setDesignation('修订协会')

    await selectType('企业标准')
    expect(root.querySelector<HTMLInputElement>('input[aria-label="标准类型名称"]')!.value).toBe('企业名称')
    await setDesignation('修订企业')

    await selectType('指导性技术文件')
    expect(draft.value.standardType).toBe('guidance')
    expect(root.querySelector('input[aria-label="标准类型名称"]')).toBeNull()
    expect(root.querySelector('.preview-designation')?.textContent).toContain('中华人民共和国国家标准化指导性技术文件')

    await selectType('团体标准')
    expect(root.querySelector<HTMLInputElement>('input[aria-label="标准类型名称"]')!.value).toBe('修订协会')
    await setDesignation('')
    await selectType('企业标准')
    expect(root.querySelector<HTMLInputElement>('input[aria-label="标准类型名称"]')!.value).toBe('修订企业')
    await selectType('团体标准')
    expect(root.querySelector<HTMLInputElement>('input[aria-label="标准类型名称"]')!.value).toBe('')
  } finally {
    await nextTick()
    await nextTick()
    app.unmount()
    root.remove()
  }
}, 15_000)

it('文件设置在横屏容器（1200x600）下按容器高度计算像素 rootMargin，随尺寸变化更新并同步高亮', async () => {
  // 按 W3C IntersectionObserver 规范：百分比 margin 依据 root 宽度计算，px margin 直接按像素生效
  function resolveMargin(token: string, rootWidth: number): number {
    if (token.endsWith('%')) return (parseFloat(token) / 100) * rootWidth
    return parseFloat(token)
  }

  let rootWidth = 1200
  let rootHeight = 600
  let pageHeight = 500
  let sectionTops: Record<string, number> = {
    'settings-basic': 100,
    'settings-classification': 520,
    'settings-publication': 940,
    'settings-organizations': 1360,
  }

  const observers: Array<{
    options: IntersectionObserverInit
    targets: Element[]
    disconnected: boolean
    evaluate: () => void
  }> = []
  const resizeObservers: Array<{
    callback: ResizeObserverCallback
    targets: Element[]
    disconnected: boolean
  }> = []

  class SpecIntersectionObserver {
    #cb: IntersectionObserverCallback
    #record: (typeof observers)[number]
    constructor(cb: IntersectionObserverCallback, options: IntersectionObserverInit = {}) {
      this.#cb = cb
      this.#record = {
        options,
        targets: [],
        disconnected: false,
        evaluate: () => {
          if (this.#record.disconnected) return
          const parts = (options.rootMargin ?? '0px').trim().split(/\s+/)
          const [topStr, , bottomStr = topStr] = [
            parts[0] ?? '0px',
            parts[1] ?? parts[0] ?? '0px',
            parts[2] ?? parts[0] ?? '0px',
          ]
          const bandTop = -resolveMargin(topStr, rootWidth)
          const bandBottom = rootHeight + resolveMargin(bottomStr, rootWidth)
          const entries = this.#record.targets.map((target) => {
            const top = sectionTops[target.id] ?? 9999
            const bottom = top + 360
            const isIntersecting = bandBottom > bandTop && bottom >= bandTop && top <= bandBottom
            return { target, isIntersecting } as IntersectionObserverEntry
          })
          if (entries.length) this.#cb(entries, this as unknown as IntersectionObserver)
        },
      }
      observers.push(this.#record)
    }
    observe(target: Element) { this.#record.targets.push(target) }
    disconnect() { this.#record.disconnected = true }
    unobserve() {}
    takeRecords() { return [] }
  }

  class MockResizeObserver {
    #record: (typeof resizeObservers)[number]
    constructor(cb: ResizeObserverCallback) {
      this.#record = { callback: cb, targets: [], disconnected: false }
      resizeObservers.push(this.#record)
    }
    observe(target: Element) { this.#record.targets.push(target) }
    disconnect() { this.#record.disconnected = true }
    unobserve() {}
  }

  let isMobile = false
  let mediaChange: (() => void) | null = null
  const mediaQuery = {
    get matches() { return isMobile },
    addEventListener: vi.fn((_event: string, handler: () => void) => { mediaChange = handler }),
    removeEventListener: vi.fn(),
  }
  vi.stubGlobal('matchMedia', vi.fn(() => mediaQuery))

  vi.stubGlobal('IntersectionObserver', SpecIntersectionObserver)
  vi.stubGlobal('ResizeObserver', MockResizeObserver)

  const clientHeightSpy = vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(function (this: HTMLElement) {
    return this.classList.contains('settings-scroll') ? rootHeight : this.classList.contains('settings-page') ? pageHeight : 0
  })

  const root = document.createElement('div')
  document.body.append(root)
  const app = createApp({
    setup: () => () => h(DocumentSettingsPanel, {
      draft: {
        standardType: 'national',
        stage: 'working_draft',
        titleCn: '测试标准',
        titleEn: '',
        standardNo: '',
        icsCode: '',
        ccsCode: '',
        issuer: '',
        applicant: '',
        proposer: '',
        technicalCommittee: '',
        replaces: '',
        consistency: '',
        publishDate: '',
        implementDate: '',
        filingNo: '',
        industryName: '',
        regionName: '',
        coverDesignation: '',
      },
      dirty: false,
      saving: false,
      saveError: false,
    }),
  })
  try {
    app.use(ElementPlus).mount(root)
    await nextTick()

    expect(observers).toHaveLength(1)
    expect(observers[0]!.options.rootMargin).toBe('0px 0px -450px 0px')
    expect(observers[0]!.targets.map((el) => el.id)).toEqual([
      'settings-basic',
      'settings-classification',
      'settings-publication',
      'settings-organizations',
    ])
    expect(root.querySelector('#settings-cover-layout')).toBeNull()
    expect(root.querySelector('[data-testid="cover-layout-editor"]')).toBeNull()

    const scrollEl = root.querySelector('.settings-scroll')!
    const rectSpy = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect')
    scrollEl.dispatchEvent(new Event('scroll'))
    expect(rectSpy).not.toHaveBeenCalled()

    // 在 1200x600 横屏容器中向下滚动，第 3 节进入顶部 150px 观察带
    sectionTops = {
      'settings-basic': -780,
      'settings-classification': -360,
      'settings-publication': 40,
      'settings-organizations': 460,
    }
    observers[0]!.evaluate()
    await nextTick()
    const links = [...root.querySelectorAll<HTMLElement>('.section-link')]
    expect(links[2]?.classList.contains('is-active')).toBe(true)

    // 容器高度调整到 800px 后，重建观察器并把底部像素边距更新为 -600px
    const settingsResize = resizeObservers.find((item) => item.targets.includes(scrollEl))
    expect(settingsResize).toBeDefined()
    rootHeight = 800
    settingsResize!.callback([{ target: scrollEl, contentRect: { height: 800 } } as unknown as ResizeObserverEntry], {} as ResizeObserver)
    expect(observers[0]!.disconnected).toBe(true)
    expect(observers).toHaveLength(2)
    expect(observers[1]!.options.rootMargin).toBe('0px 0px -600px 0px')

    sectionTops = {
      'settings-basic': -1200,
      'settings-classification': -780,
      'settings-publication': -380,
      'settings-organizations': 120,
    }
    observers[1]!.evaluate()
    await nextTick()
    expect(links[3]?.classList.contains('is-active')).toBe(true)

    // 移动布局由外层页面滚动，切换断点时必须观察外层并重新计算其高度。
    const pageEl = root.querySelector('.settings-page')!
    isMobile = true
    mediaChange!()
    expect(observers[1]!.disconnected).toBe(true)
    expect(observers[2]!.options.root).toBe(pageEl)
    expect(observers[2]!.targets).toHaveLength(4)
    expect(observers[2]!.options.rootMargin).toBe('0px 0px -375px 0px')
    pageHeight = 600
    settingsResize!.callback([{ target: pageEl, contentRect: { height: 600 } } as unknown as ResizeObserverEntry], {} as ResizeObserver)
    expect(observers[2]!.disconnected).toBe(true)
    expect(observers[3]!.options.root).toBe(pageEl)
    expect(observers[3]!.options.rootMargin).toBe('0px 0px -450px 0px')
    isMobile = false
    mediaChange!()
    expect(observers[3]!.disconnected).toBe(true)
    expect(observers[4]!.options.root).toBe(scrollEl)

    await nextTick()
    await nextTick()
    app.unmount()
    expect(observers[4]!.disconnected).toBe(true)
    expect(mediaQuery.removeEventListener).toHaveBeenCalled()
    expect(settingsResize!.disconnected).toBe(true)
  } finally {
    clientHeightSpy.mockRestore()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    root.remove()
  }
})

it('支持 ICS/CCS 列表选择与 [年]-[月]-[日] 日期分段录入、非法日期拦截、先后顺序提醒及历史值保留', async () => {
  const root = document.createElement('div')
  document.body.append(root)
  const warnSpy = vi.spyOn(ElMessage, 'warning').mockImplementation(() => ({ close: vi.fn() }) as never)
  const onSave = vi.fn()
  const draft = ref<DocumentSettingsDraft>({
    standardType: 'national',
    stage: 'working_draft',
    titleCn: '分类与日期测试标准',
    titleEn: '',
    standardNo: 'GB/T 99999—2026',
    icsCode: '',
    ccsCode: '',
    issuer: '',
    applicant: '',
    proposer: '',
    technicalCommittee: '',
    replaces: '',
    consistency: '',
    publishDate: '2026/10/1',
    implementDate: '',
    filingNo: '',
    industryName: '',
    regionName: '',
    coverDesignation: '',
  })
  const app = createApp({
    setup: () => () => h(DocumentSettingsPanel, {
      draft: draft.value,
      dirty: true,
      saving: false,
      saveError: false,
      onSave,
    }),
  })
  app.use(ElementPlus).mount(root)
  const settle = async () => {
    await nextTick()
    await new Promise((resolve) => setTimeout(resolve, 25))
    await nextTick()
  }
  const selectClassification = async (testId: string, query: string, optionCode: string) => {
    const field = root.querySelector<HTMLElement>(`[data-testid="${testId}"]`)!
    const input = field.querySelector<HTMLInputElement>(`[data-testid="${testId}-input"] input, input`)!
    input.focus()
    input.value = query
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await settle()
    const searchList = document.querySelector<HTMLElement>(`[data-testid="${testId}-search-list"]`)!
    expect(searchList).not.toBeNull()
    const option = [...searchList.querySelectorAll<HTMLElement>('.cascader-search-item')]
      .find((item) => item.dataset.code === optionCode || item.textContent?.includes(optionCode))!
    expect(option).not.toBeNull()
    option.click()
    await settle()
  }

  try {
    // 1. 历史非标准日期应原样保留且不阻塞其他字段保存
    expect(root.querySelector('[data-testid="publish-date-legacy"]')?.textContent).toContain('2026/10/1')
    const saveBtn = [...root.querySelectorAll<HTMLButtonElement>('button')].find((btn) => btn.textContent?.includes('保存设置'))!
    expect(saveBtn.disabled).toBe(false)

    // 2. ICS / CCS 列表检索选择并更新封面预览
    await selectClassification('settings-ics-select', '35.240.99', '35.240.99')
    await selectClassification('settings-ccs-select', '信息处理技术综合', 'L 70')
    expect(draft.value.icsCode).toBe('35.240.99')
    expect(draft.value.ccsCode).toBe('L 70')
    expect(root.querySelector('.preview-classification')?.textContent).toContain('35.240.99')
    expect(root.querySelector('.preview-classification')?.textContent).toContain('L 70')

    // 3. 分段录入发布日期（2 月 30 日应拦截保存）
    const pubY = root.querySelector<HTMLInputElement>('[data-testid="publish-date-year"]')!
    const pubM = root.querySelector<HTMLInputElement>('[data-testid="publish-date-month"]')!
    const pubD = root.querySelector<HTMLInputElement>('[data-testid="publish-date-day"]')!
    for (const [el, val] of [[pubY, '2026'], [pubM, '2'], [pubD, '30']] as const) {
      el.value = val
      el.dispatchEvent(new Event('input', { bubbles: true }))
    }
    await settle()
    expect(saveBtn.disabled).toBe(true)
    expect(root.querySelector('[data-testid="publish-date-error"]')?.textContent).toContain('有效日期为 1–28 日')

    // 修正为合法日期 2026-03-05（自动补零）
    pubM.value = '3'
    pubM.dispatchEvent(new Event('input', { bubbles: true }))
    pubD.value = '5'
    pubD.dispatchEvent(new Event('input', { bubbles: true }))
    await settle()
    expect(draft.value.publishDate).toBe('2026-03-05')
    expect(saveBtn.disabled).toBe(false)

    // 4. 实施日期早于发布日期时给出警告提示
    const implY = root.querySelector<HTMLInputElement>('[data-testid="implement-date-year"]')!
    const implM = root.querySelector<HTMLInputElement>('[data-testid="implement-date-month"]')!
    const implD = root.querySelector<HTMLInputElement>('[data-testid="implement-date-day"]')!
    for (const [el, val] of [[implY, '2026'], [implM, '1'], [implD, '1']] as const) {
      el.value = val
      el.dispatchEvent(new Event('input', { bubbles: true }))
    }
    await settle()
    expect(draft.value.implementDate).toBe('2026-01-01')
    expect(root.querySelector('[data-testid="date-order-warning"]')?.textContent).toContain('晚于实施日期')

    // 修正为晚于发布日期并允许清空留空
    implY.value = '2026'
    implY.dispatchEvent(new Event('input', { bubbles: true }))
    implM.value = '10'
    implM.dispatchEvent(new Event('input', { bubbles: true }))
    implD.value = '1'
    implD.dispatchEvent(new Event('input', { bubbles: true }))
    await settle()
    expect(root.querySelector('[data-testid="date-order-warning"]')).toBeNull()
    expect(draft.value.implementDate).toBe('2026-10-01')

    saveBtn.click()
    await settle()
    expect(onSave).toHaveBeenCalledTimes(1)

    root.querySelector<HTMLButtonElement>('[data-testid="implement-date-clear"]')!.click()
    await settle()
    expect(draft.value.implementDate).toBe('')
    expect(warnSpy).not.toHaveBeenCalled()
  } finally {
    warnSpy.mockRestore()
    await nextTick()
    app.unmount()
    root.remove()
  }
})

it('支持绑定模板与封面版式角标展示、已删除模板告警、实时切换 metaMode、降级警告与切回默认清除版式', async () => {
  const logoUrl =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
  const groupCustomTpl: StandardTemplate = {
    id: 51,
    uid: '51111111-1111-4111-8111-111111111151',
    name: '定制协会团体模板',
    description: '',
    baseType: StandardType.GROUP,
    defaultStage: DocumentStage.WORKING_DRAFT,
    defaultMeta: {
      stdPrefix: 'T/ASSOC',
      issuer: '模板协会',
      icsCode: '35.240.99',
      proposer: '模板提出机构',
    },
    coverLayout: {
      logo: { dataUrl: logoUrl, position: 'top_left', widthMm: 22, heightMm: 10 },
      notice: { text: '协会专属声明', position: 'above_dates' },
      backCover: { enabled: true, title: '封底' },
      watermark: { enabled: true, kind: 'text', frequency: 'every' },
    },
    content: { type: 'doc', content: [] },
    source: 'human',
    readonly: false,
    revision: 1,
  }
  const nationalDowngradeTpl: StandardTemplate = {
    id: 52,
    uid: '52222222-2222-4222-8222-222222222252',
    name: '国标徽标降级模板',
    description: '',
    baseType: StandardType.NATIONAL,
    defaultStage: DocumentStage.WORKING_DRAFT,
    defaultMeta: { stdPrefix: 'GB/T' },
    coverLayout: {
      logo: { dataUrl: logoUrl, position: 'replace_mark', widthMm: 24, heightMm: 12 },
    },
    content: { type: 'doc', content: [] },
    source: 'human',
    readonly: false,
    revision: 1,
  }

  const warnSpy = vi.spyOn(ElMessage, 'warning').mockImplementation(() => ({ close: vi.fn() }) as never)
  const root = document.createElement('div')
  document.body.append(root)
  const draft = ref<DocumentSettingsDraft>({
    standardType: 'group',
    stage: 'review_draft',
    titleCn: '不可修改的中文名称',
    titleEn: '',
    standardNo: 'GB/T XXXXX—XXXX',
    icsCode: '',
    ccsCode: '',
    issuer: '已有发布单位',
    applicant: '',
    proposer: '',
    technicalCommittee: '',
    replaces: '',
    consistency: '',
    publishDate: '',
    implementDate: '',
    filingNo: '',
    industryName: '',
    regionName: '',
    coverDesignation: '',
    sourceTemplateUid: 'missing-deleted-tpl-uid',
    sourceTemplateName: '已删历史模板',
    coverLayout: {
      notice: { text: '历史声明保留', position: 'above_dates' },
    },
  })
  const dirty = ref(false)
  const app = createApp({
    setup: () => () => h(DocumentSettingsPanel, {
      draft: draft.value,
      dirty: dirty.value,
      saving: false,
      saveError: false,
      templates: [groupCustomTpl, nationalDowngradeTpl],
    }),
  })
  app.use(ElementPlus).mount(root)
  const settle = async () => {
    await nextTick()
    await new Promise((resolve) => setTimeout(resolve, 25))
    await nextTick()
  }

  try {
    await settle()
    // 1. Deleted bound template warning & cover preview layout badges
    const trigger = root.querySelector<HTMLButtonElement>('[data-testid="settings-template-picker-trigger"]')!
    expect(trigger.textContent).toContain('原模板已删除')
    expect(root.querySelector('[data-testid="settings-missing-template-hint"]')?.textContent).toContain('已删历史模板')
    expect(root.querySelector('[data-testid="settings-cover-layout-badges"]')?.textContent).toContain('含声明')

    // 2. Apply custom group template -> default fill_empty + metaMode radio visible
    trigger.click()
    await settle()
    document.querySelector<HTMLButtonElement>('[data-testid="settings-template-picker-type-group"]')!.click()
    await settle()
    document.querySelector<HTMLButtonElement>('[data-testid="settings-template-picker-tpl-51"]')!.click()
    dirty.value = true
    await settle()

    expect(trigger.textContent).toContain('定制协会团体模板')
    expect(root.querySelector('[data-testid="settings-missing-template-hint"]')).toBeNull()
    expect(root.querySelector('[data-testid="settings-template-meta-mode"]')).not.toBeNull()
    expect(root.querySelector('[data-testid="settings-cover-layout-badges"]')?.textContent).toContain('含封底')
    expect(root.querySelector('[data-testid="settings-cover-layout-badges"]')?.textContent).toContain('含水印')
    expect(draft.value).toMatchObject({
      titleCn: '不可修改的中文名称',
      stage: 'review_draft',
      standardNo: 'T/ASSOC XXXXX—XXXX',
      issuer: '已有发布单位',
      icsCode: '35.240.99',
      proposer: '模板提出机构',
    })

    // 3. Toggle metaMode: layout_only -> overwrite -> fill_empty without leaking stale fields
    const clickMode = async (mode: 'fill_empty' | 'layout_only' | 'overwrite') => {
      const radio = root.querySelector<HTMLElement>(`[data-testid="settings-meta-mode-${mode}"]`)!
      const input = radio.querySelector<HTMLInputElement>('input') ?? radio
      input.click()
      await settle()
    }
    await clickMode('layout_only')
    expect(draft.value).toMatchObject({
      standardNo: 'GB/T XXXXX—XXXX',
      issuer: '已有发布单位',
      icsCode: '',
      proposer: '',
    })
    await clickMode('overwrite')
    expect(draft.value).toMatchObject({
      titleCn: '不可修改的中文名称',
      standardNo: 'T/ASSOC XXXXX—XXXX',
      issuer: '模板协会',
      icsCode: '35.240.99',
      proposer: '模板提出机构',
    })
    await clickMode('fill_empty')
    expect(draft.value).toMatchObject({
      titleCn: '不可修改的中文名称',
      standardNo: 'T/ASSOC XXXXX—XXXX',
      issuer: '已有发布单位',
      icsCode: '35.240.99',
      proposer: '模板提出机构',
    })

    // 4. Applying national template with replace_mark triggers downgrade warning
    trigger.click()
    await settle()
    document.querySelector<HTMLButtonElement>('[data-testid="settings-template-picker-type-national"]')!.click()
    await settle()
    document.querySelector<HTMLButtonElement>('[data-testid="settings-template-picker-tpl-52"]')!.click()
    await settle()
    expect(warnSpy).toHaveBeenCalledTimes(1)
    expect(draft.value.coverLayout?.logo?.position).toBe('top_left')

    // 5. Reverting to builtin default clears coverLayout and binds builtin uid/name
    trigger.click()
    await settle()
    document.querySelector<HTMLButtonElement>('[data-testid="settings-template-picker-type-national"]')!.click()
    await settle()
    document.querySelector<HTMLButtonElement>('[data-testid="settings-template-picker-default-option"]')!.click()
    await settle()
    expect(draft.value.coverLayout).toBeUndefined()
    expect(draft.value.sourceTemplateUid).toBe('00000000-0000-4000-8000-000000000001')
    expect(draft.value.sourceTemplateName).toBe('国家标准模板')
    expect(root.querySelector('[data-testid="settings-cover-layout-badges"]')).toBeNull()
  } finally {
    warnSpy.mockRestore()
    await nextTick()
    app.unmount()
    root.remove()
  }
})

it('在存在 Pinia 且未传 templates prop 时自动调用 templateApi.list 并管理 SSE 订阅生命周期', async () => {
  const closed = vi.fn()
  const instances: Array<{ url: string; close: () => void }> = []
  class FakeEventSource {
    url: string
    onopen: (() => void) | null = null
    onerror: (() => void) | null = null
    addEventListener = vi.fn()
    close = () => { closed() }
    constructor(url: string) {
      this.url = url
      instances.push(this)
    }
  }
  vi.stubGlobal('EventSource', FakeEventSource)
  const listSpy = vi.spyOn(templateApi, 'list').mockResolvedValue({ data: [] } as never)

  const pinia = createPinia()
  setActivePinia(pinia)
  const root = document.createElement('div')
  document.body.append(root)
  const app = createApp({
    setup: () => () => h(DocumentSettingsPanel, {
      draft: {
        standardType: 'national',
        stage: 'working_draft',
        titleCn: '生命周期测试',
        titleEn: '',
        standardNo: '',
        icsCode: '',
        ccsCode: '',
        issuer: '',
        applicant: '',
        proposer: '',
        technicalCommittee: '',
        replaces: '',
        consistency: '',
        publishDate: '',
        implementDate: '',
        filingNo: '',
        industryName: '',
        regionName: '',
        coverDesignation: '',
      },
      dirty: false,
      saving: false,
      saveError: false,
    }),
  })
  app.use(pinia).use(ElementPlus).mount(root)
  await nextTick()
  await nextTick()

  try {
    expect(listSpy).toHaveBeenCalledTimes(1)
    expect(instances).toHaveLength(1)
    expect(closed).not.toHaveBeenCalled()
    app.unmount()
    expect(closed).toHaveBeenCalledTimes(1)
  } finally {
    listSpy.mockRestore()
    vi.unstubAllGlobals()
    root.remove()
  }
})

it('套用自定义模板后再手动修改字段，切换 metaMode 或换用另一自定义模板时保留手动编辑并仅回滚前模板引入值', async () => {
  const tplA: StandardTemplate = {
    id: 61,
    uid: '61111111-1111-4111-8111-111111111161',
    name: '团体模板A',
    description: '',
    baseType: StandardType.GROUP,
    defaultStage: DocumentStage.WORKING_DRAFT,
    defaultMeta: {
      issuer: '模板A协会',
      icsCode: '35.240',
      proposer: '模板A提出',
    },
    coverLayout: { notice: { text: 'A声明', position: 'above_dates' } },
    content: { type: 'doc', content: [] },
    source: 'human',
    readonly: false,
    revision: 1,
  }
  const tplB: StandardTemplate = {
    id: 62,
    uid: '62222222-2222-4222-8222-222222222262',
    name: '团体模板B',
    description: '',
    baseType: StandardType.GROUP,
    defaultStage: DocumentStage.WORKING_DRAFT,
    defaultMeta: {
      applicant: '模板B起草',
    },
    coverLayout: { notice: { text: 'B声明', position: 'above_dates' } },
    content: { type: 'doc', content: [] },
    source: 'human',
    readonly: false,
    revision: 1,
  }

  const root = document.createElement('div')
  document.body.append(root)
  const draft = ref<DocumentSettingsDraft>({
    standardType: 'national',
    stage: 'working_draft',
    titleCn: '保留手动编辑测试',
    titleEn: '',
    standardNo: 'GB/T 100—2026',
    icsCode: '',
    ccsCode: '',
    issuer: '原有发布单位',
    applicant: '',
    proposer: '',
    technicalCommittee: '',
    replaces: '',
    consistency: '',
    publishDate: '',
    implementDate: '',
    filingNo: '',
    industryName: '',
    regionName: '',
    coverDesignation: '',
  })
  const dirty = ref(false)
  const app = createApp({
    setup: () => () => h(DocumentSettingsPanel, {
      draft: draft.value,
      dirty: dirty.value,
      saving: false,
      saveError: false,
      templates: [tplA, tplB],
    }),
  })
  app.use(ElementPlus).mount(root)
  const settle = async () => {
    await nextTick()
    await new Promise((resolve) => setTimeout(resolve, 25))
    await nextTick()
  }
  const clickMode = async (mode: 'fill_empty' | 'layout_only' | 'overwrite') => {
    const radio = root.querySelector<HTMLElement>(`[data-testid="settings-meta-mode-${mode}"]`)!
    const input = radio.querySelector<HTMLInputElement>('input') ?? radio
    input.click()
    await settle()
  }
  const pickCustomTemplate = async (id: number) => {
    const trigger = root.querySelector<HTMLButtonElement>('[data-testid="settings-template-picker-trigger"]')!
    trigger.click()
    await settle()
    document.querySelector<HTMLButtonElement>('[data-testid="settings-template-picker-type-group"]')!.click()
    await settle()
    document.querySelector<HTMLButtonElement>(`[data-testid="settings-template-picker-tpl-${id}"]`)!.click()
    await settle()
  }

  try {
    await settle()
    // 1. Select custom group Template A (fill_empty)
    await pickCustomTemplate(61)
    dirty.value = true
    await settle()
    expect(draft.value).toMatchObject({
      standardType: 'group',
      issuer: '原有发布单位',
      icsCode: '35.240',
      proposer: '模板A提出',
      publishDate: '',
    })

    // 2. Manually edit publishDate, icsCode, and 标准类型名称
    draft.value.publishDate = '2026-06-01'
    draft.value.icsCode = '99.999'
    const designationInput = root.querySelector<HTMLInputElement>('input[aria-label="标准类型名称"]')!
    designationInput.value = '人工协会'
    designationInput.dispatchEvent(new Event('input', { bubbles: true }))
    await settle()
    expect(draft.value.coverDesignation).toBe('人工协会团体标准')

    // 3. Switch to layout_only: manual edits stay, untouched template-filled proposer rolls back
    await clickMode('layout_only')
    expect(draft.value).toMatchObject({
      publishDate: '2026-06-01',
      icsCode: '99.999',
      coverDesignation: '人工协会团体标准',
      issuer: '原有发布单位',
      proposer: '',
    })

    // 4. Switch to overwrite: manual publishDate stays, template issuer/icsCode/proposer apply
    await clickMode('overwrite')
    expect(draft.value).toMatchObject({
      publishDate: '2026-06-01',
      issuer: '模板A协会',
      icsCode: '35.240',
      proposer: '模板A提出',
    })

    // 5. Switch back to fill_empty: manual icsCode & original issuer restore, proposer fills
    await clickMode('fill_empty')
    expect(draft.value).toMatchObject({
      publishDate: '2026-06-01',
      icsCode: '99.999',
      issuer: '原有发布单位',
      proposer: '模板A提出',
      coverDesignation: '人工协会团体标准',
    })

    // 6. Switch to custom group Template B: manual edits stay, Template A's proposer rolls back, Template B's applicant applies
    await pickCustomTemplate(62)
    expect(draft.value).toMatchObject({
      publishDate: '2026-06-01',
      icsCode: '99.999',
      coverDesignation: '人工协会团体标准',
      issuer: '原有发布单位',
      proposer: '',
      applicant: '模板B起草',
    })
  } finally {
    await nextTick()
    app.unmount()
    root.remove()
  }
})

it('地方/行业模板仅预设 regionName 或 industryName 时，overwrite 模式下遵循模板推导称谓而不被手动称谓覆盖，切回 fill_empty/layout_only 仍保留手动值', async () => {
  const localTpl: StandardTemplate = {
    id: 71,
    uid: '71111111-1111-4111-8111-111111111171',
    name: '浙江地方标准模板',
    description: '',
    baseType: StandardType.LOCAL,
    defaultStage: DocumentStage.WORKING_DRAFT,
    defaultMeta: { regionName: '浙江省' },
    content: { type: 'doc', content: [] },
    source: 'human',
    readonly: false,
    revision: 1,
  }
  const industryTpl: StandardTemplate = {
    id: 72,
    uid: '72222222-2222-4222-8222-222222222272',
    name: '电子行业标准模板',
    description: '',
    baseType: StandardType.INDUSTRY,
    defaultStage: DocumentStage.WORKING_DRAFT,
    defaultMeta: { industryName: '电子' },
    content: { type: 'doc', content: [] },
    source: 'human',
    readonly: false,
    revision: 1,
  }

  const root = document.createElement('div')
  document.body.append(root)
  const draft = ref<DocumentSettingsDraft>({
    standardType: 'national',
    stage: 'working_draft',
    titleCn: '称谓覆盖优先级测试',
    titleEn: '',
    standardNo: '',
    icsCode: '',
    ccsCode: '',
    issuer: '',
    applicant: '',
    proposer: '',
    technicalCommittee: '',
    replaces: '',
    consistency: '',
    publishDate: '',
    implementDate: '',
    filingNo: '',
    industryName: '',
    regionName: '',
    coverDesignation: '',
  })
  const dirty = ref(false)
  const app = createApp({
    setup: () => () => h(DocumentSettingsPanel, {
      draft: draft.value,
      dirty: dirty.value,
      saving: false,
      saveError: false,
      templates: [localTpl, industryTpl],
    }),
  })
  app.use(ElementPlus).mount(root)
  const settle = async () => {
    await nextTick()
    await new Promise((resolve) => setTimeout(resolve, 25))
    await nextTick()
  }
  const clickMode = async (mode: 'fill_empty' | 'layout_only' | 'overwrite') => {
    const radio = root.querySelector<HTMLElement>(`[data-testid="settings-meta-mode-${mode}"]`)!
    const input = radio.querySelector<HTMLInputElement>('input') ?? radio
    input.click()
    await settle()
  }
  const pickCustomTemplate = async (type: 'local' | 'industry', id: number) => {
    const trigger = root.querySelector<HTMLButtonElement>('[data-testid="settings-template-picker-trigger"]')!
    trigger.click()
    await settle()
    document.querySelector<HTMLButtonElement>(`[data-testid="settings-template-picker-type-${type}"]`)!.click()
    await settle()
    document.querySelector<HTMLButtonElement>(`[data-testid="settings-template-picker-tpl-${id}"]`)!.click()
    await settle()
  }
  const setDesignation = async (value: string) => {
    const input = root.querySelector<HTMLInputElement>('input[aria-label="标准类型名称"]')!
    input.value = value
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await settle()
  }

  try {
    await settle()
    // 1. Local template with regionName only
    await pickCustomTemplate('local', 71)
    dirty.value = true
    await settle()
    await setDesignation('江苏省')
    expect(draft.value.regionName).toBe('江苏省')
    expect(draft.value.coverDesignation).toBe('江苏省地方标准')

    await clickMode('overwrite')
    expect(draft.value.regionName).toBe('浙江省')
    expect(draft.value.coverDesignation).toBe('浙江省地方标准')
    const savedLocalMeta = documentMetaFromSettingsDraft(
      { standardType: 'local', titleCn: '称谓覆盖优先级测试' },
      draft.value,
    )
    expect(savedLocalMeta.regionName).toBe('浙江省')
    expect(savedLocalMeta.coverDesignation).toBe('浙江省地方标准')

    await clickMode('fill_empty')
    expect(draft.value.regionName).toBe('江苏省')
    expect(draft.value.coverDesignation).toBe('江苏省地方标准')

    await clickMode('layout_only')
    expect(draft.value.regionName).toBe('江苏省')
    expect(draft.value.coverDesignation).toBe('江苏省地方标准')

    // 2. Industry template with industryName only
    await pickCustomTemplate('industry', 72)
    await setDesignation('机械')
    expect(draft.value.industryName).toBe('机械')
    expect(draft.value.coverDesignation).toBe('中华人民共和国机械行业标准')

    await clickMode('overwrite')
    expect(draft.value.industryName).toBe('电子')
    expect(draft.value.coverDesignation).toBe('中华人民共和国电子行业标准')

    await clickMode('fill_empty')
    expect(draft.value.industryName).toBe('机械')
    expect(draft.value.coverDesignation).toBe('中华人民共和国机械行业标准')
  } finally {
    await nextTick()
    app.unmount()
    root.remove()
  }
})
