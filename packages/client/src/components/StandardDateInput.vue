<template>
  <div class="date-input-field" :data-testid="testIdPrefix">
    <div
      class="date-segment-box"
      :class="{ 'is-disabled': disabled, 'is-error': validationState.blocking }"
    >
      <input
        ref="yearRef"
        :value="year"
        type="text"
        inputmode="numeric"
        maxlength="4"
        placeholder="YYYY"
        :disabled="disabled"
        :aria-label="`${label}-年`"
        :data-testid="testIdPrefix ? `${testIdPrefix}-year` : undefined"
        class="date-seg date-seg-year"
        @input="onSegmentInput('year', $event)"
        @keydown="onSegmentKeydown('year', $event)"
        @paste="onPaste"
      />
      <span class="date-sep" aria-hidden="true">-</span>
      <input
        ref="monthRef"
        :value="month"
        type="text"
        inputmode="numeric"
        maxlength="2"
        placeholder="MM"
        :disabled="disabled"
        :aria-label="`${label}-月`"
        :data-testid="testIdPrefix ? `${testIdPrefix}-month` : undefined"
        class="date-seg date-seg-short"
        @input="onSegmentInput('month', $event)"
        @blur="onSegmentBlur('month')"
        @keydown="onSegmentKeydown('month', $event)"
        @paste="onPaste"
      />
      <span class="date-sep" aria-hidden="true">-</span>
      <input
        ref="dayRef"
        :value="day"
        type="text"
        inputmode="numeric"
        maxlength="2"
        placeholder="DD"
        :disabled="disabled"
        :aria-label="`${label}-日`"
        :data-testid="testIdPrefix ? `${testIdPrefix}-day` : undefined"
        class="date-seg date-seg-short"
        @input="onSegmentInput('day', $event)"
        @blur="onSegmentBlur('day')"
        @keydown="onSegmentKeydown('day', $event)"
        @paste="onPaste"
      />
      <button
        v-if="hasAnyValue && !disabled"
        type="button"
        class="date-clear-btn"
        :aria-label="`清空${label}`"
        :data-testid="testIdPrefix ? `${testIdPrefix}-clear` : undefined"
        @click="clearAll"
      >
        ×
      </button>
    </div>

    <div
      v-if="validationState.blocking"
      class="date-error"
      role="alert"
      :data-testid="testIdPrefix ? `${testIdPrefix}-error` : undefined"
    >
      {{ validationState.message }}
    </div>

    <div
      v-else-if="legacyRaw !== null"
      class="date-legacy"
      role="status"
      :data-testid="testIdPrefix ? `${testIdPrefix}-legacy` : undefined"
    >
      <span>历史值「{{ legacyRaw }}」非标准 YYYY-MM-DD 格式，已原样保留。</span>
      <button
        v-if="legacySuggested && !disabled"
        type="button"
        class="date-inline-btn"
        :data-testid="testIdPrefix ? `${testIdPrefix}-normalize` : undefined"
        @click="applySuggested"
      >
        转为 {{ legacySuggested }}
      </button>
      <button
        v-if="!disabled"
        type="button"
        class="date-inline-btn"
        @click="clearAll"
      >
        清空
      </button>
    </div>

    <div v-else class="date-hint">
      格式 YYYY-MM-DD；未知时留空（封面显示 XXXX-XX-XX）
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { parseStandardDate, validateDateParts } from '@ses/shared'

export interface DateInputValidationState {
  valid: boolean
  blocking: boolean
  status: 'empty' | 'valid' | 'incomplete' | 'invalid' | 'legacy'
  message: string
}

const props = defineProps<{
  modelValue: string
  label: string
  disabled?: boolean
  testIdPrefix?: string
}>()

const emit = defineEmits<{
  (event: 'update:modelValue', value: string): void
  (event: 'validation-change', state: DateInputValidationState): void
}>()

const yearRef = ref<HTMLInputElement | null>(null)
const monthRef = ref<HTMLInputElement | null>(null)
const dayRef = ref<HTMLInputElement | null>(null)

