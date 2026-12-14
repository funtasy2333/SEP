<template>
  <div class="classification-field" :data-testid="testId">
    <el-popover
      :visible="popoverVisible"
      placement="bottom-start"
      :width="popoverWidth"
      :show-arrow="false"
      :offset="6"
      popper-class="ses-classification-popper"
    >
      <template #reference>
        <div ref="triggerRef" class="classification-trigger">
          <el-input
            :model-value="inputText"
            clearable
            :disabled="disabled"
            :placeholder="resolvedPlaceholder"
            :aria-label="resolvedAriaLabel"
            :data-testid="testId ? `${testId}-input` : undefined"
            class="full-width"
            @focus="handleInputFocus"
            @click="handleInputClick"
            @input="handleSearchInput"
            @clear="handleClear"
            @keydown.down.prevent="moveSearchHighlight(1)"
            @keydown.up.prevent="moveSearchHighlight(-1)"
            @keydown.enter.prevent="handleEnter"
            @keydown.esc.stop="closePopover(true)"
          >
            <template #suffix>
              <button
                type="button"
                class="classification-caret-btn"
                :class="{ 'is-open': popoverVisible }"
                :disabled="disabled"
                :aria-label="popoverVisible ? `收起${schemeLabel}目录` : `展开${schemeLabel}目录`"
                :data-testid="testId ? `${testId}-toggle` : undefined"
                @mousedown.stop.prevent
                @click.stop="togglePopover"
              >
                <el-icon><ArrowDown /></el-icon>
              </button>
            </template>
          </el-input>
        </div>
      </template>

      <div
        ref="popperRef"
        class="ses-cascader-panel"
        :data-testid="testId ? `${testId}-panel` : undefined"
        @mousedown.stop
      >
        <div class="cascader-topbar">
          <template v-if="isSearching">
            <span class="cascader-status">
              检索结果：{{ searchResult.items.length }} / {{ searchResult.totalMatched }} 项
            </span>
            <button
              type="button"
              class="cascader-back-btn"
              :data-testid="testId ? `${testId}-back-tree` : undefined"
              @click="exitSearchMode"
            >
              返回三级目录
            </button>
          </template>
          <template v-else>
            <span class="cascader-breadcrumb" :title="breadcrumbText">{{ breadcrumbText }}</span>
            <span class="cascader-count">共 {{ totalCount }} 项</span>
          </template>
        </div>

        <div v-if="isSearching" class="cascader-search-wrap">
          <div
            class="cascader-search-list"
            :data-testid="testId ? `${testId}-search-list` : undefined"
          >
            <button
              v-for="(item, index) in searchResult.items"
              :key="item.code"
              type="button"
              class="cascader-search-item"
              :class="{
                'is-highlighted': index === activeSearchIndex,
                'is-selected': canonicalSelectedCode === item.code,
              }"
              :data-code="item.code"
              @mouseenter="activeSearchIndex = index"
              @click="commitCode(item.code)"
            >
              <span class="cascader-search-code">{{ item.code }}</span>
              <span class="cascader-search-name" :title="item.name">{{ item.name }}</span>
              <span v-if="item.parentLabel" class="cascader-search-parent" :title="item.parentLabel">
                {{ item.parentLabel }}
              </span>
            </button>
            <div v-if="searchResult.items.length === 0" class="cascader-empty">
              内置目录中未找到匹配项
            </div>
          </div>

          <div v-if="canUseCustomInput" class="cascader-search-footer">
            <button
              type="button"
              class="cascader-custom-btn"
              :data-testid="testId ? `${testId}-use-custom` : undefined"
              @click="commitCode(trimmedInputText)"
            >
              直接使用手动编码：<code>{{ customPreviewCode }}</code>
            </button>
          </div>
        </div>

        <div v-else class="cascader-columns">
          <div
            class="cascader-col"
            :data-testid="testId ? `${testId}-col-1` : undefined"
          >
            <div
              v-for="node in l1Nodes"
              :key="node.code"
              role="option"
              :aria-selected="canonicalSelectedCode === node.code"
              class="cascader-node"
              :class="{
                'is-active': activeL1Code === node.code,
                'is-selected': canonicalSelectedCode === node.code,
              }"
              :data-code="node.code"
              @click="handleNodeClick(node)"
            >
              <button
                v-if="node.selectable"
                type="button"
                class="cascader-radio"
                :class="{ 'is-checked': canonicalSelectedCode === node.code }"
                :aria-label="`选择 ${node.code} ${node.name}`"
                :data-testid="testId ? `${testId}-radio-${node.code}` : undefined"
                @click.stop="commitCode(node.code)"
              >
                <span class="cascader-radio-dot" />
              </button>
              <span class="cascader-node-label" :title="`${node.code} ${node.name}`">
                <span class="cascader-node-code">{{ node.code }}</span>
                <span class="cascader-node-name">{{ node.name }}</span>
              </span>
              <el-icon v-if="node.children?.length" class="cascader-node-arrow">
                <ArrowRight />
              </el-icon>
            </div>
          </div>

          <div
            v-if="l2Nodes.length > 0"
            class="cascader-col"
            :data-testid="testId ? `${testId}-col-2` : undefined"
          >
            <div
              v-for="node in l2Nodes"
              :key="node.code"
              role="option"
              :aria-selected="canonicalSelectedCode === node.code"
              class="cascader-node"
              :class="{
                'is-active': activeL2Code === node.code,
                'is-selected': canonicalSelectedCode === node.code,
              }"
              :data-code="node.code"
              @click="handleNodeClick(node)"
            >
              <button
                v-if="node.selectable"
                type="button"
                class="cascader-radio"
                :class="{ 'is-checked': canonicalSelectedCode === node.code }"
                :aria-label="`选择 ${node.code} ${node.name}`"
                :data-testid="testId ? `${testId}-radio-${node.code}` : undefined"
                @click.stop="commitCode(node.code)"
              >
                <span class="cascader-radio-dot" />
              </button>
              <span class="cascader-node-label" :title="`${node.code} ${node.name}`">
                <span class="cascader-node-code">{{ node.code }}</span>
                <span class="cascader-node-name">{{ node.name }}</span>
              </span>
              <el-icon v-if="node.children?.length" class="cascader-node-arrow">
                <ArrowRight />
              </el-icon>
            </div>
          </div>

          <div
            v-if="l3Nodes.length > 0"
            class="cascader-col"
            :data-testid="testId ? `${testId}-col-3` : undefined"
          >
            <div
              v-for="node in l3Nodes"
              :key="node.code"
              role="option"
              :aria-selected="canonicalSelectedCode === node.code"
              class="cascader-node"
              :class="{
                'is-selected': canonicalSelectedCode === node.code,
              }"
              :data-code="node.code"
              @click="handleNodeClick(node)"
            >
              <button
                v-if="node.selectable"
                type="button"
                class="cascader-radio"
                :class="{ 'is-checked': canonicalSelectedCode === node.code }"
                :aria-label="`选择 ${node.code} ${node.name}`"
                :data-testid="testId ? `${testId}-radio-${node.code}` : undefined"
                @click.stop="commitCode(node.code)"
              >
                <span class="cascader-radio-dot" />
              </button>
              <span class="cascader-node-label" :title="`${node.code} ${node.name}`">
                <span class="cascader-node-code">{{ node.code }}</span>
                <span class="cascader-node-name">{{ node.name }}</span>
              </span>
            </div>
          </div>
        </div>
      </div>
    </el-popover>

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
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { ArrowDown, ArrowRight } from '@element-plus/icons-vue'
import {
  checkCcsCodeFormat,
  checkIcsCodeFormat,
  normalizeCcsCode,
  normalizeIcsCode,
} from '@ses/shared'
import {
  findClassificationByNormalized,
  findClassificationEntry,
  findClassificationPath,
  getCatalogTotalCount,
  getClassificationTree,
  searchClassifications,
  type ClassificationScheme,
  type ClassificationTreeNode,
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

const triggerRef = ref<HTMLElement | null>(null)
const popperRef = ref<HTMLElement | null>(null)
const popoverVisible = ref(false)
const isSearching = ref(false)
const inputText = ref(props.modelValue)
const activeL1Code = ref('')
const activeL2Code = ref('')
const activeSearchIndex = ref(0)

const schemeLabel = computed(() => (props.scheme === 'ics' ? 'ICS 分类号' : 'CCS 分类号'))
const resolvedPlaceholder = computed(() => props.placeholder
  ?? (props.scheme === 'ics' ? '搜索或逐级选择 ICS 号（如 35.240.99）' : '搜索或逐级选择 CCS 号（如 L 70）'))
const resolvedAriaLabel = computed(() => props.ariaLabel ?? schemeLabel.value)

const totalCount = computed(() => getCatalogTotalCount(props.scheme))
const l1Nodes = computed(() => getClassificationTree(props.scheme))

const activeL1Node = computed(() => l1Nodes.value.find((node) => node.code === activeL1Code.value))
const l2Nodes = computed(() => activeL1Node.value?.children ?? [])

const activeL2Node = computed(() => l2Nodes.value.find((node) => node.code === activeL2Code.value))
const l3Nodes = computed(() => activeL2Node.value?.children ?? [])

const columnCount = computed(() => {
  if (l3Nodes.value.length > 0) return 3
  if (l2Nodes.value.length > 0) return 2
  return 1
})

const popoverWidth = computed(() => {
  if (isSearching.value) return 460
  if (columnCount.value === 3) return 760
  if (columnCount.value === 2) return 520
  return 290
})

const matchedEntry = computed(() => findClassificationEntry(props.scheme, props.modelValue))
const canonicalSelectedCode = computed(() => {
  if (matchedEntry.value) return matchedEntry.value.code
  return props.scheme === 'ccs'
    ? (findClassificationByNormalized('ccs', props.modelValue)?.code ?? '')
    : ''
})

const trimmedInputText = computed(() => inputText.value.trim())

function isCodeShapedInput(raw: string): boolean {
  const trimmed = raw.trim()
  if (!trimmed) return false
  if (props.scheme === 'ics') {
    return checkIcsCodeFormat(trimmed).valid
  }
  const check = checkCcsCodeFormat(trimmed)
  return check.valid || Boolean(check.needsSpacing && check.normalized)
}

const exactCatalogMatch = computed(() => (
  trimmedInputText.value ? findClassificationByNormalized(props.scheme, trimmedInputText.value) : undefined
))

const canUseCustomInput = computed(() => (
  Boolean(trimmedInputText.value) && !exactCatalogMatch.value && isCodeShapedInput(trimmedInputText.value)
))

const customPreviewCode = computed(() => normalizeForEmit(trimmedInputText.value))

const searchResult = computed(() => {
  if (!isSearching.value) {
    return { items: [], totalMatched: 0 }
  }
  return searchClassifications(props.scheme, {
    query: inputText.value,
    selectedCode: props.modelValue,
    limit: 60,
  })
})

const breadcrumbText = computed(() => {
  const parts: string[] = []
  if (activeL1Node.value) {
    parts.push(`${activeL1Node.value.code} ${activeL1Node.value.name}`)
  }
  if (activeL2Node.value) {
    parts.push(`${activeL2Node.value.code} ${activeL2Node.value.name}`)
  }
  if (parts.length > 0) {
    return parts.join('  /  ')
  }
  return props.scheme === 'ics'
    ? '点击大类逐级展开，点击左侧圆圈或末级即可选中'
    : '点击大类与二级分组逐级展开，选择具体类目'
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
        ? '国际标准分类号，支持三级逐级选择或关键词检索'
        : '中国标准文献分类号，支持三级逐级选择或关键词检索',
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

function syncTreePathFromCode(code: string) {
  const path = findClassificationPath(props.scheme, code)
  activeL1Code.value = path[0]?.code ?? ''
  activeL2Code.value = path[1]?.code ?? ''
}

function openPopover() {
  if (props.disabled) return
  if (!popoverVisible.value) {
    if (!isSearching.value) {
      syncTreePathFromCode(props.modelValue)
    }
    popoverVisible.value = true
  }
}

function closePopover(revertSearch = true) {
  popoverVisible.value = false
  if (revertSearch && isSearching.value) {
    isSearching.value = false
    activeSearchIndex.value = 0
    inputText.value = props.modelValue
  }
}

function togglePopover() {
  if (props.disabled) return
  if (popoverVisible.value) {
    closePopover(true)
  } else {
    openPopover()
  }
}

function handleInputFocus() {
  openPopover()
}

function handleInputClick() {
  openPopover()
}

function handleSearchInput(val: string | number) {
  const next = String(val ?? '')
  inputText.value = next
  activeSearchIndex.value = 0
  if (!next.trim()) {
    isSearching.value = false
    activeL1Code.value = ''
    activeL2Code.value = ''
    if (props.modelValue !== '') {
      emit('update:modelValue', '')
    }
    openPopover()
    return
  }
  isSearching.value = true
  if (!popoverVisible.value) {
    popoverVisible.value = true
  }
}

function handleClear() {
  isSearching.value = false
  activeSearchIndex.value = 0
  inputText.value = ''
  activeL1Code.value = ''
  activeL2Code.value = ''
  emit('update:modelValue', '')
}

function exitSearchMode() {
  isSearching.value = false
  activeSearchIndex.value = 0
  inputText.value = props.modelValue
  syncTreePathFromCode(props.modelValue)
}

function handleNodeClick(node: ClassificationTreeNode) {
  if (node.level === 1) {
    activeL1Code.value = node.code
    activeL2Code.value = ''
    if (!node.children?.length && node.selectable) {
      commitCode(node.code)
    }
    return
  }

  if (node.level === 2) {
    activeL2Code.value = node.code
    if (!node.children?.length && node.selectable) {
      commitCode(node.code)
    }
    return
  }

  if (node.selectable) {
    commitCode(node.code)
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

function commitCode(raw: string) {
  const normalized = normalizeForEmit(raw)
  isSearching.value = false
  activeSearchIndex.value = 0
  inputText.value = normalized
  syncTreePathFromCode(normalized)
  popoverVisible.value = false
  emit('update:modelValue', normalized)
}

function moveSearchHighlight(delta: 1 | -1) {
  if (!isSearching.value || searchResult.value.items.length === 0) return
  if (!popoverVisible.value) {
    popoverVisible.value = true
  }
  const len = searchResult.value.items.length
  activeSearchIndex.value = (activeSearchIndex.value + delta + len) % len
}

function handleEnter() {
  if (!trimmedInputText.value) {
    closePopover(false)
    return
  }
  if (exactCatalogMatch.value) {
    commitCode(exactCatalogMatch.value.code)
    return
  }
  if (isSearching.value && searchResult.value.items.length > 0) {
    const target = searchResult.value.items[activeSearchIndex.value] ?? searchResult.value.items[0]
    if (target) {
      commitCode(target.code)
      return
    }
  }
  if (canUseCustomInput.value) {
    commitCode(trimmedInputText.value)
  }
}

function applyNormalized(target: string) {
  inputText.value = target
  syncTreePathFromCode(target)
  emit('update:modelValue', target)
}

function handleDocumentMouseDown(event: MouseEvent) {
  if (!popoverVisible.value) return
  const target = event.target as Node | null
  if (!target) return
  if (triggerRef.value?.contains(target) || popperRef.value?.contains(target)) {
    return
  }
  closePopover(true)
}

watch(
  () => props.modelValue,
  (val) => {
    if (!isSearching.value) {
      inputText.value = val
      if (popoverVisible.value) {
        syncTreePathFromCode(val)
      }
    }
  },
)

watch(
  () => props.scheme,
  () => {
    popoverVisible.value = false
    isSearching.value = false
    activeSearchIndex.value = 0
    inputText.value = props.modelValue
    activeL1Code.value = ''
    activeL2Code.value = ''
  },
)

watch(
  () => props.disabled,
  (disabled) => {
    if (disabled) {
      closePopover(true)
    }
  },
)

onMounted(() => {
  document.addEventListener('mousedown', handleDocumentMouseDown)
})

onBeforeUnmount(() => {
  document.removeEventListener('mousedown', handleDocumentMouseDown)
})
</script>

<style scoped>
.classification-field {
  width: 100%;
  min-width: 0;
}

.classification-trigger,
.full-width {
  width: 100%;
}

.classification-trigger :deep(.el-input__inner) {
  font-family: var(--ses-font-mono);
}

.classification-caret-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 20px;
  height: 20px;
  padding: 0;
  border: none;
  background: transparent;
  color: var(--ses-ink-4);
  cursor: pointer;
  transition: transform 0.16s ease, color 0.16s ease;
}

.classification-caret-btn:hover:not(:disabled) {
  color: var(--ses-ink-2);
}

.classification-caret-btn.is-open {
  transform: rotate(180deg);
  color: var(--ses-accent);
}

.classification-caret-btn:disabled {
  cursor: not-allowed;
  opacity: 0.5;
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

.ses-cascader-panel {
  display: flex;
  flex-direction: column;
  background: var(--ses-surface);
  color: var(--ses-ink);
}

.cascader-topbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 8px 12px;
  border-bottom: 1px solid var(--ses-line);
  background: var(--ses-surface-2);
  font-size: 11px;
  color: var(--ses-ink-3);
}

.cascader-breadcrumb,
.cascader-status {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.cascader-count {
  flex: 0 0 auto;
  color: var(--ses-ink-4);
}

.cascader-back-btn {
  flex: 0 0 auto;
  padding: 2px 8px;
  border: 1px solid var(--ses-line);
  border-radius: 5px;
  background: var(--ses-surface);
  color: var(--ses-ink-2);
  font-size: 11px;
  cursor: pointer;
}

.cascader-back-btn:hover {
  border-color: var(--ses-accent);
  color: var(--ses-accent);
}

.cascader-columns {
  display: flex;
  align-items: stretch;
  min-height: 240px;
  max-height: 296px;
}

.cascader-col {
  flex: 1 1 0;
  min-width: 210px;
  max-height: 296px;
  overflow-y: auto;
  padding: 6px 0;
  border-right: 1px solid var(--ses-line);
}

.cascader-col:last-child {
  border-right: none;
}

.cascader-node {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 32px;
  padding: 5px 10px 5px 12px;
  cursor: pointer;
  font-size: 12px;
  line-height: 1.35;
  color: var(--ses-ink-2);
  transition: background-color 0.12s ease, color 0.12s ease;
}

.cascader-node:hover {
  background: var(--ses-surface-2);
  color: var(--ses-ink);
}

.cascader-node.is-active {
  background: var(--ses-surface-2);
  color: var(--ses-ink);
  font-weight: 600;
}

.cascader-node.is-selected {
  background: var(--ses-accent-soft);
  color: var(--ses-accent);
  font-weight: 600;
}

.cascader-radio {
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 14px;
  height: 14px;
  padding: 0;
  border: 1.5px solid var(--ses-ink-4);
  border-radius: 50%;
  background: var(--ses-surface);
  cursor: pointer;
  transition: border-color 0.12s ease, background-color 0.12s ease;
}

.cascader-radio:hover {
  border-color: var(--ses-accent);
}

.cascader-radio.is-checked {
  border-color: var(--ses-accent);
}

.cascader-radio-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: transparent;
}

.cascader-radio.is-checked .cascader-radio-dot {
  background: var(--ses-accent);
}

.cascader-node-label {
  flex: 1 1 auto;
  display: flex;
  align-items: baseline;
  gap: 5px;
  min-width: 0;
  overflow: hidden;
}

.cascader-node-code {
  flex: 0 0 auto;
  font-family: var(--ses-font-mono);
  font-weight: 600;
}

.cascader-node-name {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.cascader-node-arrow {
  flex: 0 0 auto;
  font-size: 12px;
  color: var(--ses-ink-4);
}

.cascader-search-wrap {
  display: flex;
  flex-direction: column;
}

.cascader-search-list {
  max-height: 270px;
  overflow-y: auto;
  padding: 6px 0;
}

.cascader-search-item {
  width: 100%;
  display: flex;
  align-items: baseline;
  gap: 8px;
  padding: 7px 12px;
  border: none;
  background: transparent;
  text-align: left;
  font-family: inherit;
  font-size: 12px;
  color: var(--ses-ink);
  cursor: pointer;
}

.cascader-search-item:hover {
  background: var(--ses-surface-2);
}

.cascader-search-item.is-highlighted {
  background: var(--ses-surface-2);
  box-shadow: inset 2px 0 0 var(--ses-accent);
}

.cascader-search-item.is-selected {
  background: var(--ses-accent-soft);
}

.cascader-search-code {
  flex: 0 0 auto;
  min-width: 64px;
  font-family: var(--ses-font-mono);
  font-weight: 600;
  color: var(--ses-accent);
}

.cascader-search-name {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.cascader-search-parent {
  flex: 0 1 150px;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--ses-ink-4);
  font-size: 11px;
  text-align: right;
}

.cascader-empty {
  padding: 20px 12px;
  text-align: center;
  color: var(--ses-ink-4);
  font-size: 12px;
}

.cascader-search-footer {
  padding: 8px 12px;
  border-top: 1px solid var(--ses-line);
  background: var(--ses-surface-2);
}

.cascader-custom-btn {
  width: 100%;
  padding: 5px 10px;
  border: 1px dashed var(--ses-line-2);
  border-radius: 6px;
  background: var(--ses-surface);
  color: var(--ses-ink-2);
  font-size: 11.5px;
  text-align: left;
  cursor: pointer;
}

.cascader-custom-btn:hover {
  border-color: var(--ses-accent);
  color: var(--ses-accent);
}

.cascader-custom-btn code {
  font-family: var(--ses-font-mono);
  font-weight: 600;
}
</style>

<style>
.el-popover.ses-classification-popper {
  padding: 0;
  border: 1px solid var(--ses-line-2);
  border-radius: var(--ses-r-lg);
  background: var(--ses-surface);
  box-shadow: var(--ses-shadow-2);
  max-width: calc(100vw - 32px);
  overflow: hidden;
}
</style>
