<template>
  <div v-if="position" class="quote-menu" :style="position" @mousedown.prevent>
    <button data-quote type="button" :disabled="busy" :data-quote-busy="busy || undefined" @click="attach">
      {{ busy ? '正在核对版本…' : '添加到对话' }}
    </button>
    <button type="button" aria-label="取消引用" @click="hide">×</button>
    <span v-if="error" role="alert" data-quote-error>{{ error }}</span>
  </div>
</template>
<script setup lang="ts">
import { onMounted, onBeforeUnmount, ref } from 'vue'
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
const position = ref<{left: string; top: string} | null>(null)
let attempt = 0

function hide() {
  attempt++
  busy.value = false
  position.value = null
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
  const native = window.getSelection()
  const rect = native?.rangeCount ? native.getRangeAt(0).getBoundingClientRect() : undefined
  const x = event ? event.clientX : rect?.left ?? 20
  const y = event ? event.clientY : (rect?.bottom ?? 100) + 6
  position.value = { left: Math.max(4, Math.min(x, window.innerWidth - 250)) + 'px',
    top: Math.max(4, Math.min(y, window.innerHeight - 80)) + 'px' }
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
  props.editor.on('selectionUpdate', selectionChanged)
  props.editor.view.dom.addEventListener('contextmenu', update)
})
onBeforeUnmount(() => {
  hide()
  props.editor.off('selectionUpdate', selectionChanged)
  if (!props.editor.isDestroyed) props.editor.view.dom.removeEventListener('contextmenu', update)
})
</script>
<style scoped>
.quote-menu { position: fixed; z-index: 2100; background: #202b42; color: white; border-radius: 8px; padding: 3px; max-width: min(240px, 94vw); box-shadow: 0 4px 16px #1113; }
.quote-menu button { color: inherit; padding: 6px 10px; cursor: pointer; border: 0; background: transparent; font-size: 13px; }
.quote-menu button:hover { background: #ffffff20; }
.quote-menu span { display: block; padding: 6px; font-size: 12px; }
</style>
