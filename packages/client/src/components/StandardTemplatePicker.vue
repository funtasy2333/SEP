<template>
  <div class="stp-field" :data-testid="resolvedTestId">
    <el-popover
      :visible="popoverVisible"
      role="dialog"
      placement="bottom-start"
      :width="popoverWidth"
      :show-arrow="false"
      :offset="6"
      popper-class="ses-template-picker-popper"
    >
      <template #reference>
        <button
          ref="triggerRef"
          type="button"
          class="stp-trigger"
          :class="{
            'is-open': popoverVisible,
            'is-disabled': disabled,
            'is-warning': isMissingTemplate || isUnknownLegacyType,
          }"
          :aria-label="ariaLabel || '标准类别与模板'"
          :disabled="disabled"
          :data-testid="`${resolvedTestId}-trigger`"
          @click="togglePopover"
          @keydown="handleTriggerKeydown"
        >
          <span class="stp-trigger-glyph" :class="{ 'is-legacy': isUnknownLegacyType }">
            {{ isUnknownLegacyType ? '旧' : (currentTypeDef?.glyph ?? '标') }}
          </span>

          <span class="stp-trigger-content">
            <template v-if="isUnknownLegacyType">
              <span class="stp-trigger-main">未知旧类型（{{ standardType || '空值' }}）</span>
            </template>
            <template v-else-if="isMissingTemplate">
              <span class="stp-trigger-type">{{ currentTypeName }}</span>
              <span class="stp-trigger-sep" aria-hidden="true">/</span>
              <span class="stp-trigger-name">{{ templateName || '已删除模板' }}</span>
              <span class="stp-badge is-warn">原模板已删除</span>
            </template>
            <template v-else-if="loading && !isBuiltinBinding && !matchedCustomTemplate">
              <span class="stp-trigger-type">{{ currentTypeName }}</span>
              <span class="stp-trigger-sep" aria-hidden="true">/</span>
              <span class="stp-trigger-name">{{ templateName || '自定义模板' }}</span>
              <span class="stp-badge is-custom">自定义</span>
            </template>
            <template v-else-if="matchedCustomTemplate">
              <span class="stp-trigger-type">{{ currentTypeName }}</span>
              <span class="stp-trigger-sep" aria-hidden="true">/</span>
              <span class="stp-trigger-name">{{ matchedCustomTemplate.name }}</span>
              <span class="stp-badge is-custom">自定义</span>
            </template>
            <template v-else>
              <span class="stp-trigger-type">{{ currentTypeName }}</span>
              <span class="stp-trigger-hint">默认模板</span>
            </template>
          </span>

          <el-icon class="stp-trigger-caret" :class="{ 'is-open': popoverVisible }" aria-hidden="true">
            <ArrowDown />
          </el-icon>
        </button>
      </template>

      <div
        ref="popperRef"
        class="stp-panel"
        :class="{ 'has-right-col': showRightColumn }"
        :data-testid="`${resolvedTestId}-panel`"
        @mousedown.stop
        @keydown.esc.stop.prevent="closePopover(true)"
      >
        <div
          ref="leftColRef"
          role="listbox"
          aria-label="标准类别"
          class="stp-col stp-col-types"
          :data-testid="`${resolvedTestId}-col-types`"
          @keydown="handleLeftColKeydown"
        >
          <button
            v-for="t in TYPE_DEFS"
            :key="t.id"
            type="button"
            role="option"
            class="stp-type-item"
            :class="{
              'is-selected': !isUnknownLegacyType && standardType === t.id,
              'is-expanded': expandedType === t.id && customCountByType(t.id) > 0,
            }"
            :aria-selected="!isUnknownLegacyType && standardType === t.id"
            :aria-expanded="customCountByType(t.id) > 0 ? expandedType === t.id : undefined"
            :data-type="t.id"
            :data-testid="`${resolvedTestId}-type-${t.id}`"
            @mouseenter="handleTypeHover(t.id)"
            @focus="handleTypeFocus(t.id)"
            @click="handleTypeClick(t.id)"
          >
            <span class="stp-type-glyph">{{ t.glyph }}</span>
            <span class="stp-type-info">
              <span class="stp-type-name">{{ t.name }}</span>
              <span class="stp-type-code">{{ t.code }}</span>
            </span>
            <template v-if="customCountByType(t.id) > 0">
              <span class="stp-type-count" :data-testid="`${resolvedTestId}-count-${t.id}`">
                {{ customCountByType(t.id) }}
              </span>
              <el-icon class="stp-type-arrow" aria-hidden="true">
                <ArrowRight />
              </el-icon>
            </template>
          </button>
        </div>

        <div
          v-if="showRightColumn && expandedTypeDef"
          ref="rightColRef"
          class="stp-col stp-col-templates"
          :data-testid="`${resolvedTestId}-col-templates`"
          @keydown="handleRightColKeydown"
        >
          <div class="stp-right-head">
            <span class="stp-right-title">{{ expandedTypeDef.name }}</span>
            <el-input
              v-if="expandedCustoms.length >= 6"
              v-model="filterQuery"
              size="small"
              clearable
              placeholder="筛选此类别模板"
              aria-label="筛选此类别模板"
              class="stp-filter-input"
              :data-testid="`${resolvedTestId}-filter`"
            />
          </div>

          <div class="stp-right-scroll ses-scroll" role="listbox" :aria-label="`${expandedTypeDef.name}模板`">
            <div class="stp-group-label">默认模板</div>
            <button
              type="button"
              role="option"
              class="stp-tpl-item"
              :class="{
                'is-selected': standardType === expandedType && !matchedCustomTemplate && !isMissingTemplate,
              }"
              :aria-selected="standardType === expandedType && !matchedCustomTemplate && !isMissingTemplate"
              :data-testid="`${resolvedTestId}-default-option`"
              @click="selectBuiltin(expandedType!)"
            >
              <span class="stp-tpl-body">
                <span class="stp-tpl-name">默认模板</span>
                <span class="stp-tpl-desc">系统内置 GB/T 1.1 标准结构（{{ expandedTypeDef.code }}）</span>
                <span
                  v-if="mode === 'settings' && hasActiveCustomLayout"
                  class="stp-tpl-warn"
                >
                  切回将清除自定义封面版式
                </span>
              </span>
            </button>

            <div class="stp-group-label stp-group-label-custom">自定义模板</div>
            <button
              v-for="tpl in filteredExpandedCustoms"
              :key="String(tpl.id)"
              type="button"
              role="option"
              class="stp-tpl-item"
              :class="{ 'is-selected': isCustomTemplateSelected(tpl) }"
              :aria-selected="isCustomTemplateSelected(tpl)"
              :data-testid="`${resolvedTestId}-tpl-${tpl.id}`"
              @click="selectCustom(tpl)"
            >
              <img
                v-if="tpl.coverLayout?.logo?.dataUrl"
                :src="tpl.coverLayout.logo.dataUrl"
                alt=""
                class="stp-logo"
              />
              <span class="stp-tpl-body">
                <span class="stp-tpl-name">{{ tpl.name }}</span>
                <span v-if="hasTemplateTags(tpl)" class="stp-tpl-tags">
                  <span v-if="tpl.defaultMeta?.stdPrefix?.trim()" class="stp-tag is-mono">
                    {{ tpl.defaultMeta.stdPrefix.trim() }}
                  </span>
                  <span v-if="tpl.coverLayout?.logo?.dataUrl" class="stp-tag is-accent">含徽标</span>
                  <span v-if="tpl.coverLayout?.notice?.text?.trim()" class="stp-tag is-accent">含声明</span>
                  <span v-if="tpl.coverLayout?.backCover?.enabled" class="stp-tag is-accent">含封底</span>
                  <span v-if="tpl.coverLayout?.watermark?.enabled" class="stp-tag is-accent">含水印</span>
                </span>
              </span>
            </button>
            <div v-if="filteredExpandedCustoms.length === 0" class="stp-empty">
              未找到匹配的自定义模板
            </div>
          </div>
        </div>
      </div>
    </el-popover>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { ArrowDown, ArrowRight } from '@element-plus/icons-vue'
