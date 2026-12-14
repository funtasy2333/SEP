// @vitest-environment happy-dom
import { createApp, h, nextTick, ref } from 'vue'
import ElementPlus from 'element-plus'
import { describe, expect, it } from 'vitest'
import StandardDateInput, { type DateInputValidationState } from './StandardDateInput.vue'

describe('StandardDateInput [年]-[月]-[日] 分段输入组件', () => {
  const inputSeg = async (el: HTMLInputElement, value: string) => {
    el.value = value
    el.dispatchEvent(new Event('input', { bubbles: true }))
    await nextTick()
  }

  it('分段填写自动补零输出 YYYY-MM-DD，并校验真实日历日期与非完整日期', async () => {
    const root = document.createElement('div')
    document.body.append(root)
    const value = ref('')
    let latestValidation = null as DateInputValidationState | null
    const app = createApp({
      setup: () => () => h(StandardDateInput, {
        modelValue: value.value,
        label: '发布日期',
        testIdPrefix: 'pub',
        'onUpdate:modelValue': (v: string) => { value.value = v },
        onValidationChange: (state: DateInputValidationState) => { latestValidation = state },
      }),
    })
    app.use(ElementPlus).mount(root)
    await nextTick()

    try {
      const year = root.querySelector<HTMLInputElement>('[data-testid="pub-year"]')!
      const month = root.querySelector<HTMLInputElement>('[data-testid="pub-month"]')!
      const day = root.querySelector<HTMLInputElement>('[data-testid="pub-day"]')!

      await inputSeg(year, '2026')
      expect(latestValidation?.blocking).toBe(true)
      expect(latestValidation?.status).toBe('incomplete')

      await inputSeg(month, '3')
      await inputSeg(day, '5')
      expect(value.value).toBe('2026-03-05')
      expect(latestValidation).toMatchObject({ valid: true, blocking: false, status: 'valid' })

      // 拦截 2 月 30 日
      await inputSeg(month, '02')
      await inputSeg(day, '30')
      expect(latestValidation).toMatchObject({ valid: false, blocking: true, status: 'invalid' })
      expect(root.querySelector('[data-testid="pub-error"]')?.textContent).toContain('2026 年 2 月有效日期为 1–28 日')

      // 闰年 2 月 29 日有效，平年 2 月 29 日无效
      await inputSeg(year, '2024')
      await inputSeg(day, '29')
      expect(value.value).toBe('2024-02-29')
      expect(latestValidation).toMatchObject({ valid: true, blocking: false, status: 'valid' })

      // 一键清空回落空字符串
      root.querySelector<HTMLButtonElement>('[data-testid="pub-clear"]')!.click()
      await nextTick()
      expect(value.value).toBe('')
      expect(latestValidation).toMatchObject({ valid: true, blocking: false, status: 'empty' })
    } finally {
      app.unmount()
      root.remove()
    }
  })

  it('保留历史非标准日期并提供一键规范化，支持整串粘贴及外部重置同步', async () => {
    const root = document.createElement('div')
    document.body.append(root)
    const value = ref('2026/10/1')
    let latestValidation = null as DateInputValidationState | null
    const app = createApp({
      setup: () => () => h(StandardDateInput, {
        modelValue: value.value,
        label: '实施日期',
        testIdPrefix: 'impl',
        'onUpdate:modelValue': (v: string) => { value.value = v },
        onValidationChange: (state: DateInputValidationState) => { latestValidation = state },
      }),
    })
    app.use(ElementPlus).mount(root)
    await nextTick()

    try {
      // 历史值不阻塞且原样保留
      expect(value.value).toBe('2026/10/1')
      expect(latestValidation).toMatchObject({ blocking: false, status: 'legacy' })
      expect(root.querySelector('[data-testid="impl-legacy"]')?.textContent).toContain('2026/10/1')

      // 一键转为标准 YYYY-MM-DD
      root.querySelector<HTMLButtonElement>('[data-testid="impl-normalize"]')!.click()
      await nextTick()
      expect(value.value).toBe('2026-10-01')
      expect(root.querySelector('[data-testid="impl-year"]')?.getAttribute('value') ?? root.querySelector<HTMLInputElement>('[data-testid="impl-year"]')?.value).toBe('2026')
      expect(root.querySelector<HTMLInputElement>('[data-testid="impl-month"]')?.value).toBe('10')
      expect(root.querySelector<HTMLInputElement>('[data-testid="impl-day"]')?.value).toBe('01')

      // 粘贴 2027.4.5
      const yearInput = root.querySelector<HTMLInputElement>('[data-testid="impl-year"]')!
      const pasteEvent = new Event('paste', { bubbles: true, cancelable: true }) as ClipboardEvent
      Object.defineProperty(pasteEvent, 'clipboardData', {
        value: { getData: () => '2027.4.5' },
      })
      yearInput.dispatchEvent(pasteEvent)
      await nextTick()
      expect(value.value).toBe('2027-04-05')

      // 外部重置为空
      value.value = ''
      await nextTick()
      expect(yearInput.value).toBe('')
      expect(root.querySelector<HTMLInputElement>('[data-testid="impl-month"]')?.value).toBe('')
      expect(root.querySelector<HTMLInputElement>('[data-testid="impl-day"]')?.value).toBe('')
    } finally {
      app.unmount()
      root.remove()
    }
  })
})
