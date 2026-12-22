// @vitest-environment happy-dom
import { createApp, h, nextTick, ref } from 'vue'
import ElementPlus from 'element-plus'
import { describe, expect, it, vi } from 'vitest'
import {
  BUILTIN_TEMPLATES,
  DocumentStage,
  StandardType,
  type StandardTemplate,
} from '@ses/shared'
import StandardTemplatePicker from './StandardTemplatePicker.vue'

const SAMPLE_LOGO =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='

function makeCustomTemplate(overrides: Partial<StandardTemplate> = {}): StandardTemplate {
  return {
    id: 101,
    uid: '11111111-1111-4111-8111-111111111101',
    name: '智慧城市团体模板',
    description: '用于团体标准起草',
    baseType: StandardType.GROUP,
    defaultStage: DocumentStage.WORKING_DRAFT,
    defaultMeta: {
      stdPrefix: 'T/SCIA',
    },
    coverLayout: {
      logo: { dataUrl: SAMPLE_LOGO, position: 'top_left', widthMm: 24, heightMm: 12 },
      notice: { text: '内部审校稿', position: 'above_dates' },
      backCover: { enabled: true, title: '封底' },
      watermark: { enabled: true, kind: 'text', frequency: 'every' },
    },
    content: { type: 'doc', content: [] },
    source: 'human',
    readonly: false,
    revision: 1,
    ...overrides,
  }
}

async function settle() {
  await nextTick()
  await new Promise((resolve) => setTimeout(resolve, 20))
  await nextTick()
}