import {
  BUILTIN_TEMPLATES,
  getBuiltinTemplate,
  type StandardTemplate,
  type StandardType,
} from '@ses/shared'
import { TYPE_DEFS, TYPE_LABELS } from '@/constants/standards'

const props = withDefaults(defineProps<{
  standardType: string
  templateId?: string | number | null
  templateName?: string
  templates?: readonly StandardTemplate[]
  loading?: boolean
  mode?: 'create' | 'settings'
  hasActiveCustomLayout?: boolean
  disabled?: boolean
  ariaLabel?: string
  testId?: string
}>(), {
  templateId: null,
  templateName: '',
  templates: undefined,
  loading: false,
  mode: 'create',
  hasActiveCustomLayout: false,
  disabled: false,
  ariaLabel: '',
  testId: 'standard-template-picker',
})

const emit = defineEmits<{
  (event: 'select', payload: { standardType: StandardType; template: StandardTemplate; isCustom: boolean }): void
}>()

const resolvedTestId = computed(() => props.testId || 'standard-template-picker')
const knownTypes = new Set<string>(TYPE_DEFS.map((t) => t.id))

const triggerRef = ref<HTMLButtonElement | null>(null)
const popperRef = ref<HTMLElement | null>(null)
const leftColRef = ref<HTMLElement | null>(null)
const rightColRef = ref<HTMLElement | null>(null)
const popoverVisible = ref(false)
const expandedType = ref<StandardType | null>(null)
const filterQuery = ref('')

