<template>
  <div class="version-panel">
    <div class="version-panel-header">
      <h3>版本历史</h3>
      <div class="header-actions">
        <el-button size="small" type="primary" :disabled="readOnly" @click="openCreateDialog">
          保存版本
        </el-button>
        <el-button size="small" @click="$emit('close')">关闭</el-button>
      </div>
    </div>

    <!-- 版本列表 -->
    <div class="version-list" v-loading="versionStore.loading">
      <div v-if="versionStore.sortedVersions.length === 0" class="empty-hint">
        暂无历史版本，点击"保存版本"创建第一个版本快照。
      </div>

      <div
        v-for="version in versionStore.sortedVersions"
        :key="version.id"
        class="version-item"
        :class="{ selected: selectedVersionIds.includes(version.id!), 'is-ai': version.source === 'ai' }"
        :data-source="version.source"
        @click="toggleSelect(version)"
      >
        <div class="version-item-header">
          <div class="version-item-left">
            <el-checkbox
              :model-value="selectedVersionIds.includes(version.id!)"
              @change="toggleSelect(version)"
              @click.stop
              size="small"
            />
            <span class="version-no">v{{ version.versionNo }}</span>
            <el-tag :type="stageTagType(version.stage)" size="small" effect="plain">
              {{ stageLabel(version.stage) }}
            </el-tag>
            <el-tag
              v-if="sourceLabel(version.source)"
              class="version-source-tag"
              :data-source="version.source"
              :title="version.client ? `写入方：${version.client}` : undefined"
              type="warning"
              size="small"
              :effect="version.source === 'ai' ? 'dark' : 'light'"
            >
              {{ sourceLabel(version.source) }}
            </el-tag>
          </div>
          <span class="version-time">{{ formatTime(version.createdAt) }}</span>
        </div>
        <div v-if="version.client" class="version-client">写入方：{{ version.client }}</div>
        <div v-if="version.note" class="version-note">{{ version.note }}</div>
        <div class="version-actions">
          <el-button v-if="previousVersion(version)" link size="small" type="primary" data-action="view-ai-change" @click.stop="viewChange(version)">查看本次修改</el-button>
          <el-button link size="small" :disabled="readOnly" @click.stop="restoreVersion(version)">回退</el-button>
        </div>
      </div>
    </div>

    <!-- 底部操作栏 -->
    <div class="version-panel-footer" v-if="selectedVersionIds.length === 2">
      <el-button type="primary" size="small" @click="compareSelected">
        比对选中的两个版本
      </el-button>
    </div>
    <div class="version-panel-footer hint" v-else-if="versionStore.sortedVersions.length >= 2">
      选择两个版本进行差异比对
    </div>

    <!-- 创建版本对话框 -->
    <el-dialog v-model="showCreateDialog" title="保存版本" width="440px" append-to-body>
      <el-form label-width="80px" :model="createForm">
        <el-form-item label="版本号">
          <el-input v-model="createForm.versionNo" placeholder="如 1.0、1.1" />
        </el-form-item>
        <el-form-item label="阶段">
          <el-select v-model="createForm.stage" style="width: 100%">
            <el-option label="工作草案" value="working_draft" />
            <el-option label="征求意见稿" value="comment_draft" />
            <el-option label="送审讨论稿" value="review_discussion_draft" />
            <el-option label="送审稿" value="review_draft" />
            <el-option label="报批稿" value="approval_draft" />
            <el-option label="公示稿" value="public_draft" />
            <el-option label="发布稿" value="published" />
          </el-select>
        </el-form-item>
        <el-form-item label="备注">
          <el-input
            v-model="createForm.note"
            type="textarea"
            :rows="3"
            placeholder="版本变更说明（可选）"
          />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="showCreateDialog = false">取消</el-button>
        <el-button type="primary" @click="handleCreateVersion" :loading="creating" :disabled="readOnly">确定</el-button>
      </template>
    </el-dialog>

    <el-dialog v-model="showEarliestRestore" title="回退确认" width="440px" append-to-body>
      <p>当前未保存的编辑内容将丢失。请选择要回退的内容。</p>
      <template #footer>
        <el-button @click="showEarliestRestore = false">取消</el-button>
        <el-button :disabled="readOnly" @click="restoreEarliest(false)">回退到保存的版本</el-button>
        <el-button type="warning" :disabled="readOnly" @click="restoreEarliest(true)">回退到本次修改前</el-button>
      </template>
    </el-dialog>

    <!-- 差异比对对话框 -->
    <el-dialog
      v-model="showDiff"
      :title="changeVersion ? (changeVersion.source === 'import' ? '本次导入修改' : changeVersion.source === 'ai' ? '本次 AI 修改' : '本次修改（人工保存）') : '版本差异比对'"
      width="85%"
      append-to-body
      class="diff-dialog"
    >
      <!-- 单版本修改：显示所选版本及其基准。 -->
      <div class="diff-header" v-if="changeVersion" data-testid="ai-change-header">
        <div class="diff-version old">
          <span class="diff-label">修改前</span>
          {{ changeUsesBase ? (changeVersion.source === 'import' ? '导入前的本地正文' : 'AI 写入前的内容') : `上一版本 v${changePrevious?.versionNo}` }}
        </div>
        <span class="diff-arrow">→</span>
        <div class="diff-version new">
          <span class="diff-label">修改后</span>
          v{{ changeVersion.versionNo }}
          <el-tag v-if="sourceLabel(changeVersion.source)" size="small" type="warning" effect="dark">{{ sourceLabel(changeVersion.source) }}</el-tag>
          <span v-if="changeVersion.client">{{ changeVersion.client }}</span>
          <span class="diff-time">{{ formatTime(changeVersion.createdAt) }}</span>
        </div>
      </div>
      <div class="diff-note" v-if="changeVersion?.note">{{ changeVersion.note }}</div>
      <div class="diff-header" v-if="diffVersions">
        <div class="diff-version old">
          <span class="diff-label">旧版本</span>
          v{{ diffVersions.old.versionNo }}
          <el-tag size="small" effect="plain" :type="stageTagType(diffVersions.old.stage)">
            {{ stageLabel(diffVersions.old.stage) }}
          </el-tag>
          <span class="diff-time">{{ formatTime(diffVersions.old.createdAt) }}</span>
        </div>
        <span class="diff-arrow">→</span>
        <div class="diff-version new">
          <span class="diff-label">新版本</span>
          v{{ diffVersions.new.versionNo }}
          <el-tag size="small" effect="plain" :type="stageTagType(diffVersions.new.stage)">
            {{ stageLabel(diffVersions.new.stage) }}
          </el-tag>
          <span class="diff-time">{{ formatTime(diffVersions.new.createdAt) }}</span>
        </div>
      </div>

      <div class="diff-stats" v-if="diffResult">
        <span class="stat-added">+{{ diffResult.stats.added }} 新增</span>
        <span class="stat-removed">-{{ diffResult.stats.removed }} 删除</span>
        <span class="stat-unchanged">{{ diffResult.stats.unchanged }} 未变</span>
        <el-checkbox v-if="changeVersion" v-model="collapseUnchanged" size="small">仅显示修改处及上下文</el-checkbox>
      </div>

      <div class="diff-content" v-if="diffResult">
        <template v-for="(row, idx) in diffRows" :key="idx">
          <div v-if="row.type === 'skipped'" class="diff-line skipped">
            <span class="line-text">… 省略 {{ row.count }} 行未变内容 …</span>
          </div>
          <div v-else class="diff-line" :class="row.type">
            <span class="line-no old-no">{{ row.oldLineNo ?? '' }}</span>
            <span class="line-no new-no">{{ row.newLineNo ?? '' }}</span>
            <span class="line-prefix">{{ linePrefixChar(row.type) }}</span>
            <span class="line-text">{{ row.text }}</span>
          </div>
        </template>
        <div v-if="diffResult.lines.length === 0" class="diff-empty">
          两个版本完全相同，没有差异。
        </div>
        <div v-else-if="changeVersion && diffResult.stats.added + diffResult.stats.removed === 0" class="diff-empty">
          此次修改没有改变可比较的文本内容（可能只涉及结构或属性）。
        </div>
      </div>
      <template v-if="canRestoreChangeBase" #footer>
        <el-button type="warning" :disabled="readOnly" @click="rollbackChangeBase">回退到本次修改前</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { ref, reactive, computed, watch, onMounted } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { useVersionStore } from '@/stores/version'
