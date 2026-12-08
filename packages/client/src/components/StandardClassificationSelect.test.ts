// @vitest-environment happy-dom
import { createApp, h, nextTick, ref } from 'vue'
import ElementPlus from 'element-plus'
import { describe, expect, it } from 'vitest'
import StandardClassificationSelect from './StandardClassificationSelect.vue'

describe('StandardClassificationSelect 分类号选择组件', () => {
  const settle = async () => {
    await nextTick()
    await new Promise((resolve) => setTimeout(resolve, 20))
    await nextTick()
  }

  it('支持按分类号与中文名称检索、大类筛选、选中回写与一键清空', async () => {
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
      const wrapper = root.querySelector<HTMLElement>('[data-testid="test-ics"] .el-select__wrapper')!
      expect(wrapper).not.toBeNull()
      wrapper.click()
      await settle()

      // 按大类筛选：切换到 35 信息技术
      const majorSelect = document.querySelector<HTMLSelectElement>('[data-testid="test-ics-major-filter"]')!
      expect(majorSelect).not.toBeNull()
      majorSelect.value = '35'
      majorSelect.dispatchEvent(new Event('change', { bubbles: true }))
      await settle()

      // 按中文关键词检索
      const input = root.querySelector<HTMLInputElement>('[data-testid="test-ics"] input')!
      input.value = '其他领域中的应用'
      input.dispatchEvent(new Event('input', { bubbles: true }))
      await settle()

      const option = [...document.querySelectorAll<HTMLElement>('.el-select-dropdown__item')]
        .find((el) => el.textContent?.includes('35.240.99'))!
      expect(option).not.toBeNull()
      option.click()
      await settle()

      expect(value.value).toBe('35.240.99')
      expect(root.querySelector('[data-testid="test-ics-hint"]')?.textContent).toContain('信息技术在其他领域中的应用')

      // 清空
      value.value = ''
      await settle()
      expect(root.querySelector('[data-testid="test-ics-hint"]')?.textContent).toContain('国际标准分类号')
    } finally {
      app.unmount()
      root.remove()
    }
  })

  it('保留历史非标准 CCS 分类号并支持一键规范化，自定义新号格式有效时不误报', async () => {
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
      // 未主动编辑时不静默改写旧值
      expect(value.value).toBe('L70')
      const hint = root.querySelector('[data-testid="test-ccs-hint"]')!
      expect(hint.textContent).toContain('L 70')
      expect(hint.textContent).toContain('信息处理技术综合')

      const normalizeBtn = root.querySelector<HTMLButtonElement>('[data-testid="test-ccs-normalize"]')!
      expect(normalizeBtn).not.toBeNull()
      normalizeBtn.click()
      await settle()

      expect(value.value).toBe('L 70')
      expect(root.querySelector('[data-testid="test-ccs-normalize"]')).toBeNull()
      expect(root.querySelector('[data-testid="test-ccs-hint"]')?.textContent).toContain('信息处理技术综合')

      // 未收录但符合格式的新增分类号应保留且提示格式合法
      value.value = 'Z 98'
      await settle()
      expect(root.querySelector('[data-testid="test-ccs-hint"]')?.textContent).toContain('格式符合规范')
    } finally {
      app.unmount()
      root.remove()
    }
  })
})