const resolvedTemplates = computed<readonly StandardTemplate[]>(() => (
  props.templates && props.templates.length > 0 ? props.templates : BUILTIN_TEMPLATES
))

const customTemplatesByType = computed(() => {
  const map = new Map<string, StandardTemplate[]>()
  for (const t of TYPE_DEFS) map.set(t.id, [])
  for (const tpl of resolvedTemplates.value) {
    if (tpl.readonly) continue
    const bucket = map.get(tpl.baseType)
    if (bucket) bucket.push(tpl)
  }
  return map
})

function customCountByType(type: string): number {
  return customTemplatesByType.value.get(type)?.length ?? 0
}

function builtinForType(type: StandardType): StandardTemplate {
  const fromList = resolvedTemplates.value.find((t) => t.readonly && t.baseType === type)
  if (fromList) return fromList
  return getBuiltinTemplate(`builtin:${type}`) ?? BUILTIN_TEMPLATES[0]!
}

const isUnknownLegacyType = computed(() => !knownTypes.has(props.standardType))
const currentTypeDef = computed(() => TYPE_DEFS.find((t) => t.id === props.standardType))
const currentTypeName = computed(() => TYPE_LABELS[props.standardType] ?? props.standardType)

const templateIdStr = computed(() => (
  props.templateId === null || props.templateId === undefined ? '' : String(props.templateId).trim()
))

const isBuiltinBinding = computed(() => (
  !templateIdStr.value || Boolean(getBuiltinTemplate(templateIdStr.value))
))

const matchedCustomTemplate = computed(() => {
  if (isBuiltinBinding.value) return undefined
  const key = templateIdStr.value
  const keyLower = key.toLowerCase()
  return resolvedTemplates.value.find(
    (tpl) => !tpl.readonly && (String(tpl.id) === key || tpl.uid.toLowerCase() === keyLower),
  )
})

const isMissingTemplate = computed(() => (
  !props.loading && !isUnknownLegacyType.value && !isBuiltinBinding.value && !matchedCustomTemplate.value
))

const expandedTypeDef = computed(() => (
  expandedType.value ? TYPE_DEFS.find((t) => t.id === expandedType.value) : undefined
))

const expandedCustoms = computed<StandardTemplate[]>(() => (
  expandedType.value ? (customTemplatesByType.value.get(expandedType.value) ?? []) : []
))

const showRightColumn = computed(() => (
  expandedType.value !== null && expandedCustoms.value.length > 0
))

const filteredExpandedCustoms = computed(() => {
  const q = filterQuery.value.trim().toLowerCase()
  if (!q) return expandedCustoms.value
  return expandedCustoms.value.filter((tpl) => (
    tpl.name.toLowerCase().includes(q)
    || (tpl.defaultMeta?.stdPrefix?.toLowerCase().includes(q) ?? false)
  ))
})

const viewportWidth = ref(typeof window === 'undefined' ? 1280 : window.innerWidth)
const popoverWidth = computed(() => (
  showRightColumn.value ? Math.min(620, Math.max(320, viewportWidth.value - 24)) : 280
))

function updateViewportWidth() {
  if (typeof window !== 'undefined') viewportWidth.value = window.innerWidth
}

function hasTemplateTags(tpl: StandardTemplate): boolean {
  return Boolean(
    tpl.defaultMeta?.stdPrefix?.trim()
    || tpl.coverLayout?.logo?.dataUrl
    || tpl.coverLayout?.notice?.text?.trim()
    || tpl.coverLayout?.backCover?.enabled
    || tpl.coverLayout?.watermark?.enabled,
  )
}