import { useDocumentStore } from '@/stores/document'
import { buildXml46687Package, checkExportGuard } from '@ses/io'
import type { PMJsonNode } from '@ses/shared'
import { diffDocuments, type DiffLine, type DiffResult } from '@/utils/docDiff'
import { isRevisionConflict } from '@/utils/documentConflict'
import { formatXmlProblems } from '@/utils/xmlProblems'
import type { VersionData, VersionSource } from '@/api/version'

const props = defineProps<{
  documentId: number
  /** 获取当前编辑器内容的回调 */
  getContent: () => Record<string, unknown>
  /** 获取编辑器 ProseMirror doc 用于 XML 序列化 */
  getDoc: () => unknown | null
  /** 设置编辑器内容的回调 */
  setContent: (content: Record<string, unknown>) => void
  /** 当前页面对应文档已删除或恢复：保留版本查看能力，但禁止保存和回退。 */
  readOnly?: boolean
}>()

const emit = defineEmits<{
  close: []
  /** 保存版本时发现文档已被他处修改（409），编辑器内容没有写入文档 */
  conflict: [error?: unknown]
}>()

const versionStore = useVersionStore()
const documentStore = useDocumentStore()

const showCreateDialog = ref(false)
const showDiff = ref(false)
const showEarliestRestore = ref(false)
const earliestRestore = ref<{ version: VersionData; base: Record<string, unknown> } | null>(null)
let restoreRequest = 0
const creating = ref(false)
const selectedVersionIds = ref<number[]>([])

