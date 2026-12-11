// @vitest-environment happy-dom
import { createApp, h, nextTick, ref } from 'vue'
import ElementPlus, { ElMessage } from 'element-plus'
import { expect, it, vi } from 'vitest'
import DocumentSettingsPanel from './DocumentSettingsPanel.vue'
import type { DocumentSettingsDraft } from '@/utils/documentSettings'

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
    const selector = root.querySelector<HTMLElement>('#settings-basic .el-select__wrapper')!
    expect(selector).not.toBeNull()
    selector.click()
    await settle()
    const option = [...document.querySelectorAll<HTMLElement>('.el-select-dropdown__item')]
      .find((item) => item.textContent?.includes(name))!
    expect(option).not.toBeNull()
    option.click()
    await settle()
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
