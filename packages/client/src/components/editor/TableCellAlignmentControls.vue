<template>
  <div class="tca-controls" :class="`is-${layout}`">
    <div class="tca-group tca-h" role="group" aria-label="水平对齐">
      <button
        v-for="item in HORIZONTAL_OPTIONS"
        :key="item.value"
        type="button"
        class="tca-btn"
        :data-testid="`table-align-h-${item.value}`"
        :disabled="disabled"
        :aria-label="item.label"
        :aria-pressed="textAlign === item.value ? 'true' : 'false'"
        :title="textAlign === item.value ? `${item.label}（再次点击恢复默认）` : item.label"
        @mousedown.prevent
        @click="emit('alignText', item.value)"
      >
        <svg
          aria-hidden="true"
          width="14"
          height="14"
          viewBox="0 0 16 16"
          fill="none"
          stroke="currentColor"
          stroke-width="1.5"
          stroke-linecap="round"
        >
          <path v-if="item.value === 'left'" d="M2.5 3.5h11M2.5 6.5h7M2.5 9.5h11M2.5 12.5h7" />
          <path v-else-if="item.value === 'center'" d="M2.5 3.5h11M4.5 6.5h7M2.5 9.5h11M4.5 12.5h7" />
          <path v-else-if="item.value === 'right'" d="M2.5 3.5h11M6.5 6.5h7M2.5 9.5h11M6.5 12.5h7" />
          <path v-else d="M2.5 3.5h11M2.5 6.5h11M2.5 9.5h11M2.5 12.5h11" />
        </svg>
      </button>
    </div>

    <span v-if="layout === 'toolbar'" class="tca-sep" role="separator" aria-orientation="vertical" />

    <div class="tca-group tca-v" role="group" aria-label="垂直对齐">
      <button
        v-for="item in VERTICAL_OPTIONS"
        :key="item.value"
        type="button"
        class="tca-btn"
        :data-testid="`table-align-v-${item.value}`"
        :disabled="disabled"
        :aria-label="item.label"
        :aria-pressed="verticalAlign === item.value ? 'true' : 'false'"
        :title="verticalAlign === item.value ? `${item.label}（再次点击恢复默认）` : item.label"
        @mousedown.prevent
        @click="emit('alignVertical', item.value)"
      >
        <svg
          aria-hidden="true"
          width="14"
          height="14"
          viewBox="0 0 16 16"
          fill="none"
          stroke="currentColor"
          stroke-width="1.5"
          stroke-linecap="round"
        >
          <rect x="2.5" y="2.25" width="11" height="11.5" rx="1.25" stroke-opacity="0.38" stroke-width="1.15" />
          <path v-if="item.value === 'top'" d="M4.75 4.75h6.5M4.75 7.25h4.25" />
          <path v-else-if="item.value === 'middle'" d="M4.75 6.75h6.5M4.75 9.25h4.25" />
          <path v-else d="M4.75 8.75h6.5M4.75 11.25h4.25" />
        </svg>
      </button>
    </div>
  </div>
</template>

<script setup lang="ts">
import type { CellTextAlign, CellVerticalAlign } from '@ses/shared'

const HORIZONTAL_OPTIONS: ReadonlyArray<{ value: CellTextAlign; label: string }> = [
  { value: 'left', label: '水平左对齐' },
  { value: 'center', label: '水平居中' },
  { value: 'right', label: '水平右对齐' },
  { value: 'justify', label: '两端对齐' },
]

const VERTICAL_OPTIONS: ReadonlyArray<{ value: CellVerticalAlign; label: string }> = [
  { value: 'top', label: '垂直居上' },
  { value: 'middle', label: '垂直居中' },
  { value: 'bottom', label: '垂直居下' },
]

withDefaults(defineProps<{
  disabled: boolean
  textAlign: CellTextAlign | null
  verticalAlign: CellVerticalAlign | null
  layout?: 'panel' | 'toolbar'
}>(), {
  layout: 'panel',
})

const emit = defineEmits<{
  alignText: [align: CellTextAlign]
  alignVertical: [align: CellVerticalAlign]
}>()
</script>

<style scoped>
.tca-controls.is-panel {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.tca-controls.is-panel .tca-h {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 4px;
}

.tca-controls.is-panel .tca-v {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 4px;
}

.tca-controls.is-toolbar {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  height: 30px;
  flex-shrink: 0;
}

.tca-controls.is-toolbar .tca-group {
  display: inline-flex;
  align-items: center;
  gap: 2px;
}

.tca-sep {
  flex: 0 0 auto;
  width: 1px;
  height: 18px;
  margin: 0 6px;
  border-inline-start: 1px solid var(--ses-line-2);
}

.tca-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-inline-size: 26px;
  min-block-size: 26px;
  padding: 0;
  border: 1px solid var(--ses-line);
  border-radius: var(--ses-r-sm);
  background: var(--ses-surface);
  color: var(--ses-ink-2);
  cursor: pointer;
}

.tca-controls.is-toolbar .tca-btn {
  min-inline-size: 28px;
  min-block-size: 28px;
  border-color: transparent;
  border-radius: 6px;
  background: transparent;
}

@media (prefers-reduced-motion: no-preference) {
  .tca-btn {
    transition: background 0.1s ease, color 0.1s ease, border-color 0.1s ease;
  }
}

@media (hover: hover) {
  .tca-btn:hover:not([disabled]) {
    background: var(--ses-surface-3);
    border-color: var(--ses-line-2);
    color: var(--ses-ink);
  }

  .tca-controls.is-toolbar .tca-btn:hover:not([disabled]) {
    border-color: transparent;
  }
}

.tca-btn[aria-pressed="true"] {
  background: var(--ses-accent-soft);
  border-color: color-mix(in oklch, var(--ses-accent) 45%, var(--ses-line));
  color: var(--ses-accent);
}

.tca-controls.is-toolbar .tca-btn[aria-pressed="true"] {
  border-color: color-mix(in oklch, var(--ses-accent) 45%, transparent);
}

.tca-btn:focus-visible {
  outline: 2px solid var(--ses-accent);
  outline-offset: 2px;
}

.tca-btn[disabled] {
  opacity: 0.38;
  cursor: not-allowed;
}

@media (forced-colors: active) {
  .tca-btn[aria-pressed="true"] {
    background: Highlight;
    color: HighlightText;
    border-color: Highlight;
  }

  .tca-btn:focus-visible {
    outline-color: ButtonText;
  }
}
</style>