function isCustomTemplateSelected(tpl: StandardTemplate): boolean {
  return Boolean(matchedCustomTemplate.value && matchedCustomTemplate.value.uid === tpl.uid)
}

function openPopover() {
  if (props.disabled) return
  updateViewportWidth()
  filterQuery.value = ''
  if (!isUnknownLegacyType.value && customCountByType(props.standardType) > 0) {
    expandedType.value = props.standardType as StandardType
  } else {
    expandedType.value = null
  }
  popoverVisible.value = true
}

function closePopover(restoreFocus = false) {
  popoverVisible.value = false
  if (restoreFocus) {
    nextTick(() => triggerRef.value?.focus())
  }
}

function togglePopover() {
  if (props.disabled) return
  if (popoverVisible.value) closePopover(false)
  else openPopover()
}

function handleTypeHover(type: StandardType) {
  if (customCountByType(type) > 0) {
    if (expandedType.value !== type) filterQuery.value = ''
    expandedType.value = type
  } else {
    expandedType.value = null
  }
}

function handleTypeFocus(type: StandardType) {
  if (customCountByType(type) > 0) {
    if (expandedType.value !== type) filterQuery.value = ''
    expandedType.value = type
  } else {
    expandedType.value = null
  }
}

function handleTypeClick(type: StandardType) {
  if (customCountByType(type) > 0) {
    if (expandedType.value !== type) filterQuery.value = ''
    expandedType.value = type
    return
  }
  selectBuiltin(type)
}

function selectBuiltin(type: StandardType) {
  const template = builtinForType(type)
  closePopover(false)
  emit('select', { standardType: type, template, isCustom: false })
}

function selectCustom(template: StandardTemplate) {
  closePopover(false)
  emit('select', { standardType: template.baseType, template, isCustom: true })
}

function focusLeftOption(index: number) {
  const buttons = [...(leftColRef.value?.querySelectorAll<HTMLButtonElement>('button[role="option"]') ?? [])]
  if (buttons.length === 0) return
  const next = (index + buttons.length) % buttons.length
  buttons[next]?.focus()
}

function focusRightOption(index: number) {
  const buttons = [...(rightColRef.value?.querySelectorAll<HTMLButtonElement>('button[role="option"]') ?? [])]
  if (buttons.length === 0) return
  const next = (index + buttons.length) % buttons.length
  buttons[next]?.focus()
}

function handleTriggerKeydown(event: KeyboardEvent) {
  if (event.key === 'ArrowDown') {
    event.preventDefault()
    if (!popoverVisible.value) openPopover()
    nextTick(() => {
      const selectedIdx = TYPE_DEFS.findIndex((t) => t.id === props.standardType)
      focusLeftOption(selectedIdx >= 0 ? selectedIdx : 0)
    })
  } else if (event.key === 'Escape' && popoverVisible.value) {
    event.preventDefault()
    event.stopPropagation()
    closePopover(true)
  }
}

function handleLeftColKeydown(event: KeyboardEvent) {
  const buttons = [...(leftColRef.value?.querySelectorAll<HTMLButtonElement>('button[role="option"]') ?? [])]
  const current = buttons.indexOf(document.activeElement as HTMLButtonElement)
  if (event.key === 'ArrowDown') {
    event.preventDefault()
    focusLeftOption(current < 0 ? 0 : current + 1)
  } else if (event.key === 'ArrowUp') {
    event.preventDefault()
    focusLeftOption(current < 0 ? buttons.length - 1 : current - 1)
  } else if (event.key === 'Home') {
    event.preventDefault()
    focusLeftOption(0)
  } else if (event.key === 'End') {
    event.preventDefault()
    focusLeftOption(buttons.length - 1)
  } else if (event.key === 'ArrowRight' && showRightColumn.value) {
    event.preventDefault()
    nextTick(() => focusRightOption(0))
  }
}

function handleRightColKeydown(event: KeyboardEvent) {
  const active = document.activeElement
  if (active && active.tagName === 'INPUT') {
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      focusRightOption(0)
    }
    return
  }
  const buttons = [...(rightColRef.value?.querySelectorAll<HTMLButtonElement>('button[role="option"]') ?? [])]
  const current = buttons.indexOf(active as HTMLButtonElement)
  if (event.key === 'ArrowDown') {
    event.preventDefault()
    focusRightOption(current < 0 ? 0 : current + 1)
  } else if (event.key === 'ArrowUp') {
    event.preventDefault()
    focusRightOption(current < 0 ? buttons.length - 1 : current - 1)
  } else if (event.key === 'ArrowLeft') {
    event.preventDefault()
    const idx = expandedType.value ? TYPE_DEFS.findIndex((t) => t.id === expandedType.value) : 0
    focusLeftOption(idx >= 0 ? idx : 0)
  }
}