const diffVersions = ref<{ old: VersionData; new: VersionData } | null>(null)
const diffResult = ref<DiffResult | null>(null)
/** 单版本差异所需的完整状态；两版本比较时为空。 */
const changeDialog = ref<{
  version: VersionData
  previous: VersionData
  usesBase: boolean
  restoreContent: Record<string, unknown> | null
} | null>(null)
const changeVersion = computed(() => changeDialog.value?.version ?? null)
const changePrevious = computed(() => changeDialog.value?.previous ?? null)
const changeUsesBase = computed(() => changeDialog.value?.usesBase ?? false)
const canRestoreChangeBase = computed(() => Boolean(changeDialog.value?.restoreContent))
const collapseUnchanged = ref(true)
let diffRequest = 0

const createForm = reactive({
  versionNo: '',
  stage: documentStore.currentDocument?.stage || 'working_draft',
  note: '',
})

/** 最近一次自动建议的版本号：表单里仍是它，说明用户没有手动改过，可以随最新列表更新。 */
let suggestedVersionNo = ''

function suggestVersionNo() {
  suggestedVersionNo = versionStore.getNextVersionNo(createForm.stage)
  createForm.versionNo = suggestedVersionNo
}

function openCreateDialog() {
  if (props.readOnly) return
  const automatic = createForm.versionNo === suggestedVersionNo
  createForm.stage = documentStore.currentDocument?.stage || 'working_draft'
  if (automatic) suggestVersionNo()
  showCreateDialog.value = true
}

onMounted(async () => {
  await versionStore.fetchVersions(props.documentId)
  if (!createForm.versionNo || createForm.versionNo === suggestedVersionNo) suggestVersionNo()
})

watch(() => createForm.stage, () => {
  if (createForm.versionNo === suggestedVersionNo) suggestVersionNo()
}, { flush: 'sync' })
watch(() => versionStore.sortedVersions, () => {
  if (createForm.versionNo === suggestedVersionNo) suggestVersionNo()
})

const predecessors = computed(() => {
  const versions = versionStore.sortedVersions
  return new Map(versions.map((version, index) => [version.id, versions[index + 1]]))
})
function previousVersion(version: VersionData): VersionData | undefined {
  return predecessors.value.get(version.id)
}

function validBase(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value) && (value as Record<string, unknown>).type === 'doc'
}