describe('StandardTemplatePicker', () => {
  it('无自定义模板的类别不显示计数与箭头，悬停不展开右栏，单击直选内置模板并关闭弹层', async () => {
    const root = document.createElement('div')
    document.body.append(root)
    const onSelect = vi.fn()
    const app = createApp({
      setup: () => () =>
        h(StandardTemplatePicker, {
          standardType: 'national',
          templates: [...BUILTIN_TEMPLATES, makeCustomTemplate()],
          testId: 'picker',
          onSelect,
        }),
    })
    app.use(ElementPlus).mount(root)
    await settle()

    try {
      const trigger = root.querySelector<HTMLButtonElement>('[data-testid="picker-trigger"]')!
      expect(trigger.textContent).toContain('国家标准')
      expect(trigger.textContent).toContain('默认模板')
      trigger.click()
      await settle()

      // Starts single-column because 'national' has 0 custom templates
      expect(document.querySelector('[data-testid="picker-col-templates"]')).toBeNull()
      expect(document.querySelector('[data-testid="picker-count-national"]')).toBeNull()
      const natBtn = document.querySelector<HTMLButtonElement>('[data-testid="picker-type-national"]')!
      expect(natBtn.querySelector('.stp-type-arrow')).toBeNull()

      const industryBtn = document.querySelector<HTMLButtonElement>('[data-testid="picker-type-industry"]')!
      expect(document.querySelector('[data-testid="picker-count-industry"]')).toBeNull()
      expect(industryBtn.querySelector('.stp-type-arrow')).toBeNull()

      industryBtn.dispatchEvent(new MouseEvent('mouseenter', { bubbles: true }))
      industryBtn.dispatchEvent(new FocusEvent('focus', { bubbles: true }))
      await settle()
      expect(document.querySelector('[data-testid="picker-col-templates"]')).toBeNull()

      industryBtn.click()
      await settle()
      expect(onSelect).toHaveBeenCalledTimes(1)
      expect(onSelect.mock.calls[0]?.[0]).toMatchObject({
        standardType: 'industry',
        isCustom: false,
      })
      expect(onSelect.mock.calls[0]?.[0].template.readonly).toBe(true)
      expect(trigger.getAttribute('aria-expanded')).toBe('false')
    } finally {
      app.unmount()
      root.remove()
    }
  })

  it('有自定义模板的类别显示计数与箭头，展开右栏展示原模板名与版式标签，支持设置页清除警告与 ≥6 条筛选', async () => {
    const root = document.createElement('div')
    document.body.append(root)
    const customs = [
      makeCustomTemplate(),
      ...Array.from({ length: 5 }, (_, idx) =>
        makeCustomTemplate({
          id: 200 + idx,
          uid: `11111111-1111-4111-8111-11111111120${idx}`,
          name: `协会专用模板${idx + 1}`,
          defaultMeta: { stdPrefix: `T/ASSOC${idx + 1}` },
          coverLayout: undefined,
        }),
      ),
    ]
    const onSelect = vi.fn()
    const app = createApp({
      setup: () => () =>
        h(StandardTemplatePicker, {
          standardType: 'group',
          templateId: customs[0]!.uid,
          templates: [...BUILTIN_TEMPLATES, ...customs],
          mode: 'settings',
          hasActiveCustomLayout: true,
          testId: 'picker',
          onSelect,
        }),
    })
    app.use(ElementPlus).mount(root)
    await settle()

    try {
      const trigger = root.querySelector<HTMLButtonElement>('[data-testid="picker-trigger"]')!
      expect(trigger.textContent).toContain('团体标准')
      expect(trigger.textContent).toContain('智慧城市团体模板')
      expect(trigger.textContent).toContain('自定义')

      trigger.click()
      await settle()

      // Opens directly into 2 columns because current category has custom templates
      const rightCol = document.querySelector<HTMLElement>('[data-testid="picker-col-templates"]')!
      expect(rightCol).not.toBeNull()
      expect(document.querySelector('[data-testid="picker-count-group"]')?.textContent?.trim()).toBe('6')
      expect(document.querySelector('[data-testid="picker-type-group"] .stp-type-arrow')).not.toBeNull()

      // Default option shows clear-layout warning in settings mode
      expect(document.querySelector('[data-testid="picker-default-option"]')?.textContent).toContain(
        '切回将清除自定义封面版式',
      )

      // Custom option displays raw name without suffix + tags
      const tplBtn = document.querySelector<HTMLButtonElement>('[data-testid="picker-tpl-101"]')!
      expect(tplBtn.querySelector('.stp-tpl-name')?.textContent?.trim()).toBe('智慧城市团体模板')
      expect(tplBtn.textContent).not.toContain('（团体标准 · 自定义）')
      expect(tplBtn.textContent).toContain('T/SCIA')
      expect(tplBtn.textContent).toContain('含徽标')
      expect(tplBtn.textContent).toContain('含声明')
      expect(tplBtn.textContent).toContain('含封底')
      expect(tplBtn.textContent).toContain('含水印')

      // >= 6 custom templates shows filter input
      const filterInput = document.querySelector<HTMLInputElement>('[data-testid="picker-filter"] input, input[data-testid="picker-filter"]')!
      expect(filterInput).not.toBeNull()
      filterInput.value = 'ASSOC3'
      filterInput.dispatchEvent(new Event('input', { bubbles: true }))
      await settle()
      expect(document.querySelector('[data-testid="picker-tpl-101"]')).toBeNull()
      const filteredBtn = document.querySelector<HTMLButtonElement>('[data-testid="picker-tpl-202"]')!
      expect(filteredBtn).not.toBeNull()
      filteredBtn.click()
      await settle()
      expect(onSelect).toHaveBeenCalledTimes(1)
      expect(onSelect.mock.calls[0]?.[0]).toMatchObject({
        standardType: 'group',
        isCustom: true,
      })
      expect(onSelect.mock.calls[0]?.[0].template.uid).toBe(customs[3]!.uid)
    } finally {
      app.unmount()
      root.remove()
    }
  })

  it('支持已删除模板告警、loading 状态防闪烁、未知旧类型展示以及 Escape 关闭弹层', async () => {
    const root = document.createElement('div')
    document.body.append(root)
    const loading = ref(true)
    const standardType = ref('group')
    const templateId = ref('99999999-9999-4999-8999-999999999999')
    const templateName = ref('已删除旧协会模板')

    const app = createApp({
      setup: () => () =>
        h(StandardTemplatePicker, {
          standardType: standardType.value,
          templateId: templateId.value,
          templateName: templateName.value,
          templates: [...BUILTIN_TEMPLATES],
          loading: loading.value,
          testId: 'picker',
        }),
    })
    app.use(ElementPlus).mount(root)
    await settle()

    try {
      const trigger = root.querySelector<HTMLButtonElement>('[data-testid="picker-trigger"]')!
      // While loading, shows neutral custom badge instead of deleted warning
      expect(trigger.textContent).toContain('已删除旧协会模板')
      expect(trigger.textContent).toContain('自定义')
      expect(trigger.textContent).not.toContain('原模板已删除')

      // Once loaded, missing custom template shows deleted warning
      loading.value = false
      await settle()
      expect(trigger.textContent).toContain('原模板已删除')

      // Unknown legacy standardType
      standardType.value = 'legacy_custom_type'
      await settle()
      expect(trigger.textContent).toContain('未知旧类型（legacy_custom_type）')

      // Escape closes popover
      trigger.click()
      await settle()
      expect(trigger.getAttribute('aria-expanded')).toBe('true')
      const panel = document.querySelector<HTMLElement>('[data-testid="picker-panel"]')!
      panel.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
      await settle()
      expect(trigger.getAttribute('aria-expanded')).toBe('false')
    } finally {
      app.unmount()
      root.remove()
    }
  })
})