function handleDocumentMouseDown(event: MouseEvent) {
  if (!popoverVisible.value) return
  const target = event.target as Node | null
  if (!target) return
  if (triggerRef.value?.contains(target) || popperRef.value?.contains(target)) return
  closePopover(false)
}

watch(() => props.disabled, (isDisabled) => {
  if (isDisabled && popoverVisible.value) closePopover(false)
})

onMounted(() => {
  document.addEventListener('mousedown', handleDocumentMouseDown)
  window.addEventListener('resize', updateViewportWidth)
})

onBeforeUnmount(() => {
  document.removeEventListener('mousedown', handleDocumentMouseDown)
  window.removeEventListener('resize', updateViewportWidth)
})
</script>

<style scoped>
.stp-field {
  width: 100%;
  min-width: 0;
}

.stp-trigger {
  width: 100%;
  min-height: 36px;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 5px 10px 5px 8px;
  border: 1px solid var(--ses-line);
  border-radius: 7px;
  background: var(--ses-surface);
  color: var(--ses-ink);
  font-family: inherit;
  font-size: 12px;
  text-align: left;
  cursor: pointer;
  transition: border-color 0.14s ease, box-shadow 0.14s ease;
}

.stp-trigger:hover:not(:disabled) {
  border-color: color-mix(in oklch, var(--ses-accent) 45%, var(--ses-line));
}

.stp-trigger.is-open,
.stp-trigger:focus-visible {
  border-color: var(--ses-accent);
  box-shadow: 0 0 0 3px var(--ses-accent-ring);
  outline: none;
}

.stp-trigger.is-warning {
  border-color: color-mix(in oklch, var(--ses-warn) 55%, var(--ses-line));
}

.stp-trigger.is-disabled,
.stp-trigger:disabled {
  cursor: not-allowed;
  opacity: 0.6;
  background: var(--ses-surface-2);
}

.stp-trigger-glyph {
  flex: 0 0 auto;
  width: 22px;
  height: 22px;
  display: grid;
  place-items: center;
  border-radius: 5px;
  background: var(--ses-accent-soft);
  color: var(--ses-accent);
  font-family: var(--ses-font-zh-hei);
  font-size: 11px;
  font-weight: 700;
}

.stp-trigger-glyph.is-legacy {
  background: color-mix(in oklch, var(--ses-warn) 14%, var(--ses-surface));
  color: var(--ses-warn);
}

.stp-trigger-content {
  flex: 1 1 auto;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 6px;
  overflow: hidden;
}

.stp-trigger-type,
.stp-trigger-main {
  flex: 0 0 auto;
  font-weight: 600;
  color: var(--ses-ink);
}

.stp-trigger-sep {
  flex: 0 0 auto;
  color: var(--ses-ink-4);
}

.stp-trigger-name {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--ses-ink-2);
}

.stp-trigger-hint {
  color: var(--ses-ink-4);
  font-size: 11px;
}

.stp-badge {
  flex: 0 0 auto;
  padding: 1px 6px;
  border-radius: 4px;
  font-size: 10px;
  font-weight: 600;
  line-height: 1.5;
}

.stp-badge.is-custom {
  background: var(--ses-accent-soft);
  color: var(--ses-accent);
}

.stp-badge.is-warn {
  background: color-mix(in oklch, var(--ses-warn) 14%, var(--ses-surface));
  color: var(--ses-warn);
}

.stp-trigger-caret {
  flex: 0 0 auto;
  color: var(--ses-ink-4);
  transition: transform 0.14s ease;
}

.stp-trigger-caret.is-open {
  transform: rotate(180deg);
}

/* === Popover panel === */
.stp-panel {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
}

.stp-panel.has-right-col {
  grid-template-columns: 248px minmax(0, 1fr);
}

.stp-col-types {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 6px;
}

.stp-panel.has-right-col .stp-col-types {
  border-right: 1px solid var(--ses-line);
}

.stp-type-item {
  width: 100%;
  min-height: 40px;
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 6px 8px;
  border: 0;
  border-radius: 7px;
  background: transparent;
  color: var(--ses-ink);
  font-family: inherit;
  text-align: left;
  cursor: pointer;
}