function stableStringify(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`
  if (typeof value === 'object' && value !== null) {
    const object = value as Record<string, unknown>
    return `{${Object.keys(object).sort().map(key => `${JSON.stringify(key)}:${stableStringify(object[key])}`).join(',')}}`
  }
  return JSON.stringify(value) ?? 'undefined'
}

type DiffRow = DiffLine | { type: 'skipped'; count: number }
const DIFF_CONTEXT_LINES = 2

/** 单版本修改默认折叠远离修改处的未变行；两版本比较保持原样全部显示。 */
const diffRows = computed<DiffRow[]>(() => {
  const lines = diffResult.value?.lines ?? []
  if (!changeVersion.value || !collapseUnchanged.value) return lines
  const keep = lines.map(() => false)
  lines.forEach((line, index) => {
    if (line.type === 'unchanged') return
    const from = Math.max(0, index - DIFF_CONTEXT_LINES)
    const to = Math.min(lines.length - 1, index + DIFF_CONTEXT_LINES)
    for (let i = from; i <= to; i += 1) keep[i] = true
  })
  const rows: DiffRow[] = []
  let skipped = 0
  lines.forEach((line, index) => {
    if (keep[index]) {
      if (skipped > 0) rows.push({ type: 'skipped', count: skipped })
      skipped = 0
      rows.push(line)
    } else {
      skipped += 1
    }
  })
  if (skipped > 0) rows.push({ type: 'skipped', count: skipped })
  return rows
})

/** 阶段显示标签 */
const stageLabels: Record<string, string> = {
  working_draft: '工作草案',
  comment_draft: '征求意见稿',
  review_discussion_draft: '送审讨论稿',
  review_draft: '送审稿',
  approval_draft: '报批稿',
  public_draft: '公示稿',
  published: '发布稿',
}

function stageLabel(stage: string): string {
  return stageLabels[stage] || stage
}

/** 非人工来源才显示标签；旧数据没有 source 时按 human 处理 */
const sourceLabels: Partial<Record<VersionSource, string>> = {
  ai: 'AI 修改',
  import: '导入 .ses',
}

function sourceLabel(source?: VersionSource): string {
  return source ? sourceLabels[source] ?? '' : ''
}

function stageTagType(stage: string): '' | 'success' | 'warning' | 'danger' | 'info' {
  const map: Record<string, '' | 'success' | 'warning' | 'danger' | 'info'> = {
    working_draft: 'info',
    comment_draft: '',
    review_discussion_draft: 'warning',
    review_draft: 'warning',
    approval_draft: '',
    public_draft: '',
    published: 'success',
  }
  return map[stage] || 'info'
}

function formatTime(dateStr?: string): string {
  if (!dateStr) return ''
  const d = new Date(dateStr)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

function linePrefixChar(type: string): string {
  if (type === 'added') return '+'
  if (type === 'removed') return '-'
  return ' '
}

/** 选中/取消选中版本 */
function toggleSelect(version: VersionData) {
  const id = version.id!
  const idx = selectedVersionIds.value.indexOf(id)
  if (idx >= 0) {
    selectedVersionIds.value.splice(idx, 1)
  } else {
    if (selectedVersionIds.value.length >= 2) {
      selectedVersionIds.value.shift()
    }
    selectedVersionIds.value.push(id)
  }
}

/**
 * 创建版本快照。整个流程（取内容 → 保存版本 → 把同一份内容写回文档）登记为该文档的一次本地写入：
 * 排在已有的自动保存之后执行，期间编辑器的 waitForPendingUpdates 不会返回，因此 AI 等外部写入到达时
 * 不会在中途被自动载入、也不会把本地 revision 前移到「内容仍是旧的」状态。
 * 外部写入发生在保存期间时，写回文档的 PUT 必然 409，走冲突分支，不会静默覆盖外部修改。
 */
async function handleCreateVersion() {
  if (props.readOnly) return
  if (!createForm.versionNo.trim()) {
    ElMessage.warning('请输入版本号')
    return
  }

  // 表单取点击确定时的值：排队等待期间用户可能还在改表单，但保存的是点击时确认的那一份。
  const { versionNo, stage, note } = createForm
  creating.value = true
  try {
    const saved = await documentStore.runDocumentWrite(props.documentId, async (put) => {
      // 轮到这次写入时才读取编辑器内容：前面排队的自动保存已结束，拿到的是最新的本地内容。
      const content = props.getContent()
      const doc = props.getDoc()
      const docJson = (
        doc && typeof (doc as { toJSON?: () => unknown }).toJSON === 'function'
          ? (doc as { toJSON: () => PMJsonNode }).toJSON()
          : content
      ) as PMJsonNode

      if (!docJson || Object.keys(docJson).length === 0) {
        throw new Error('编辑器内容不可用，无法生成 GB/T 46687.2 XML 快照')
      }

      const guardFailure = checkExportGuard(docJson, 'xml')
      if (guardFailure) {
        throw new Error(guardFailure.detail)
      }

      const xmlResult = await buildXml46687Package({
        pmDoc: docJson,
        documentMeta: documentStore.currentDocument?.meta,
      })
      const errorProblems = xmlResult.problems.filter((problem) => problem.severity === 'error')
      if (!xmlResult.xml || errorProblems.length > 0) {
        const detail = formatXmlProblems(errorProblems)
        throw new Error(detail || '无法生成 GB/T 46687.2 XML 快照')
      }
      const xml = xmlResult.xml

      await versionStore.createVersion({
        documentId: props.documentId,
        versionNo,
        stage,
        content,
        xml,
        note: note || undefined,
        source: 'human',
      })

      try {
        await put({ content })
      } catch (error) {
        if (!isRevisionConflict(error)) throw error
        // 版本快照已保存，但文档在别处被改过，编辑器内容没有写入文档：交给编辑器的冲突处理。
        // 在写入任务结束之前就通知编辑器，这样它等到本地写入落定后处理外部修改时，已经处于冲突状态。
        showCreateDialog.value = false
        suggestVersionNo()
        createForm.note = ''
        ElMessage.warning('版本已保存，但文档已在其他地方被修改，当前编辑内容未保存')
        emit('conflict', error)
        return false
      }
      return true
    })
    if (!saved) return

    showCreateDialog.value = false
    suggestVersionNo()
    createForm.note = ''
    ElMessage.success('版本保存成功')
  } catch (e) {
    if (isRevisionConflict(e)) emit('conflict', e)
    else ElMessage.error(`版本保存失败: ${e instanceof Error ? e.message : String(e)}`)
  } finally {
    creating.value = false
  }
}

/** 回退前的二次确认。用户取消返回 false；确认框本身出错要让用户看到。 */
async function confirmRollback(message: string): Promise<boolean> {
  try {
    await ElMessageBox.confirm(
      message,
      '回退确认',
      { type: 'warning', confirmButtonText: '确定回退', cancelButtonText: '取消' },
    )
    return true
  } catch (error) {
    // Element Plus rejects with "cancel" or "close" when the user declines.
    // Other confirmation failures are operational errors and should be visible.
    const reason = error instanceof Error ? error.message : String(error)
    if (reason !== 'cancel' && reason !== 'close') ElMessage.error(`回退失败: ${reason}`)
    return false
  }
}

/** 查看选中版本相对于上一快照或其保存的修改前正文的差异。 */
async function viewChange(version: VersionData) {
  const previous = previousVersion(version)
  if (!previous) return
  const request = ++diffRequest
  try {
    const [detail, old] = await Promise.all([
      version.source === 'ai' || version.source === 'import' || !version.content
        ? versionStore.fetchVersion(version.id!) : Promise.resolve(version),
      previous.content ? Promise.resolve(previous) : versionStore.fetchVersion(previous.id!),
    ])
    if (request !== diffRequest) return
    const usesBase = (detail.source === 'ai' || detail.source === 'import') && validBase(detail.baseContent)
    const base = usesBase ? detail.baseContent! : old.content
    if (!base || !detail.content) throw new Error('版本正文为空')
    const result = diffDocuments(base, detail.content)
    changeDialog.value = {
      version: detail,
      previous: old,
      usesBase,
      restoreContent: usesBase && stableStringify(base) !== stableStringify(old.content) ? base : null,
    }
    diffVersions.value = null
    collapseUnchanged.value = true
    diffResult.value = result
    showDiff.value = true
  } catch (error) {
    if (request === diffRequest) ElMessage.error(`加载本次修改失败: ${error instanceof Error ? error.message : String(error)}`)
  }
}

async function rollbackChangeBase() {
  if (props.readOnly || !changeDialog.value?.restoreContent) return
  const base = changeDialog.value.restoreContent
  const request = diffRequest
  if (!await confirmRollback('确定要回退到本次修改前的内容吗？此后的所有修改和当前未保存的内容都会丢失。')) return
  if (props.readOnly || request !== diffRequest || !showDiff.value) return
  try {
    props.setContent(base)
    ElMessage.success('已回退到本次修改前')
    emit('close')
  } catch (error) {
    ElMessage.error(`回退失败: ${error instanceof Error ? error.message : String(error)}`)
  }
}

/** 回退到指定版本 */
async function restoreVersion(version: VersionData) {
  if (props.readOnly) return
  const request = ++restoreRequest
  if (!previousVersion(version) && (version.source === 'ai' || version.source === 'import')) {
    try {
      const detail = await versionStore.fetchVersion(version.id!)
      if (request !== restoreRequest || props.readOnly) return
      if (validBase(detail.baseContent) && stableStringify(detail.baseContent) !== stableStringify(detail.content)) {
        earliestRestore.value = { version: detail, base: detail.baseContent }
        showEarliestRestore.value = true
        return
      }
    } catch (error) {
      if (request !== restoreRequest || props.readOnly) return
      if (!version.content) {
        ElMessage.error(`加载版本失败: ${error instanceof Error ? error.message : String(error)}`)
        return
      }
    }
  }
  if (!await confirmRollback(`确定要回退到版本 v${version.versionNo} 吗？当前未保存的编辑内容将丢失。`)) return
  if (props.readOnly || request !== restoreRequest) return

  try {
    const fullVersion = version.content
      ? version
      : await versionStore.fetchVersion(version.id!)

    if (props.readOnly || request !== restoreRequest) return
    if (!fullVersion.content) throw new Error('版本正文为空')
    props.setContent(fullVersion.content)
    ElMessage.success(`已回退到版本 v${version.versionNo}`)
    emit('close')
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error)
    ElMessage.error(`回退失败: ${reason}`)
  }
}

function restoreEarliest(useBase: boolean) {
  const choice = earliestRestore.value
  if (props.readOnly || !choice) return
  const content = useBase ? choice.base : choice.version.content
  if (!content) { ElMessage.error('版本正文为空'); return }
  try {
    props.setContent(content)
    showEarliestRestore.value = false
    ElMessage.success(useBase ? '已回退到本次修改前' : `已回退到版本 v${choice.version.versionNo}`)
    emit('close')
  } catch (error) {
    ElMessage.error(`回退失败: ${error instanceof Error ? error.message : String(error)}`)
  }
}

/** 比对选中的两个版本 */
async function compareSelected() {
  if (selectedVersionIds.value.length !== 2) return

  const request = ++diffRequest
  try {
    const [id1, id2] = selectedVersionIds.value
    const v1 = versionStore.versions.find(v => v.id === id1)!
    const v2 = versionStore.versions.find(v => v.id === id2)!

    // 加载完整内容
    const full1 = v1.content ? v1 : await versionStore.fetchVersion(id1)
    const full2 = v2.content ? v2 : await versionStore.fetchVersion(id2)

    if (request !== diffRequest) return
    // 按时间排序：旧的在左，新的在右
    const t1 = new Date(full1.createdAt || 0).getTime()
    const t2 = new Date(full2.createdAt || 0).getTime()
    const [oldVer, newVer] = (t1 < t2 || (t1 === t2 && (full1.id ?? 0) < (full2.id ?? 0))) ? [full1, full2] : [full2, full1]

    const result = diffDocuments(oldVer.content, newVer.content)
    changeDialog.value = null
    diffVersions.value = { old: oldVer, new: newVer }
    diffResult.value = result
    showDiff.value = true
  } catch (e) {
    if (request === diffRequest) ElMessage.error(`比对失败: ${e}`)
  }
}
</script>

<style scoped>
.version-panel {
  display: flex;
  flex-direction: column;
  height: 100%;
}

.version-panel-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12px 16px;
  border-bottom: 1px solid var(--el-border-color);
}

.version-panel-header h3 {
  margin: 0;
  font-size: 15px;
}

.header-actions {
  display: flex;
  gap: 8px;
}

.version-list {
  flex: 1;
  overflow-y: auto;
  scrollbar-gutter: stable;
  padding: 8px;
}

.empty-hint {
  text-align: center;
  color: #999;
  padding: 40px 16px;
  font-size: 13px;
}

.version-item {
  padding: 10px 12px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 6px;
  margin-bottom: 8px;
  cursor: pointer;
  transition: all 0.2s;
}

.version-item:hover {
  border-color: var(--el-color-primary-light-5);
  background: var(--el-fill-color-light);
}

.version-item.selected {
  border-color: var(--el-color-primary);
  background: var(--el-color-primary-light-9);
}

.version-item-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.version-item-left {
  display: flex;
  align-items: center;
  gap: 8px;
}

.version-no {
  font-weight: 600;
  font-size: 14px;
}

.version-time {
  font-size: 12px;
  color: #999;
}

.version-source-tag {
  font-weight: 600;
}

.version-item.is-ai {
  border-left: 3px solid var(--el-color-warning);
}

.version-client {
  margin-top: 6px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
  padding-left: 28px;
}

.version-client + .version-note {
  margin-top: 2px;
}

.version-note {
  margin-top: 6px;
  font-size: 12px;
  color: #666;
  padding-left: 28px;
}

.version-actions {
  margin-top: 6px;
  padding-left: 28px;
  display: flex;
  gap: 8px;
}

.version-panel-footer {
  padding: 10px 16px;
  border-top: 1px solid var(--el-border-color);
  text-align: center;
}

.version-panel-footer.hint {
  font-size: 12px;
  color: #999;
}

/* === 差异比对 === */
.diff-header {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 16px;
  margin-bottom: 12px;
  padding: 12px;
  background: #f8f8f8;
  border-radius: 6px;
}

.diff-version {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
}

.diff-label {
  font-weight: 600;
  color: #666;
}

.diff-arrow {
  font-size: 18px;
  color: #999;
}

.diff-time {
  font-size: 12px;
  color: #999;
}

.diff-stats {
  display: flex;
  gap: 16px;
  justify-content: center;
  margin-bottom: 12px;
  font-size: 13px;
}

.stat-added { color: #22863a; }
.stat-removed { color: #cb2431; }
.stat-unchanged { color: #999; }

.diff-content {
  max-height: 500px;
  overflow-y: auto;
  border: 1px solid #e1e4e8;
  border-radius: 6px;
  font-family: 'Consolas', 'Monaco', 'Courier New', monospace;
  font-size: 12px;
  line-height: 1.6;
}

.diff-line {
  display: flex;
  align-items: stretch;
  border-bottom: 1px solid #f0f0f0;
}

.diff-line:last-child {
  border-bottom: none;
}

.diff-line.added {
  background: #e6ffec;
}

.diff-line.removed {
  background: #ffeef0;
}

.diff-line.unchanged {
  background: #fff;
}

.diff-line.skipped {
  background: #f6f8fa;
  color: #999;
  justify-content: center;
}

.diff-note {
  margin-bottom: 12px;
  text-align: center;
  font-size: 13px;
  color: #666;
}

.line-no {
  display: inline-block;
  width: 40px;
  min-width: 40px;
  text-align: right;
  padding: 0 8px;
  color: #bbb;
  border-right: 1px solid #e1e4e8;
  user-select: none;
  font-size: 11px;
}

.line-prefix {
  display: inline-block;
  width: 20px;
  min-width: 20px;
  text-align: center;
  font-weight: bold;
  user-select: none;
}

.added .line-prefix { color: #22863a; }
.removed .line-prefix { color: #cb2431; }

.line-text {
  flex: 1;
  padding: 0 8px;
  white-space: pre-wrap;
  word-break: break-all;
}

.diff-empty {
  text-align: center;
  padding: 40px;
  color: #999;
}

</style>
