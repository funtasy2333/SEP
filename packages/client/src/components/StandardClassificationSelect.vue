<template>
  <div class="classification-field" :data-testid="testId">
    <el-select
      :model-value="modelValue"
      filterable
      clearable
      allow-create
      default-first-option
      :filter-method="handleFilter"
      :disabled="disabled"
      :placeholder="resolvedPlaceholder"
      :aria-label="resolvedAriaLabel"
      :data-testid="testId ? `${testId}-select` : undefined"
      class="full-width"
      popper-class="classification-select-popper"
      @update:model-value="onSelectValue"
      @visible-change="onVisibleChange"
    >
      <template #header>
        <div class="classification-filter-bar" @mousedown.stop @click.stop>
          <select
            v-model="selectedMajor"
            class="classification-major-select"
            :aria-label="`${schemeLabel}按大类筛选`"
            :data-testid="testId ? `${testId}-major-filter` : undefined"
          >
            <option value="">全部大类（共 {{ majors.length }} 类）</option>
            <option v-for="major in majors" :key="major.code" :value="major.code">
              {{ major.code }} · {{ major.name }}
            </option>
          </select>
          <button
            v-if="selectedMajor"
            type="button"
            class="classification-major-reset"
            @click="selectedMajor = ''"
          >
            全部
          </button>
        </div>
      </template>

      <el-option
        v-if="preservedCustomValue"
        :value="preservedCustomValue"
        :label="preservedCustomValue"
      >
        <div class="classification-option">
          <span class="classification-option-code">{{ preservedCustomValue }}</span>
          <span class="classification-option-name">{{ preservedOptionCaption }}</span>
        </div>
      </el-option>

      <el-option
        v-for="item in searchResult.items"
        :key="item.code"
        :value="item.code"
        :label="item.code"
      >
        <div class="classification-option">
          <span class="classification-option-code">{{ item.code }}</span>
          <span class="classification-option-name">{{ item.name }}</span>
          <span v-if="item.parentLabel" class="classification-option-parent">{{ item.parentLabel }}</span>
        </div>
      </el-option>

      <template #footer>
        <div class="classification-footer">
          <span>
            显示 {{ searchResult.items.length }} / {{ searchResult.totalMatched }} 项（库内共 {{ totalCount }} 项）
          </span>
          <span>支持分类号/中文检索或直接输入</span>
        </div>
      </template>
    </el-select>

    <div
      class="classification-hint"
      :class="{ 'is-warn': feedback.tone === 'warn', 'is-matched': feedback.tone === 'matched' }"
      :data-testid="testId ? `${testId}-hint` : undefined"
    >
      <span class="classification-hint-text">{{ feedback.text }}</span>
      <button
        v-if="feedback.normalizeTarget && !disabled"
        type="button"
        class="classification-normalize-btn"
        :data-testid="testId ? `${testId}-normalize` : undefined"
        @click="applyNormalized(feedback.normalizeTarget)"
      >
        规范为 {{ feedback.normalizeTarget }}
      </button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import {
  checkCcsCodeFormat,
  checkIcsCodeFormat,
  normalizeCcsCode,
  normalizeIcsCode,
} from '@ses/shared'
import {
  findClassificationByNormalized,
  findClassificationEntry,
  getCatalogTotalCount,
  getClassificationMajors,
  searchClassifications,
  type ClassificationScheme,
} from '@/data/standardClassifications'

const props = defineProps<{
  modelValue: string
  scheme: ClassificationScheme
  disabled?: boolean
  placeholder?: string
  ariaLabel?: string
  testId?: string
}>()

const emit = defineEmits<{
  (event: 'update:modelValue', value: string): void
}>()

const query = ref('')
const selectedMajor = ref('')
const hasOpened = ref(false)

const schemeLabel = computed(() => (props.scheme === 'ics' ? 'ICS 分类号' : 'CCS 分类号'))
const resolvedPlaceholder = computed(() => props.placeholder
  ?? (props.scheme === 'ics' ? '搜索或选择 ICS 号（如 35.240.99）' : '搜索或选择 CCS 号（如 L 70）'))
const resolvedAriaLabel = computed(() => props.ariaLabel ?? schemeLabel.value)

const majors = computed(() => getClassificationMajors(props.scheme))
const totalCount = computed(() => getCatalogTotalCount(props.scheme))

const searchResult = computed(() => {
  if (!hasOpened.value && !query.value.trim()) {
    const selected = matchedEntry.value
    return {
      items: selected ? [selected] : [],
      totalMatched: totalCount.value,
    }
  }
  return searchClassifications(props.scheme, {
    query: query.value,
    majorCode: selectedMajor.value,
    selectedCode: props.modelValue,
    limit: 60,
  })
})

const matchedEntry = computed(() => findClassificationEntry(props.scheme, props.modelValue))

const preservedCustomValue = computed(() => {
  const trimmed = props.modelValue.trim()
  if (!trimmed || query.value.trim()) return ''
  if (searchResult.value.items.some((item) => item.code === trimmed)) return ''
  return props.modelValue
})

const preservedOptionCaption = computed(() => {
  if (!preservedCustomValue.value) return ''
  if (matchedEntry.value) return matchedEntry.value.name
  return '当前保留值'
})