const year = ref('')
const month = ref('')
const day = ref('')
const legacyRaw = ref<string | null>(null)
const legacySuggested = ref<string | null>(null)
const lastEmitted = ref<string | null>(null)

const validationState = ref<DateInputValidationState>({
  valid: true,
  blocking: false,
  status: 'empty',
  message: '',
})

const hasAnyValue = computed(() =>
  Boolean(year.value || month.value || day.value || legacyRaw.value !== null))

function updateValidation(next: DateInputValidationState) {
  validationState.value = next
  emit('validation-change', next)
}

watch(
  () => props.modelValue,
  (newVal) => {
    const raw = newVal ?? ''
    if (lastEmitted.value !== null && raw === lastEmitted.value) {
      return
    }
    lastEmitted.value = null
    const parsed = parseStandardDate(raw)
    if (parsed.kind === 'empty') {
      year.value = ''
      month.value = ''
      day.value = ''
      legacyRaw.value = null
      legacySuggested.value = null
      updateValidation({ valid: true, blocking: false, status: 'empty', message: '' })
      return
    }
    if (parsed.kind === 'iso') {
      year.value = parsed.year
      month.value = parsed.month
      day.value = parsed.day
      legacyRaw.value = null
      legacySuggested.value = null
      updateValidation({ valid: true, blocking: false, status: 'valid', message: '' })
      return
    }
    year.value = ''
    month.value = ''
    day.value = ''
    legacyRaw.value = parsed.raw
    legacySuggested.value = parsed.suggested?.value ?? null
    updateValidation({
      valid: false,
      blocking: false,
      status: 'legacy',
      message: `历史值「${parsed.raw}」非标准 YYYY-MM-DD 格式`,
    })
  },
  { immediate: true },
)

function commitParts() {
  const result = validateDateParts({
    year: year.value,
    month: month.value,
    day: day.value,
  })

  if (result.status === 'empty') {
    lastEmitted.value = ''
    emit('update:modelValue', '')
    updateValidation({ valid: true, blocking: false, status: 'empty', message: '' })
    return
  }

  if (result.status === 'valid') {
    lastEmitted.value = result.value
    emit('update:modelValue', result.value)
    updateValidation({ valid: true, blocking: false, status: 'valid', message: '' })
    return
  }

  const composed = `${year.value}-${month.value}-${day.value}`
  lastEmitted.value = composed
  emit('update:modelValue', composed)
  updateValidation({
    valid: false,
    blocking: true,
    status: result.status,
    message: result.message,
  })
}

function onSegmentInput(segment: 'year' | 'month' | 'day', event: Event) {
  const input = event.target as HTMLInputElement
  const maxLen = segment === 'year' ? 4 : 2
  const digits = input.value.replace(/\D/g, '').slice(0, maxLen)
  input.value = digits

  if (segment === 'year') year.value = digits
  else if (segment === 'month') month.value = digits
  else day.value = digits

  legacyRaw.value = null
  legacySuggested.value = null

  if (segment === 'year' && digits.length === 4) {
    monthRef.value?.focus()
  } else if (segment === 'month' && digits.length === 2) {
    dayRef.value?.focus()
  }

  commitParts()
}

function onSegmentBlur(segment: 'month' | 'day') {
  if (segment === 'month' && /^[1-9]$/.test(month.value)) {
    month.value = month.value.padStart(2, '0')
  } else if (segment === 'day' && /^[1-9]$/.test(day.value)) {
    day.value = day.value.padStart(2, '0')
  }
}

function onSegmentKeydown(segment: 'year' | 'month' | 'day', event: KeyboardEvent) {
  const input = event.target as HTMLInputElement
  if (event.key === 'Backspace' && input.value === '') {
    if (segment === 'day') {
      event.preventDefault()
      monthRef.value?.focus()
    } else if (segment === 'month') {
      event.preventDefault()
      yearRef.value?.focus()
    }
    return
  }

  const atStart = input.selectionStart === 0 && input.selectionEnd === 0
  const atEnd = input.selectionStart === input.value.length && input.selectionEnd === input.value.length

  if (event.key === 'ArrowLeft' && atStart) {
    if (segment === 'day') {
      event.preventDefault()
      monthRef.value?.focus()
    } else if (segment === 'month') {
      event.preventDefault()
      yearRef.value?.focus()
    }
  } else if (event.key === 'ArrowRight' && atEnd) {
    if (segment === 'year') {
      event.preventDefault()
      monthRef.value?.focus()
    } else if (segment === 'month') {
      event.preventDefault()
      dayRef.value?.focus()
    }
  }
}

