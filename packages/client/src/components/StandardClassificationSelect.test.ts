// @vitest-environment happy-dom
import { createApp, h, nextTick, ref } from 'vue'
import ElementPlus from 'element-plus'
import { describe, expect, it } from 'vitest'
import StandardClassificationSelect from './StandardClassificationSelect.vue'

describe('StandardClassificationSelect 三级级联分类选择组件', () => {
  const settle = async () => {
    await nextTick()
    await new Promise((resolve) => setTimeout(resolve, 25))
    await nextTick()
  }

  it('ICS 支持三级目录逐级展开、末级直选与二/一级左侧单选圆圈选中', async () => {
    const root = document.createElement('div')
    document.body.append(root)
    const value = ref('')
    const app = createApp({
      setup: () => () => h(StandardClassificationSelect, {
        modelValue: value.value,
        scheme: 'ics',
        testId: 'test-ics',
        'onUpdate:modelValue': (v: string) => { value.value = v },
      }),
    })
    app.use(ElementPlus).mount(root)
    await settle()

    try {
      const toggle = root.querySelector<HTMLButtonElement>('[data-testid="test-ics-toggle"]')!
      expect(toggle).not.toBeNull()
      toggle.click()
      await settle()

      // 初始仅展开第 1 列（40 个大类）
      const col1 = document.querySelector<HTMLElement>('[data-testid="test-ics-col-1"]')!
      expect(col1).not.toBeNull()
      expect(document.querySelector('[data-testid="test-ics-col-2"]')).toBeNull()
      expect(document.querySelector('[data-testid="test-ics-col-3"]')).toBeNull()

      // 点击大类 01 展开第 2 列
      col1.querySelector<HTMLElement>('[data-code="01"]')!.click()
      await settle()
      const col2 = document.querySelector<HTMLElement>('[data-testid="test-ics-col-2"]')!
      expect(col2).not.toBeNull()
      expect(document.querySelector('[data-testid="test-ics-col-3"]')).toBeNull()

      // 点击二级 01.040 展开第 3 列
      col2.querySelector<HTMLElement>('[data-code="01.040"]')!.click()
      await settle()
      const col3 = document.querySelector<HTMLElement>('[data-testid="test-ics-col-3"]')!
      expect(col3).not.toBeNull()

      // 点击三级末级节点 01.040.01 完成选中并收起弹窗
      col3.querySelector<HTMLElement>('[data-code="01.040.01"]')!.click()
      await settle()
      expect(value.value).toBe('01.040.01')
      expect(root.querySelector('[data-testid="test-ics-hint"]')?.textContent).toContain('01.040 词汇')

      // 再次打开应自动回显并展开对应的三级路径
      toggle.click()
      await settle()
      expect(document.querySelector('[data-testid="test-ics-col-3"]')).not.toBeNull()

      // 点击二级 01.040 的单选圆圈可直接选中二级分类本身
      const radio01040 = document.querySelector<HTMLButtonElement>('[data-testid="test-ics-radio-01.040"]')!
      expect(radio01040).not.toBeNull()
      radio01040.click()
      await settle()
      expect(value.value).toBe('01.040')

      // 点击无下级子类的二级叶子 01.120 可直接选中
      toggle.click()
      await settle()
      document.querySelector<HTMLElement>('[data-testid="test-ics-col-1"] [data-code="01"]')!.click()
      await settle()
      document.querySelector<HTMLElement>('[data-testid="test-ics-col-2"] [data-code="01.120"]')!.click()
      await settle()
      expect(value.value).toBe('01.120')
      expect(root.querySelector('[data-testid="test-ics-hint"]')?.textContent).toContain('标准化总则')
    } finally {
      app.unmount()
      root.remove()
    }
  })

  it('CCS 支持三级逐级展开且一/二级不可直选，仅三级类目带单选圆圈可选中', async () => {
    const root = document.createElement('div')
    document.body.append(root)
    const value = ref('L 70')
    const app = createApp({
      setup: () => () => h(StandardClassificationSelect, {
        modelValue: value.value,
        scheme: 'ccs',
        testId: 'test-ccs-tree',
        'onUpdate:modelValue': (v: string) => { value.value = v },
      }),
    })
    app.use(ElementPlus).mount(root)
    await settle()

    try {
      // 带初始值打开应自动展开至三级列
      root.querySelector<HTMLButtonElement>('[data-testid="test-ccs-tree-toggle"]')!.click()
      await settle()
      const col1 = document.querySelector<HTMLElement>('[data-testid="test-ccs-tree-col-1"]')!
      const col2 = document.querySelector<HTMLElement>('[data-testid="test-ccs-tree-col-2"]')!
      const col3 = document.querySelector<HTMLElement>('[data-testid="test-ccs-tree-col-3"]')!
      expect(col1).not.toBeNull()
      expect(col2).not.toBeNull()
      expect(col3).not.toBeNull()
      expect(document.querySelector('[data-testid="test-ccs-tree-radio-L"]')).toBeNull()
      expect(document.querySelector('[data-testid="test-ccs-tree-radio-L 70/84"]')).toBeNull()
      expect(document.querySelector('[data-testid="test-ccs-tree-radio-L 70"]')).not.toBeNull()

      // 切换大类 A -> 二级 A 00/09 -> 选中 A 00
      col1.querySelector<HTMLElement>('[data-code="A"]')!.click()
      await settle()
      expect(document.querySelector('[data-testid="test-ccs-tree-col-3"]')).toBeNull()
      document.querySelector<HTMLElement>('[data-testid="test-ccs-tree-col-2"] [data-code="A 00/09"]')!.click()
      await settle()
      document.querySelector<HTMLElement>('[data-testid="test-ccs-tree-col-3"] [data-code="A 00"]')!.click()
      await settle()

      expect(value.value).toBe('A 00')
      expect(root.querySelector('[data-testid="test-ccs-tree-hint"]')?.textContent).toContain('标准化、质量管理')
    } finally {
      app.unmount()
      root.remove()
    }
  })

  it('支持关键词检索、Esc 还原未提交搜索词、手动输入与历史 CCS 一键规范化', async () => {
    const root = document.createElement('div')
    document.body.append(root)
    const value = ref('L70')
    const app = createApp({
      setup: () => () => h(StandardClassificationSelect, {
        modelValue: value.value,
        scheme: 'ccs',
        testId: 'test-ccs',
        'onUpdate:modelValue': (v: string) => { value.value = v },
      }),
    })
    app.use(ElementPlus).mount(root)
    await settle()

    try {
      // 保留历史非标准 CCS 分类号并支持一键规范化
      expect(value.value).toBe('L70')
      const hint = root.querySelector('[data-testid="test-ccs-hint"]')!
      expect(hint.textContent).toContain('L 70')
      expect(hint.textContent).toContain('信息处理技术综合')

      root.querySelector<HTMLButtonElement>('[data-testid="test-ccs-normalize"]')!.click()
      await settle()
      expect(value.value).toBe('L 70')
      expect(root.querySelector('[data-testid="test-ccs-normalize"]')).toBeNull()

      // 输入关键词检索，按 Esc 取消应还原原值
      const input = root.querySelector<HTMLInputElement>('[data-testid="test-ccs-input"] input, [data-testid="test-ccs"] input')!
      input.focus()
      input.value = '软件工程'
      input.dispatchEvent(new Event('input', { bubbles: true }))
      await settle()

      const searchList = document.querySelector<HTMLElement>('[data-testid="test-ccs-search-list"]')!
      expect(searchList).not.toBeNull()
      expect(searchList.textContent).toContain('L 77')

      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
      await settle()
      expect(value.value).toBe('L 70')
      expect(input.value).toBe('L 70')

      // 支持从检索结果点击选中与保留合规新号
      input.focus()
      input.value = '软件工程'
      input.dispatchEvent(new Event('input', { bubbles: true }))
      await settle()
      document.querySelector<HTMLElement>('[data-testid="test-ccs-search-list"] [data-code="L 77"]')!.click()
      await settle()
      expect(value.value).toBe('L 77')

      // 手动输入未收录但合规的新增分类号
      input.focus()
      input.value = 'Z 98'
      input.dispatchEvent(new Event('input', { bubbles: true }))
      await settle()
      document.querySelector<HTMLButtonElement>('[data-testid="test-ccs-use-custom"]')!.click()
      await settle()
      expect(value.value).toBe('Z 98')
      expect(root.querySelector('[data-testid="test-ccs-hint"]')?.textContent).toContain('格式符合规范')
    } finally {
      app.unmount()
      root.remove()
    }
  })

  it('中文检索按 Enter 优先选中目录匹配项，支持方向键切换，禁止将非编码检索词写入分类号', async () => {
    const root = document.createElement('div')
    document.body.append(root)
    const scheme = ref<'ics' | 'ccs'>('ics')
    const value = ref('')
    const app = createApp({
      setup: () => () => h(StandardClassificationSelect, {
        modelValue: value.value,
        scheme: scheme.value,
        testId: 'test-kbd',
        'onUpdate:modelValue': (v: string) => { value.value = v },
      }),
    })
    app.use(ElementPlus).mount(root)
    await settle()

    try {
      const input = root.querySelector<HTMLInputElement>('[data-testid="test-kbd-input"] input, [data-testid="test-kbd"] input')!

      // 1. 输入中文检索并按 Enter（Codex 评审复现场景）应选中 35.240.99 而非中文文本
      input.focus()
      input.value = '信息技术在其他领域中的应用'
      input.dispatchEvent(new Event('input', { bubbles: true }))
      await settle()
      expect(document.querySelector('[data-testid="test-kbd-use-custom"]')).toBeNull()

      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
      await settle()
      expect(value.value).toBe('35.240.99')

      // 2. 多条匹配结果时支持 ArrowDown + Enter 选中第二项
      input.focus()
      input.value = '信息技术在'
      input.dispatchEvent(new Event('input', { bubbles: true }))
      await settle()
      const items = [...document.querySelectorAll<HTMLElement>('[data-testid="test-kbd-search-list"] .cascader-search-item')]
      expect(items.length).toBeGreaterThan(1)
      const secondCode = items[1]!.dataset.code!
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))
      await settle()
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
      await settle()
      expect(value.value).toBe(secondCode)

      // 3. 输入无匹配的非编码中文词后按 Enter 不应覆盖现有值，也不显示手动编码按钮
      input.focus()
      input.value = '不存在的分类关键词'
      input.dispatchEvent(new Event('input', { bubbles: true }))
      await settle()
      expect(document.querySelector('[data-testid="test-kbd-use-custom"]')).toBeNull()
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
      await settle()
      expect(value.value).toBe(secondCode)

      // 4. 输入未收录但符合 ICS 格式的编码按 Enter 应允许提交
      input.focus()
      input.value = '99.999'
      input.dispatchEvent(new Event('input', { bubbles: true }))
      await settle()
      expect(document.querySelector('[data-testid="test-kbd-use-custom"]')).not.toBeNull()
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
      await settle()
      expect(value.value).toBe('99.999')

      // 5. 切换为 CCS：中文搜索回车选中 L 77，无空格新编码 Z98 回车规范为 Z 98
      scheme.value = 'ccs'
      value.value = ''
      await settle()

      const ccsInput = root.querySelector<HTMLInputElement>('[data-testid="test-kbd-input"] input, [data-testid="test-kbd"] input')!
      ccsInput.focus()
      ccsInput.value = '软件工程'
      ccsInput.dispatchEvent(new Event('input', { bubbles: true }))
      await settle()
      expect(document.querySelector('[data-testid="test-kbd-use-custom"]')).toBeNull()
      ccsInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
      await settle()
      expect(value.value).toBe('L 77')

      ccsInput.focus()
      ccsInput.value = 'Z98'
      ccsInput.dispatchEvent(new Event('input', { bubbles: true }))
      await settle()
      expect(document.querySelector('[data-testid="test-kbd-use-custom"]')).not.toBeNull()
      ccsInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
      await settle()
      expect(value.value).toBe('Z 98')
    } finally {
      app.unmount()
      root.remove()
    }
  })
})