const feedback = computed<{
  tone: 'neutral' | 'matched' | 'warn'
  text: string
  normalizeTarget?: string
}>(() => {
  const trimmed = props.modelValue.trim()
  if (!trimmed) {
    return {
      tone: 'neutral',
      text: props.scheme === 'ics'
        ? '国际标准分类号，支持按分类号或中文名检索'
        : '中国标准文献分类号，支持按分类号或中文名检索',
    }
  }

  if (matchedEntry.value) {
    const parent = matchedEntry.value.parentLabel ? `（${matchedEntry.value.parentLabel}）` : ''
    return {
      tone: 'matched',
      text: `${matchedEntry.value.name}${parent}`,
    }
  }

  if (props.scheme === 'ics') {
    const check = checkIcsCodeFormat(trimmed)
    if (check.valid) {
      return {
        tone: 'neutral',
        text: '未在内置目录中，格式符合规范，已保留当前值',
      }
    }
    return {
      tone: 'warn',
      text: check.message ?? 'ICS 分类号格式不符合规范',
    }
  }

  const check = checkCcsCodeFormat(trimmed)
  if (check.valid) {
    return {
      tone: 'neutral',
      text: '未在内置目录中，格式符合规范，已保留当前值',
    }
  }
  if (check.needsSpacing && check.normalized) {
    const targetEntry = findClassificationByNormalized('ccs', trimmed)
    const targetName = targetEntry ? `（${targetEntry.name}）` : ''
    return {
      tone: 'warn',
      text: `${check.message}${targetName}`,
      normalizeTarget: check.normalized,
    }
  }
  return {
    tone: 'warn',
    text: check.message ?? 'CCS 分类号格式不符合规范',
  }
})

function handleFilter(val: string) {
  hasOpened.value = true
  query.value = val
}

function onVisibleChange(visible: boolean) {
  if (visible) {
    hasOpened.value = true
  } else {
    query.value = ''
  }
}

function normalizeForEmit(raw: string): string {
  const trimmed = raw.trim()
  if (!trimmed) return ''
  if (props.scheme === 'ics') {
    return normalizeIcsCode(trimmed)
  }
  return normalizeCcsCode(trimmed) ?? trimmed
}

function onSelectValue(value: string | undefined) {
  query.value = ''
  if (value === undefined || value === null) {
    emit('update:modelValue', '')
    return
  }
  emit('update:modelValue', normalizeForEmit(String(value)))
}

function applyNormalized(target: string) {
  emit('update:modelValue', target)
}
</script>

<style scoped>
.classification-field {
  width: 100%;
  min-width: 0;
}

.full-width {
  width: 100%;
}

.classification-field :deep(.el-select__selected-item) {
  font-family: var(--ses-font-mono);
}

.classification-hint {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  margin-top: 4px;
  color: var(--ses-ink-4);
  font-size: 10.5px;
  line-height: 1.45;
}

.classification-hint.is-matched {
  color: var(--ses-ink-2);
}

.classification-hint.is-warn {
  color: var(--ses-warn);
}

.classification-hint-text {
  min-width: 0;
  overflow-wrap: anywhere;
}

.classification-normalize-btn {
  padding: 1px 7px;
  border: 1px solid color-mix(in oklch, var(--ses-warn) 45%, var(--ses-line));
  border-radius: 4px;
  background: var(--ses-surface);
  color: var(--ses-warn);
  font-family: var(--ses-font-mono);
  font-size: 10px;
  font-weight: 600;
  cursor: pointer;
}

.classification-normalize-btn:hover {
  background: color-mix(in oklch, var(--ses-warn) 10%, var(--ses-surface));
}

.classification-filter-bar {
  display: flex;
  align-items: center;
  gap: 6px;
}

.classification-major-select {
  flex: 1;
  min-width: 0;
  height: 28px;
  padding: 0 8px;
  border: 1px solid var(--ses-line);
  border-radius: 6px;
  background: var(--ses-surface);
  color: var(--ses-ink-2);
  font-family: inherit;
  font-size: 11.5px;
  outline: none;
}

.classification-major-select:focus {
  border-color: var(--ses-accent);
}

.classification-major-reset {
  flex: 0 0 auto;
  height: 28px;
  padding: 0 8px;
  border: 1px solid var(--ses-line);
  border-radius: 6px;
  background: var(--ses-surface-2);
  color: var(--ses-ink-2);
  font-size: 11px;
  cursor: pointer;
}

.classification-option {
  display: flex;
  align-items: baseline;
  gap: 8px;
  min-width: 0;
  max-width: 460px;
}

.classification-option-code {
  flex: 0 0 auto;
  min-width: 66px;
  font-family: var(--ses-font-mono);
  font-weight: 600;
  color: var(--ses-accent);
}

.classification-option-name {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--ses-ink);
}

.classification-option-parent {
  flex: 0 1 160px;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--ses-ink-4);
  font-size: 11px;
  text-align: right;
}

.classification-footer {
  display: flex;
  justify-content: space-between;
  gap: 10px;
  color: var(--ses-ink-4);
  font-size: 10.5px;
}
</style>