function onPaste(event: ClipboardEvent) {
  const text = event.clipboardData?.getData('text')?.trim() ?? ''
  const match = /^(\d{4})[./\-年]?(\d{1,2})[./\-月]?(\d{1,2})日?$/.exec(text)
  if (!match) return
  event.preventDefault()
  year.value = match[1]!
  month.value = match[2]!.padStart(2, '0')
  day.value = match[3]!.padStart(2, '0')
  legacyRaw.value = null
  legacySuggested.value = null
  commitParts()
}

function applySuggested() {
  if (!legacySuggested.value) return
  const parsed = parseStandardDate(legacySuggested.value)
  if (parsed.kind !== 'iso') return
  year.value = parsed.year
  month.value = parsed.month
  day.value = parsed.day
  legacyRaw.value = null
  legacySuggested.value = null
  commitParts()
}

function clearAll() {
  year.value = ''
  month.value = ''
  day.value = ''
  legacyRaw.value = null
  legacySuggested.value = null
  commitParts()
}
</script>

<style scoped>
.date-input-field {
  width: 100%;
  min-width: 0;
}

.date-segment-box {
  display: flex;
  align-items: center;
  min-height: 36px;
  padding: 0 10px;
  border-radius: 7px;
  background: var(--ses-surface);
  box-shadow: 0 0 0 1px var(--ses-line) inset;
  transition: box-shadow 0.14s ease;
}

.date-segment-box:hover:not(.is-disabled) {
  box-shadow: 0 0 0 1px color-mix(in oklch, var(--ses-accent) 45%, var(--ses-line)) inset;
}

.date-segment-box:focus-within:not(.is-disabled) {
  box-shadow: 0 0 0 1.5px var(--ses-accent) inset;
}

.date-segment-box.is-error {
  box-shadow: 0 0 0 1.5px var(--ses-err) inset;
}

.date-segment-box.is-disabled {
  background: var(--ses-surface-2);
  cursor: not-allowed;
}

.date-seg {
  border: 0;
  outline: none;
  background: transparent;
  color: var(--ses-ink);
  font-family: var(--ses-font-mono);
  font-size: 12px;
  text-align: center;
  min-width: 0;
  height: 32px;
}

.date-seg::placeholder {
  color: var(--ses-ink-4);
}

.date-seg-year {
  width: 48px;
}

.date-seg-short {
  width: 30px;
}

.date-sep {
  color: var(--ses-ink-4);
  font-family: var(--ses-font-mono);
  font-weight: 600;
  user-select: none;
  padding: 0 2px;
}

.date-clear-btn {
  margin-left: auto;
  width: 20px;
  height: 20px;
  display: inline-grid;
  place-items: center;
  border: 0;
  border-radius: 50%;
  background: transparent;
  color: var(--ses-ink-4);
  font-size: 14px;
  line-height: 1;
  cursor: pointer;
}

.date-clear-btn:hover {
  background: var(--ses-surface-2);
  color: var(--ses-ink-2);
}

.date-hint {
  margin-top: 4px;
  color: var(--ses-ink-4);
  font-size: 10px;
  line-height: 1.45;
}

.date-error {
  margin-top: 4px;
  color: var(--ses-err);
  font-size: 10.5px;
  line-height: 1.45;
}

.date-legacy {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  margin-top: 4px;
  color: var(--ses-warn);
  font-size: 10.5px;
  line-height: 1.45;
}

.date-inline-btn {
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

.date-inline-btn:hover {
  background: color-mix(in oklch, var(--ses-warn) 10%, var(--ses-surface));
}
</style>
