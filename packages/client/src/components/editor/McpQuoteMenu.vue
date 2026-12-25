<template>
  <div v-if="shown" ref="menu" class="quote-menu" role="group" aria-label="选区引用" @mousedown.prevent>
    <button data-quote type="button" :disabled="busy" :data-quote-busy="busy || undefined" @click="attach">
      <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.4" aria-hidden="true">
        <path d="M5 11.5H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v5.5a2 2 0 0 1-2 2H9l-4 3zM6 6.8h4M8 4.8v4"/>
      </svg>
      {{ busy ? '正在核对版本…' : '添加到对话' }}
    </button>
    <button type="button" aria-label="取消引用" title="取消引用 (Esc)" @click="hide">
      <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-linecap="round" stroke-width="1.5" aria-hidden="true">
        <path d="m3.5 3.5 7 7m0-7-7 7"/>
      </svg>
    </button>
    <span v-if="error" role="alert" data-quote-error>{{ error }}</span>
  </div>
</template>
<script setup lang="ts">
import { nextTick, onMounted, onBeforeUnmount, ref, watch } from 'vue'
import type { Editor } from '@tiptap/core'
import { TextSelection } from '@tiptap/pm/state'
import type { DocumentPersistence } from '@/composables/useDocumentPersistence'
import { useDocumentStore } from '@/stores/document'
import { getEmbedSession } from '@/mcp-embed/handshake'
import { prepareQuote } from '@/mcp-embed/quote'

const props = defineProps<{ editor: Editor; persistence: DocumentPersistence; landscapeDirty: () => boolean }>()
const store = useDocumentStore()
const session = getEmbedSession()!
const busy = ref(false)
const error = ref('')
const menu = ref<HTMLElement>()
const shown = ref(false)
let attempt = 0

function hide() {
  attempt++
  busy.value = false
  shown.value = false
  error.value = ''
}
function update(event?: MouseEvent) {
  if (busy.value) return
  const { editor } = props
  const selection = editor.state.selection
  if (!(selection instanceof TextSelection) || selection.empty ||
      !editor.state.doc.textBetween(selection.from, selection.to).trim()) return hide()
  event?.preventDefault()
  error.value = ''
  shown.value = true
  void nextTick(place)
}

function place() {
  const el = menu.value
  if (!el || !shown.value || props.editor.isDestroyed) return
  const { view } = props.editor
  const selection = window.getSelection()
  const rect = selection?.rangeCount && view.dom.contains(selection.anchorNode)
    ? selection.getRangeAt(0).getBoundingClientRect()
    : view.coordsAtPos(view.state.selection.head)
  const canvas = view.dom.closest('.ed-main')?.getBoundingClientRect()
  const gap = 8
  const top = Math.max(0, canvas?.top ?? 0) + gap
  const bottom = Math.min(window.innerHeight, canvas?.bottom ?? window.innerHeight) - gap
  const { width, height } = el.getBoundingClientRect()
  const x = (rect.left + rect.right - width) / 2
  const spaceAbove = rect.top - top
  const spaceBelow = bottom - rect.bottom
  // 优先放在选区上方；两侧都放不下时，尽量少遮住正文。
  const above = spaceAbove >= height + gap || spaceAbove >= spaceBelow
  const y = above ? rect.top - gap - height : rect.bottom + gap
  el.style.left = Math.max(gap, Math.min(x, window.innerWidth - width - gap)) + 'px'
  el.style.top = Math.max(gap, Math.min(Math.max(top, y), bottom - height)) + 'px'
  el.style.visibility = rect.bottom < top - gap || rect.top > bottom + gap ? 'hidden' : 'visible'
}
watch([busy, error], place, { flush: 'post' })
function onKeydown(event: KeyboardEvent) {
  if (shown.value && event.key === 'Escape' && !event.isComposing) hide()
}
const selectionChanged = () => update()
async function attach() {
  if (busy.value) return
  const token = ++attempt
  busy.value = true
  const quote = await prepareQuote(props.editor, session.ref, props.persistence,
    () => store.currentDocument, props.landscapeDirty).catch(() => null)
  if (token !== attempt || session !== getEmbedSession()) return
  busy.value = false
  if (!quote) {
    error.value = props.landscapeDirty() ? '请先应用或取消横页表格修改。' : '正文尚未保存、版本或选区已变化，请检查后重新选择纯文本。'
    return
  }
  session.port.postMessage({ type: 'ses:quote', quote })
  hide()
}
onMounted(() => {
  document.addEventListener('keydown', onKeydown)
  window.addEventListener('resize', place)
  window.addEventListener('scroll', place, true)
  props.editor.on('selectionUpdate', selectionChanged)
  props.editor.view.dom.addEventListener('contextmenu', update)
})
onBeforeUnmount(() => {
  hide()
  document.removeEventListener('keydown', onKeydown)
  window.removeEventListener('resize', place)
  window.removeEventListener('scroll', place, true)
  props.editor.off('selectionUpdate', selectionChanged)
  if (!props.editor.isDestroyed) props.editor.view.dom.removeEventListener('contextmenu', update)
})
</script>
<style scoped>
.quote-menu {
  position: fixed; z-index: 2100; display: grid; grid-template-columns: 1fr auto; align-items: center;
  box-sizing: border-box; width: max-content; max-width: min(256px, calc(100vw - 16px));
  padding: 4px; border-radius: 12px; background: var(--ses-ink); color: var(--ses-surface);
  box-shadow: 0 2px 4px #10132114, 0 6px 18px #10132126;
}
.quote-menu button {
  display: inline-flex; justify-content: center; align-items: center; gap: 7px; min-height: 32px;
  color: inherit; padding: 5px 10px; cursor: pointer; border: 0; border-radius: 8px;
  background: transparent; font: 500 13px/1.5 var(--ses-font-ui);
}
.quote-menu button:enabled:hover { background: #8883; }
.quote-menu button:focus-visible { outline: 2px solid currentColor; outline-offset: -2px; }
.quote-menu button:disabled { opacity: .75; cursor: progress; }
.quote-menu button + button { padding: 5px 9px; position: relative; margin-left: 3px; }
.quote-menu button + button::before {
  content: ""; position: absolute; left: -2px; height: 16px; border-left: 1px solid currentColor; opacity: .25;
}
.quote-menu span { grid-column: 1 / -1; padding: 4px 10px 6px; font-size: 12px; line-height: 1.6; }
</style>