.stp-type-item:hover,
.stp-type-item.is-expanded {
  background: var(--ses-surface-2);
}

.stp-type-item.is-selected {
  background: var(--ses-accent-soft);
}

.stp-type-item:focus-visible {
  outline: 2px solid var(--ses-accent);
  outline-offset: -2px;
}

.stp-type-glyph {
  flex: 0 0 auto;
  width: 26px;
  height: 26px;
  display: grid;
  place-items: center;
  border-radius: 6px;
  background: var(--ses-surface-2);
  color: var(--ses-ink);
  font-family: var(--ses-font-zh-hei);
  font-size: 12px;
  font-weight: 700;
}

.stp-type-item.is-selected .stp-type-glyph {
  background: var(--ses-accent);
  color: #fff;
}

.stp-type-info {
  flex: 1 1 auto;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.stp-type-name {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--ses-ink);
  line-height: 1.3;
}

.stp-type-code {
  font-size: 10px;
  font-family: var(--ses-font-mono);
  color: var(--ses-ink-4);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.stp-type-count {
  flex: 0 0 auto;
  min-width: 18px;
  height: 18px;
  padding: 0 5px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: 999px;
  background: var(--ses-accent-soft);
  color: var(--ses-accent);
  font-size: 10px;
  font-weight: 600;
  font-family: var(--ses-font-mono);
}

.stp-type-arrow {
  flex: 0 0 auto;
  color: var(--ses-ink-4);
  font-size: 12px;
}

.stp-col-templates {
  display: flex;
  flex-direction: column;
  min-width: 0;
  padding: 6px;
}

.stp-right-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 4px 6px 8px;
  border-bottom: 1px solid var(--ses-line);
}

.stp-right-title {
  flex: 0 0 auto;
  font-size: 11.5px;
  font-weight: 650;
  color: var(--ses-ink-2);
}

.stp-filter-input {
  max-width: 180px;
}

.stp-right-scroll {
  max-height: 320px;
  overflow-y: auto;
  padding: 6px 2px 2px;
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.stp-group-label {
  padding: 4px 8px 2px;
  font-size: 10px;
  font-weight: 600;
  letter-spacing: 0.04em;
  color: var(--ses-ink-4);
}

.stp-group-label-custom {
  margin-top: 6px;
}

.stp-tpl-item {
  width: 100%;
  min-height: 36px;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 7px 9px;
  border: 0;
  border-radius: 7px;
  background: transparent;
  color: var(--ses-ink);
  font-family: inherit;
  text-align: left;
  cursor: pointer;
}

.stp-tpl-item:hover {
  background: var(--ses-surface-2);
}

.stp-tpl-item.is-selected {
  background: var(--ses-accent-soft);
}

.stp-tpl-item:focus-visible {
  outline: 2px solid var(--ses-accent);
  outline-offset: -2px;
}

.stp-logo {
  flex: 0 0 auto;
  width: 28px;
  height: 20px;
  object-fit: contain;
  border: 1px solid var(--ses-line);
  border-radius: 4px;
  background: var(--ses-surface);
  padding: 1px;
}

.stp-tpl-body {
  flex: 1 1 auto;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.stp-tpl-name {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--ses-ink);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.stp-tpl-desc {
  font-size: 10.5px;
  color: var(--ses-ink-4);
  line-height: 1.4;
}

.stp-tpl-warn {
  font-size: 10px;
  color: var(--ses-warn);
  line-height: 1.4;
}

.stp-tpl-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  margin-top: 2px;
}

.stp-tag {
  padding: 1px 5px;
  border-radius: 4px;
  font-size: 10px;
  line-height: 1.4;
}

.stp-tag.is-mono {
  background: var(--ses-surface-2);
  color: var(--ses-ink-2);
  font-family: var(--ses-font-mono);
}

.stp-tag.is-accent {
  background: var(--ses-accent-soft);
  color: var(--ses-accent);
  font-weight: 500;
}

.stp-empty {
  padding: 16px 8px;
  text-align: center;
  font-size: 11.5px;
  color: var(--ses-ink-4);
}
</style>

<style>
.el-popover.el-popper.ses-template-picker-popper {
  padding: 0;
  border-radius: 10px;
  border: 1px solid var(--ses-line);
  box-shadow: 0 12px 32px -12px oklch(0.2 0.02 270 / 0.28);
  overflow: hidden;
}
</style>
