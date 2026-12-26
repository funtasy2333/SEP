<template>
  <div class="editor-view" :class="{ 'is-embedded': embedded }" v-loading="loading">
    <!-- =====================  TOP NAV：文档级操作  ===================== -->
    <header class="ed-nav">
      <div v-if="!embedded" class="nav-l">
        <a class="ses-brand" @click.prevent="goHome" href="#" title="返回标准库">
          <SesLogo />
          <span class="ses-brand-label">标准编辑器</span>
        </a>
        <div class="brand-sep" />
        <div
          class="doc-crumb"
          role="button"
          tabindex="0"
          :title="`${store.currentDocument?.meta?.titleCn || store.currentDocument?.title || ''}（点击编辑文件信息）`"
          @click="activeTab = 'settings'"
          @keydown.enter.prevent="activeTab = 'settings'"
        >
          <span class="std-no">{{ store.currentDocument?.meta?.standardNo || '— · 待编号' }}</span>
          <span class="crumb-title">{{ store.currentDocument?.meta?.titleCn || store.currentDocument?.title || '加载中…' }}</span>
        </div>
      </div>

      <nav class="ed-tabs" aria-label="编辑器视图">
        <button class="ed-tab" :class="{ 'is-active': activeTab === 'edit' }" @click="activeTab = 'edit'">
          文件编辑<span v-if="dirty" class="tab-dirty-mark" aria-label="正文有未保存修改" />
        </button>
        <button class="ed-tab" :class="{ 'is-active': activeTab === 'settings' }" @click="activeTab = 'settings'">
          文件设置<span v-if="settingsDirty" class="tab-dirty-mark settings-mark" aria-label="设置有未保存修改" />
        </button>
      </nav>

      <div class="nav-r">
        <button v-if="embedded && activeTab === 'edit'" type="button" class="nav-btn embed-save"
          :disabled="!dirty || saving || writeLocked || !!saveConflict || documentUnavailable"
          @click="handleSave()">保存</button>
        <span class="ses-save-pill" :class="{ 'is-saving': saving, 'is-conflict': saveConflict, 'is-dirty': !saving && !saveConflict && (dirty || settingsDirty) }">
          <span class="dot" />
          <template v-if="persistenceOperation === 'settings-save'">设置保存中…</template>
          <template v-else-if="persistenceOperation === 'xml-import'">导入中…</template>
          <template v-else-if="saving">保存中…</template>
          <template v-else-if="saveConflict">存在冲突 · 未保存</template>
          <template v-else-if="settingsDirty">设置待保存</template>
          <template v-else-if="dirty">正文待保存</template>
          <template v-else-if="lastSaved">已保存 {{ lastSaved }}</template>
          <template v-else-if="documentLoaded">已保存</template>
          <template v-else>未保存</template>
        </span>

        <div class="nav-actions" role="toolbar" aria-label="文档操作">
          <button
            class="nav-btn"
            type="button"
            title="查看文档源码（XML / JSON / HTML）"
            :disabled="archiving || ((parkedArchiveDraft || pendingArchiveRead) && !committedArchive)"
            @click="showXmlCode = true"
          ><span class="nav-glyph" aria-hidden="true">&lt;/&gt;</span><span class="nav-btn-label">源码</span></button>
          <button
            class="nav-btn"
            type="button"
            title="从 XML 文件导入，替换当前正文"
            :disabled="documentUnavailable || writeLocked"
            @click="triggerXmlImport"
          ><el-icon><Upload /></el-icon><span class="nav-btn-label">导入 XML</span></button>
          <button
            class="nav-btn"
            type="button"
            :class="{ 'is-active': showVersionPanel }"
            :aria-pressed="showVersionPanel"
            title="版本历史"
            @click="handleViewHistory"
          ><el-icon><Clock /></el-icon><span class="nav-btn-label">版本历史</span></button>
          <div class="nav-split" :class="{ 'is-active': showValidationPanel }">
            <button
              class="nav-btn"
              type="button"
              title="打开或关闭质量检查结果"
              :aria-label="showValidationPanel ? '关闭质量检查' : '打开质量检查'"
              :aria-expanded="showValidationPanel"
              @click="toggleValidationPanel"
            ><el-icon><CircleCheck /></el-icon><span class="nav-btn-label">质量检查</span></button>
            <button
              class="nav-btn nav-validation-run"
              data-testid="editor-validation-run"
              type="button"
              :disabled="!validationCanRun"
              :aria-label="validationRunLabel"
              @click="handleManualValidation"
            >{{ validationRunLabel }}</button>
          </div>
          <button class="nav-btn" type="button" title="快捷键与帮助" aria-label="帮助" @click="showHelp = true">
            <el-icon><QuestionFilled /></el-icon>
          </button>
        </div>

        <el-button v-if="!embedded" type="primary" aria-label="导出" :disabled="archiving" @click="handleExport">
          <el-icon><Download /></el-icon>
          <span>导出</span>
        </el-button>
      </div>
    </header>

    <section v-if="embedDrafts && (embedDrafts.notice.value || embedDrafts.recovered.value.length)" class="draft-recovery" aria-label="本地草稿">
      <p role="alert" v-if="embedDrafts.notice.value">{{ embedDrafts.notice.value }}</p>
      <div v-for="d in embedDrafts.recovered.value" :key="d.cardId + d.kind" :data-draft-kind="d.kind">
        <span>{{ draftNames[d.kind] }}草稿 · 版本 {{ d.baseRevision }} · {{ new Date(d.updatedAt).toLocaleString() }}</span>
        <span v-if="d.baseRevision !== store.currentDocument?.revision">版本不一致</span>
        <button v-else-if="!writeLocked" type="button" data-restore @click="embedDrafts.recover(d)">恢复到编辑器</button>
        <button type="button" @click="embedDrafts.download(d)">另存 JSON</button>
        <button type="button" @click="embedDrafts.discard(d)">丢弃</button>
      </div>
    </section>
    <div v-if="isArchived" class="unavailable-banner" role="status">
      <span>已归档 · 只读 <template v-if="archiveTime">（{{ new Date(archiveTime).toLocaleString('zh-CN') }}）</template></span>
      <el-button v-if="!embedded" size="small" :disabled="archiving || pendingArchiveRead" @click="handleUnarchive">取消归档并编辑</el-button>
      <el-button v-if="!embedded" size="small" @click="handleConflictSaveAsCopy">复制为新文件</el-button>
    </div>
    <div v-if="parkedArchiveDraft && !isArchived" class="unavailable-banner" role="status">草稿已保留，请处理冲突后继续编辑。<el-button v-if="!embedded" size="small" @click="handleConflictSaveAsCopy">复制为新文件</el-button></div>
    <!-- 保存冲突：关闭对话框后仍保留，避免误以为已保存 -->
    <div v-if="saveConflict" class="conflict-banner" role="alert" aria-label="保存冲突提示">
      <el-icon class="conflict-banner-icon"><WarningFilled /></el-icon>
      <span class="conflict-banner-text">{{ externalConflictBanner(saveConflict.cause) }}</span>
      <el-button size="small" type="danger" plain @click="conflictDialogVisible = true">处理冲突</el-button>
    </div>

    <div v-if="documentUnavailable" class="unavailable-banner" role="alert" aria-label="文档已不可用">
      <el-icon class="conflict-banner-icon"><WarningFilled /></el-icon>
      <span class="conflict-banner-text">{{ unavailableMessage }} 本页未保存内容仍保留{{ embedded ? '，请重新打开文档。' : '；返回标准库并重新打开后才能继续编辑。' }}</span>
      <el-button v-if="!embedded" size="small" type="danger" plain @click="goHome">返回标准库</el-button>
    </div>

    <!-- =====================  EDIT TAB  ===================== -->
    <template v-if="activeTab === 'edit'">
      <McpQuoteMenu v-if="embedded && editor && contentReady" :editor="editor" :persistence="documentPersistence"
        :landscape-dirty="() => editorCore.hasUnappliedLandscapeEdits()" />
      <StandardEditorToolbar :compact="embedded" :core="editorCore" :disabled="documentUnavailable || writeLocked" />
      <StandardEditorCanvas :core="editorCore" :disabled="documentUnavailable || writeLocked" :unavailable="documentUnavailable">
        <template #sidebar>
          <transition name="slide-right">
            <div class="version-sidebar" data-testid="version-sidebar" v-if="showVersionPanel">
              <VersionPanel
                :document-id="documentId"
                :get-content="getEditorContent"
                :get-doc="getEditorDoc"
                :set-content="setEditorContent"
                :read-only="embedded || documentUnavailable || writeLocked"
                @close="showVersionPanel = false"
                @conflict="handleVersionConflict"
              />
            </div>
          </transition>
          <transition name="slide-right">
            <div class="version-sidebar validation-sidebar" v-if="showValidationPanel">
              <ValidationPanel
                :state="validation.state.value"
                :report="validation.report.value"
                :conversion="validation.conversion.value"
                :anchors="validation.anchors.value"
                :error="validation.error.value"
                :can-run="validationCanRun"
                @run="handleManualValidation"
                @locate="validation.locate"
                @close="showValidationPanel = false"
              />
            </div>
          </transition>
        </template>
      </StandardEditorCanvas>
    </template>

    <!-- Keep the independent settings draft mounted while switching tabs. -->
    <div v-show="activeTab === 'settings'" class="settings-host" :inert="documentUnavailable || writeLocked">
      <DocumentSettingsPanel
        v-if="settingsDraft"
        :draft="settingsDraft"
        :dirty="settingsDirty"
        :saving="persistenceOperation !== null"
        :save-error="settingsSaveError"
        @save="handleSettingsSave"
        @reset="resetSettingsDraft"
      />
    </div>

    <!-- =====================  CODE VIEW DIALOG  ===================== -->
    <el-dialog v-model="showXmlCode" title="查看文档代码" width="900px" class="ses-code-dlg">
      <div class="code-dlg-head">
        <el-radio-group v-model="codeViewFormat" size="small">
          <el-radio-button value="xml">XML（GB/T 46687.2—2026）</el-radio-button>
          <el-radio-button value="json">语义 JSON</el-radio-button>
          <el-radio-button value="html">语义 HTML</el-radio-button>
          <el-radio-button value="raw">原始 JSON</el-radio-button>
        </el-radio-group>
        <div style="display: flex; gap: 8px">
          <el-button size="small" :disabled="codeViewActionDisabled" @click="copyCodeContent">复制</el-button>
          <el-button size="small" :disabled="codeViewActionDisabled" @click="downloadCodeContent">下载</el-button>
        </div>
      </div>
      <pre class="xml-code">{{ codeViewContent }}</pre>
    </el-dialog>

    <input ref="xmlFileInput" type="file" accept=".xml,.zip" style="display: none" @change="handleXmlFileImport" />

    <!-- =====================  HELP DIALOG  ===================== -->
    <el-dialog v-model="showHelp" title="键盘快捷键 / 帮助" width="520px">
      <div class="help-content">
        <h4>快捷键</h4>
        <p>在 macOS 上使用 <kbd>Cmd</kbd>（⌘）代替下列组合键中的 <kbd>Ctrl</kbd>。</p>
        <ul>
          <li><kbd>Ctrl</kbd> + <kbd>B</kbd> 加粗</li>
          <li><kbd>Ctrl</kbd> + <kbd>I</kbd> 斜体</li>
          <li><kbd>Ctrl</kbd> + <kbd>U</kbd> 下划线</li>
          <li><kbd>Ctrl</kbd> + <kbd>Z</kbd> 撤销</li>
          <li><kbd>Ctrl</kbd> + <kbd>Shift</kbd> + <kbd>Z</kbd> 重做</li>
          <li><kbd>Ctrl</kbd> + <kbd>S</kbd> 保存</li>
          <li><kbd>Ctrl</kbd> + <kbd>Shift</kbd> + <kbd>F</kbd> 插入脚注</li>
          <li><kbd>Ctrl</kbd> + <kbd>Shift</kbd> + <kbd>M</kbd> 插入符号</li>
          <li><kbd>Ctrl</kbd> + <kbd>Enter</kbd> 在表格后插入段落（光标位于表格内）</li>
          <li><kbd>Ctrl</kbd> + <kbd>Shift</kbd> + <kbd>V</kbd> 粘贴纯文本</li>
          <li><kbd>/</kbd> 智能插入菜单</li>
        </ul>
        <h4>文档结构</h4>
        <p>界面分三层：顶栏是整份文件的操作（源码、导入、版本历史、质量检查、导出）；工具栏只处理正文，「设为」改变当前段落的角色，「插入」加入新的内容要素；光标位于公式、图或表时，编辑区右上角会出现对应的上下文工具（公式、当前图/当前表方向、图片尺寸），进入表格还会在右侧出现表格工具浮窗；光标位于附录内时，可用「整篇附录」把整个附录设为横向页面（仅用于 PDF/HTML 与 DOCX，此时内部图表随附录统一横排）。</p>
        <p>使用左侧「文档结构」面板的「添加」按钮添加章节结构（前言、引言、章、附录、参考文献）；工具栏最左侧的按钮可隐藏或显示该面板。点击正文段落或选中其中的文字后，使用“条”“无题条”设置整段格式；新条之后的正文归入该条，直到下一个同级条。一级条置于章或附录内，其他级别置于上一级条内。含子条时保留原层级，可切换有题/无题；先调整子条结构再改层级或段落。需要新条时，先回车建立空段再设置格式；光标在表格内时选择“条”“无题条”，会在表格之后新建条，也可用右侧表格浮窗的「表后插段」（Ctrl/Cmd+Enter）在表格后继续书写。</p>
        <p>粘贴：在 SES 内复制的内容保留格式和结构；从 Word、网页等外部来源粘贴时自动转为纯文本，直接插入光标所在的段落并沿用该处格式，多行合并为一段，不会新建段落或条目（需要时按回车）。需要去掉格式时，用 Ctrl/Cmd+Shift+V 按纯文本粘贴。</p>
        <p>术语中英文名称同列显示：Tab 从中文名进入英文名，Enter 进入定义；在定义中 Enter 新建续段，末尾空续段再次 Enter 退出术语。使用工具栏「设为」设置列项，「插入」加入注、示例、术语、公式、表格、图片等内容要素。点击工具栏「表格」直接插入 3×3 表格，光标进入表格后可在右侧表格工具浮窗中调整列宽（均分列宽/自动列宽）、增删行列、合并拆分单元格与编辑表注/表脚注。一组列项被段落或二级列项隔开后，在「列项」菜单中选「继续前一列项编号」接着编号（如 a）、b） 后从 c） 起），选「重新编号」则从头开始。选中图或表后，可切换纵向或横向版面；宽表所在的附录可整体设为横向，附录标题、引导文字与图表同在横页，不再单独占一张竖页。</p>
        <p>符号：文字中带上下标的量或变量符号（如 q<sub>V</sub>、x<sup>2</sup>），在正文、列项、注、示例、表格单元格、术语定义中按 Ctrl/Cmd+Shift+M（或工具栏「符号」）插入；先选中这类文字再按，可把它转为符号。点击符号可重新编辑。运算式（含等号、分式、求和等）请用「公式」单独成行输入。</p>
        <p>交叉引用：工具栏「交叉引用」插入对本文件章、条、图、表、公式等的引用（如“见5.2”），编号随文档自动更新。引用其他标准、文件请直接写文件编号，或在参考文献、规范性引用文件中列出。</p>
      </div>
    </el-dialog>

    <!-- =====================  EXPORT DIALOG  ===================== -->
    <el-dialog v-model="showExport" title="导出文档" width="560px">
      <p style="margin: 0 0 16px; color: var(--ses-ink-3); font-size: 13px">选择导出格式：</p>
      <el-alert
        v-if="exportError"
        class="export-error"
        type="error"
        :closable="false"
        show-icon
      >
        <template #title>
          <span class="export-error-text">{{ exportError }}</span>
          <ol v-if="exportErrorItems.length" class="export-error-items" aria-label="阻止导出的内容明细">
            <li v-for="(item, index) in exportErrorItems" :key="index">{{ item }}</li>
          </ol>
        </template>
      </el-alert>
      <p style="margin: 0 0 12px; color: var(--ses-ink-3); font-size: 12px">
        DOCX 目次：增删章条后需重新导出以更新目次条目；页码由 Word 更新。续表与长脚注分页请用 Word 校对；横排页条文脚注分隔线的长度仍待完善。
        真实标准文稿的整体验收尚未完成；部分封面素材来源或清晰度有限，正式交付前请核对。
      </p>
      <div class="export-grid">
        <button
          class="export-card primary"
          :disabled="exportingFormat !== null"
          @click="handleExportFormat('docx')"
        >
          <span class="ec-glyph">W</span>
          <span class="ec-label">DOCX</span>
          <span class="ec-sub">{{ exportingFormat === 'docx' ? '正在生成…' : '测试版 · 真实文稿交付验收待完成' }}</span>
        </button>
        <button
          v-if="PDF_EXPORT_ENABLED && capabilities.htmlToPdf"
          class="export-card"
          :disabled="exportingFormat !== null"
          @click="handleExportFormat('pdf')"
        >
          <span class="ec-glyph">PDF</span>
          <span class="ec-label">版式预览（GB/T 1.1 排版）</span>
          <span class="ec-sub">{{ exportingFormat === 'pdf' ? '正在转换…' : '自动生成目次页码' }}</span>
        </button>
        <button class="export-card" :disabled="exportingFormat !== null" @click="handleExportFormat('xml')">
          <span class="ec-glyph">&lt;/&gt;</span>
          <span class="ec-label">XML（GB/T 46687.2—2026）</span>
          <span class="ec-sub">{{ exportingFormat === 'xml' ? '正在生成…' : '标准机器语言表达' }}</span>
        </button>
        <button class="export-card" :disabled="exportingFormat !== null" @click="handleExportFormat('html')">
          <span class="ec-glyph">&#9636;</span>
          <span class="ec-label">HTML</span>
          <span class="ec-sub">语义化标注</span>
        </button>
        <button class="export-card" :disabled="exportingFormat !== null" @click="handleExportFormat('json')">
          <span class="ec-glyph">{ }</span>
          <span class="ec-label">JSON</span>
          <span class="ec-sub">完整树形结构</span>
        </button>
        <button class="export-card" :disabled="exportingFormat !== null" @click="handleExportFormat('ses')">
          <span class="ec-glyph">SES</span>
          <span class="ec-label">SES 文档包</span>
          <span class="ec-sub">{{ exportingFormat === 'ses' ? '正在打包…' : '携带正文与文件设置，可选是否包含全部版本' }}</span>
        </button>
      </div>
    </el-dialog>

    <!-- =====================  SES VERSION SCOPE DIALOG  ===================== -->
    <el-dialog
      v-model="sesScopeDialogVisible"
      title="SES 文档包包含哪些内容"
      width="460px"
      class="ses-scope-dialog"
      :close-on-click-modal="false"
      @close="finishSesScopeChoice(null)"
    >
      <el-radio-group v-model="sesScopeDraft" class="ses-scope-options">
        <el-radio value="all" class="ses-scope-option">
          <span class="ses-scope-title">全部历史快照</span>
          <span class="ses-scope-desc">正文、文件设置与全部已保存版本</span>
        </el-radio>
        <el-radio value="latest" class="ses-scope-option">
          <span class="ses-scope-title">最新稿</span>
          <span class="ses-scope-desc">仅当前已保存的正文和文件设置，不含版本历史，文件更小</span>
        </el-radio>
      </el-radio-group>
      <template #footer>
        <el-button @click="finishSesScopeChoice(null)">取消</el-button>
        <el-button type="primary" @click="finishSesScopeChoice(sesScopeDraft)">导出</el-button>
      </template>
    </el-dialog>

    <!-- =====================  SAVE CONFLICT DIALOG  ===================== -->
    <el-dialog
      v-model="conflictDialogVisible"
      :title="externalConflictTitle(saveConflict?.cause)"
      :width="embedded ? 'min(520px, 94vw)' : '520px'"
      class="ses-conflict-dlg"
      append-to-body
      :close-on-click-modal="false"
    >
      <p class="conflict-lead">当前内容未保存。在处理之前，自动保存与手动保存都已暂停，编辑器中的内容仍然保留。</p>
      <p v-if="conflictDetail" class="conflict-detail">{{ conflictDetail }}</p>
      <ul class="conflict-options">
        <li><strong>重新加载</strong>：放弃本页尚未保存的修改，载入服务端的最新内容后继续编辑。</li>
        <li v-if="!embedded"><strong>另存为副本</strong>：把本页当前内容保存为一份新文档，原文档保持服务端现有内容不变。</li>
      </ul>
      <template #footer>
        <el-button :disabled="resolvingConflict !== null" @click="conflictDialogVisible = false">稍后处理</el-button>
        <el-button
          v-if="!embedded"
          :loading="resolvingConflict === 'copy'"
          :disabled="resolvingConflict === 'reload'"
          @click="handleConflictSaveAsCopy"
        >另存为副本</el-button>
        <el-button
          type="danger"
          :loading="resolvingConflict === 'reload'"
          :disabled="resolvingConflict === 'copy'"
          @click="handleConflictReload"
        >重新加载</el-button>
      </template>
    </el-dialog>
  </div>
</template>


<script setup lang="ts">
import { createDefaultDocumentContent } from '@/utils/newDocument'
import { externalConflictBanner, externalConflictTitle } from '@/utils/externalChange'
import { closeEmbed, getEmbedSession, isEmbedded } from '@/mcp-embed/handshake'
import { ref, computed, onBeforeUnmount, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { Clock, Download, WarningFilled, Upload, CircleCheck, QuestionFilled } from '@element-plus/icons-vue'
import { ElMessage } from 'element-plus'
import { useDocumentStore } from '@/stores/document'
import SesLogo from '@/components/SesLogo.vue'
import DocumentSettingsPanel from '@/components/editor/DocumentSettingsPanel.vue'
import StandardEditorToolbar from '@/components/editor/StandardEditorToolbar.vue'
import StandardEditorCanvas from '@/components/editor/StandardEditorCanvas.vue'
import VersionPanel from '@/components/version/VersionPanel.vue'
import ValidationPanel from '@/components/editor/ValidationPanel.vue'
import { AiChangeHighlight } from '@/mcp-embed/highlight'
import { useStandardEditorCore } from '@/composables/useStandardEditorCore'
import McpQuoteMenu from '@/components/editor/McpQuoteMenu.vue'
import { useEmbedDrafts, draftNames } from '@/composables/useEmbedDrafts'
import { useDocumentPersistence, type DocumentPersistence } from '@/composables/useDocumentPersistence'
import { useDocumentExport, type DocumentExport } from '@/composables/useDocumentExport'
import { useDocumentImport, type DocumentImport } from '@/composables/useDocumentImport'

import { replaceEditorDocument } from '@/utils/editorDocument'
import { createDocumentValidationExtension } from '@/extensions/plugins/documentValidation'
import { useDocumentValidation } from '@/composables/useDocumentValidation'
import { PDF_EXPORT_ENABLED, type PMJsonNode } from '@ses/shared'

const embedded = isEmbedded()
const route = useRoute()
const router = useRouter()
const store = useDocumentStore()

const activeTab = ref<'edit' | 'settings'>('edit')
const showHelp = ref(false)
const xmlFileInput = ref<HTMLInputElement | null>(null)
const showVersionPanel = ref(false)
const showValidationPanel = ref(false)
const documentId = computed(() => Number(route.params.id))

let persistence: DocumentPersistence | null = null
let documentExport: DocumentExport | null = null
let documentImport: DocumentImport | null = null
const editorCore = useStandardEditorCore({
  extraExtensions: [createDocumentValidationExtension(), AiChangeHighlight],
  onUpdate: () => { persistence?.scheduleAutoSave() },
  onSaveShortcut: () => { void persistence?.handleSave() },
  getForewordMeta: () => store.currentDocument?.meta,
  getUnavailable: () => Boolean(persistence && (persistence.documentUnavailable.value || persistence.writeLocked.value)),
  getResourceKey: () => documentId.value,
})
const { editor, docRevision, hasUnappliedLandscapeEdits, setSuppressUpdate } = editorCore

let embedDrafts: ReturnType<typeof useEmbedDrafts> | undefined
const documentPersistence = useDocumentPersistence({
  prepareEmbed: embedded ? () => embedDrafts!.prepare() : undefined,
  documentId,
  editor,
  setSuppressUpdate,
  hasUnappliedLandscapeEdits,
  isImportingXml: () => Boolean(documentImport?.isImportingXml()),
  isExportBusy: () => Boolean(documentExport?.isExportBusy()),
  isVersionPanelOpen: () => showVersionPanel.value,
})
persistence = documentPersistence
if (embedded) embedDrafts = useEmbedDrafts(editorCore, persistence)
const {
  loading,
  documentLoaded,
  saving,
  lastSaved,
  persistenceOperation,
  saveConflict,
  conflictDialogVisible,
  resolvingConflict,
  conflictDetail,
  settingsDraft,
  settingsSaveError,
  settingsDirty,
  archiveTime,
  parkedArchiveDraft,
  committedArchive,
  archiving,
  pendingArchiveRead,
  writeLocked,
  isArchived,
  documentUnavailable,
  unavailableMessage,
  dirty,
  contentReady,
  scheduleAutoSave,
  clearAutoSaveTimer,
  enterSaveConflict,
  hydrateSettingsDraft,
  resetSettingsDraft,
  getSynchronizedEditorDoc,
  handleSettingsSave,
  handleSave,
  handleConflictReload,
  handleConflictSaveAsCopy,
  waitForLocalWrites,
  handleVersionConflict,
  resyncArchivedConflict,
  handleUnarchive,
} = documentPersistence

if (embedded) {
  const channel = getEmbedSession()!
  function applyTheme({ data }: MessageEvent) {
    if (data?.type === 'ses:theme' && (data.theme === 'dark' || data.theme === 'light')) {
      document.documentElement.dataset.sesTheme = data.theme
    }
  }
  channel.port.addEventListener('message', applyTheme)
  onBeforeUnmount(() => channel.port.removeEventListener('message', applyTheme))
  watch(() => store.currentDocument?.revision, revision => {
    if (!loading.value && revision !== undefined && store.currentDocument?.uid === channel.ref.uid) {
      channel.port.postMessage({ type: 'ses:revision', ...channel.ref, revision })
    }
  })
  watch([documentPersistence.bodyChangeVersion, () => store.currentDocument?.revision], () => {
    if (contentReady.value && !loading.value) getEmbedSession()?.port.postMessage({ type: 'ses:quote-invalidated' })
  }, { flush: 'sync' })
  let observer: ResizeObserver | undefined
  onBeforeUnmount(() => observer?.disconnect())
  watch(loading, busy => {
    if (busy) return
    const session = getEmbedSession()
    if (!session) return
    const doc = store.currentDocument
    const ed = editor.value
    if (!contentReady.value || !ed || doc?.id !== session.ref.documentId || doc.uid !== session.ref.uid) {
      session.port.postMessage({ type: 'ses:error' })
      closeEmbed()
      return
    }
    const target = route.query.node
    if (typeof target === 'string' && target) {
      ed.state.doc.descendants((node, pos) => {
        if (node.attrs.nodeId !== target) return
        const element = ed.view.nodeDOM(pos)
        if (!(element instanceof HTMLElement)) return false
        // 外壳收到 ready 才会显示 iframe。布局可用后再定位，避免隐藏时滚动失效。
        observer = new ResizeObserver(entries => {
          if (!entries.some(entry => entry.contentRect.height > 0)) return
          observer?.disconnect()
          element.scrollIntoView({ block: 'center' })
        })
        observer.observe(ed.view.dom)
        return false
      })
    }
    session.port.postMessage({ type: 'ses:ready', ...session.ref, revision: doc.revision })
  }, { flush: 'post', once: true })
}

const validationUnavailable = computed(() => archiving.value || documentUnavailable.value || ((parkedArchiveDraft.value || pendingArchiveRead.value) && !committedArchive.value))
const validation = useDocumentValidation({
  editor,
  documentId,
  documentMeta: () => committedArchive.value?.meta ?? store.currentDocument?.meta,
  snapshot: () => parkedArchiveDraft.value && committedArchive.value ? { content: (committedArchive.value.content ?? createDefaultDocumentContent(committedArchive.value.meta)) as unknown as PMJsonNode, meta: committedArchive.value.meta } : null,
  contentReady,
  documentUnavailable: validationUnavailable,
})
const validationCanRun = computed(() => contentReady.value
  && !documentUnavailable.value
  && !archiving.value
  && (!(parkedArchiveDraft.value || pendingArchiveRead.value) || Boolean(committedArchive.value))
  && validation.state.value !== 'running')
const validationRunLabel = computed(() => validation.state.value === 'running' ? '检查中…'
  : validation.state.value === 'current' || validation.state.value === 'stale' ? '重新检查'
    : validation.state.value === 'failed' ? '重试检查'
      : '检查文档')

async function handleManualValidation() {
  activeTab.value = 'edit'
  showValidationPanel.value = true
  showVersionPanel.value = false
  const outcome = await validation.run()
  if (outcome === 'composing') ElMessage.warning('请先完成当前中文输入，再检查文档')
}

function toggleValidationPanel() {
  showValidationPanel.value = !showValidationPanel.value
  if (showValidationPanel.value) {
    activeTab.value = 'edit'
    showVersionPanel.value = false
  }
}

documentExport = useDocumentExport({
  documentId,
  editor,
  docRevision,
  archiving,
  parkedArchiveDraft,
  pendingArchiveRead,
  committedArchive,
  persistenceOperation,
  settingsDirty,
  dirty,
  saveConflict,
  documentUnavailable,
  getSynchronizedEditorDoc,
  handleSave,
  waitForLocalWrites,
  openSettingsTab: () => { activeTab.value = 'settings' },
})
const {
  showXmlCode,
  codeViewFormat,
  codeViewActionDisabled,
  codeViewContent,
  showExport,
  exportingFormat,
  exportError,
  exportErrorItems,
  capabilities,
  sesScopeDialogVisible,
  sesScopeDraft,
  handleExport,
  handleExportFormat,
  finishSesScopeChoice,
  copyCodeContent,
  downloadCodeContent,
} = documentExport

documentImport = useDocumentImport({
  editor,
  xmlFileInput,
  writeLocked,
  documentUnavailable,
  saveConflict,
  conflictDialogVisible,
  persistenceOperation,
  saving,
  settingsDirty,
  dirty,
  lastSaved,
  clearAutoSaveTimer,
  scheduleAutoSave,
  hydrateSettingsDraft,
  enterSaveConflict,
  resyncArchivedConflict,
  openSettingsTab: () => { activeTab.value = 'settings' },
})
const {
  triggerXmlImport,
  handleXmlFileImport,
} = documentImport

onBeforeUnmount(() => {
  editor.value?.destroy()
})

function goHome() {
  if (!embedded) router.push('/')
}

// === 查看历史（占位） ===
function handleViewHistory() {
  if (showValidationPanel.value) showValidationPanel.value = false
  showVersionPanel.value = !showVersionPanel.value
}

/** 获取编辑器 JSON 内容（用于版本快照） */
function getEditorContent(): Record<string, unknown> {
  return editor.value?.getJSON() || {}
}

/** 获取编辑器 ProseMirror Doc（用于 XML 序列化） */
function getEditorDoc() {
  return editor.value?.state.doc || null
}

/** 设置编辑器内容（用于版本回滚） */
function setEditorContent(content: Record<string, unknown>) {
  if (editor.value && !writeLocked.value && !documentUnavailable.value) replaceEditorDocument(editor.value, content)
}
</script>

<style scoped>
@media screen {
  .editor-view :deep(.ProseMirror .ses-ai-change) {
    background-color: rgb(58 163 128 / 14%);
    outline: 1px solid rgb(58 163 128 / 28%);
    outline-offset: 1px;
  }
}
@media screen and (prefers-reduced-motion: no-preference) {
  .editor-view :deep(.ProseMirror .ses-ai-change) {
    animation: ses-ai-fade 800ms ease-out 2200ms forwards;
  }
}
@keyframes ses-ai-fade {
  to { background-color: transparent; outline-color: transparent; }
}

/* === editor view shell === */
.editor-view {
  height: 100vh;
  display: flex;
  flex-direction: column;
  background: var(--ses-bg);
}

/* === top nav：文档级操作 === */
.ed-nav {
  display: grid;
  /* 右侧按实际宽度占位，左侧标题让位截断，避免中间的视图切换与右侧按钮重叠 */
  grid-template-columns: minmax(0, 1fr) auto minmax(max-content, 1fr);
  align-items: center;
  gap: 16px;
  padding: 0 16px;
  height: 52px;
  background: var(--ses-surface);
  border-bottom: 1px solid var(--ses-line);
  flex-shrink: 0;
}
.nav-l, .nav-r { display: flex; align-items: center; gap: 12px; min-width: 0; }
.nav-r { justify-content: flex-end; gap: 10px; }
.brand-sep { flex: 0 0 auto; width: 1px; height: 16px; background: var(--ses-line-2); }

.doc-crumb {
  display: flex; flex-direction: column; justify-content: center;
  min-width: 0; max-width: 420px;
  padding: 3px 8px; margin-left: -4px;
  border: 0; border-radius: 6px;
  background: transparent;
  font-family: inherit;
  text-align: left;
  cursor: pointer;
  line-height: 1.3;
}
.doc-crumb:hover { background: var(--ses-surface-2); }
.doc-crumb:focus-visible { outline: 2px solid var(--ses-accent-ring); outline-offset: 1px; }
.doc-crumb .std-no { color: var(--ses-ink-3); font-family: var(--ses-font-mono); font-size: 11px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.doc-crumb .crumb-title { font-size: 13px; font-weight: 600; color: var(--ses-ink); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }

.ed-tabs {
  display: flex;
  gap: 2px;
  padding: 3px;
  background: var(--ses-surface-2);
  border-radius: 8px;
}
.ed-tab {
  display: inline-flex; align-items: center; justify-content: center; gap: 6px;
  padding: 5px 16px;
  border-radius: 6px;
  font-size: 13px;
  font-weight: 500;
  color: var(--ses-ink-3);
  background: transparent;
  border: 0;
  cursor: pointer;
  font-family: inherit;
  white-space: nowrap;
}
.ed-tab:hover { color: var(--ses-ink); }
.ed-tab.is-active {
  background: var(--ses-surface);
  color: var(--ses-ink);
  font-weight: 600;
  box-shadow: var(--ses-shadow-1);
}
.tab-dirty-mark { width: 6px; height: 6px; flex: 0 0 auto; border-radius: 50%; background: var(--ses-warn); box-shadow: 0 0 0 2px var(--ses-warn-soft); }
.tab-dirty-mark.settings-mark { background: var(--ses-accent); box-shadow: 0 0 0 2px var(--ses-accent-soft); }

.ses-save-pill.is-dirty .dot { background: var(--ses-warn); }

/* 文档操作：同一种低调按钮，开启的面板用强调色标出；整页只有「导出」是主按钮 */
.nav-actions {
  display: flex; align-items: center; gap: 2px;
  padding-left: 10px;
  border-left: 1px solid var(--ses-line);
}
.nav-btn {
  display: inline-flex; align-items: center; justify-content: center; gap: 6px;
  height: 32px;
  min-width: 32px;
  padding: 0 9px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--ses-ink-2);
  font: inherit;
  font-size: 13px;
  white-space: nowrap;
  cursor: pointer;
  transition: background 0.1s ease, color 0.1s ease;
}
.nav-btn:hover { background: var(--ses-surface-2); color: var(--ses-ink); }
.nav-btn:focus-visible, .tbar-btn:focus-visible { outline: 2px solid var(--ses-accent-ring); outline-offset: 1px; }
.nav-btn.is-active { background: var(--ses-accent-soft); color: var(--ses-accent); }
.nav-btn:disabled { opacity: 0.45; cursor: not-allowed; }
.nav-btn .el-icon { font-size: 15px; }
.nav-glyph { font-family: var(--ses-font-mono); font-size: 12px; font-weight: 700; }

.nav-split {
  display: inline-flex; align-items: center;
  margin: 0 2px;
  border: 1px solid var(--ses-line-2);
  border-radius: 7px;
}
.nav-split .nav-btn { height: 30px; }
.nav-split .nav-btn:first-child { border-radius: 6px 0 0 6px; }
.nav-split.is-active { border-color: var(--ses-accent); }
.nav-split.is-active > .nav-btn:first-child { background: var(--ses-accent-soft); color: var(--ses-accent); }
.nav-validation-run {
  border-left: 1px solid var(--ses-line-2);
  border-radius: 0 6px 6px 0;
  color: var(--ses-accent);
  font-weight: 600;
}
.nav-split.is-active .nav-validation-run { border-left-color: var(--ses-accent); }
.nav-validation-run:hover { background: var(--ses-accent-soft); color: var(--ses-accent); }

/* === save conflict (409) === */
.ses-save-pill.is-conflict { background: var(--ses-err-soft); color: oklch(0.4 0.18 25); font-weight: 600; }
.ses-save-pill.is-conflict .dot { background: var(--ses-err); }
.conflict-banner,
.unavailable-banner {
  display: flex; align-items: center; gap: 10px;
  flex-shrink: 0;
  padding: 8px 16px;
  background: var(--ses-err-soft);
  border-bottom: 1px solid var(--ses-err);
  color: oklch(0.4 0.18 25);
  font-size: 13px;
}
.unavailable-banner {
  background: var(--ses-warn-soft);
  border-bottom-color: var(--ses-warn);
  color: var(--ses-ink);
}
.unavailable-banner .conflict-banner-icon { color: var(--ses-warn); }
.conflict-banner-icon { flex: 0 0 auto; font-size: 16px; color: var(--ses-err); }
.conflict-banner-text { flex: 1; min-width: 0; }
.conflict-lead { margin: 0 0 8px; line-height: 1.7; }
.conflict-detail { margin: 0 0 8px; color: var(--ses-ink-2); line-height: 1.7; }
.conflict-options { margin: 8px 0 0; padding-left: 18px; color: var(--ses-ink-2); font-size: 13px; line-height: 1.8; }

/* === version sidebar slide === */
.version-sidebar {
  width: 380px;
  min-width: 380px;
  border-left: 1px solid var(--ses-line);
  background: var(--ses-surface);
  display: flex;
  flex-direction: column;
  overflow: hidden;
}
.validation-sidebar { min-width: 0; padding: 0; }
:deep(.ProseMirror .ses-validation-mark) {
  position: relative;
  box-shadow: inset 3px 0 currentColor;
  outline: 2px solid currentColor;
  outline-offset: 1px;
}
:deep(.ProseMirror .ses-validation-mark::after) {
  position: absolute;
  z-index: 4;
  top: 2px;
  right: 3px;
  min-width: 16px;
  height: 16px;
  padding: 0 3px;
  border-radius: 8px;
  background: var(--ses-validation-badge);
  color: white;
  content: attr(data-validation-count);
  font: 700 10px/16px sans-serif;
  text-align: center;
}
:deep(.ProseMirror .ses-validation-error) { color: #bc3030; --ses-validation-badge: #bc3030; }
:deep(.ProseMirror .ses-validation-warning) { color: #a96500; --ses-validation-badge: #a96500; }
:deep(.ProseMirror .ses-validation-suggestion) { color: #2865a5; --ses-validation-badge: #2865a5; }
.slide-right-enter-active, .slide-right-leave-active { transition: all 0.3s ease; }
.slide-right-enter-from,  .slide-right-leave-to     { transform: translateX(100%); opacity: 0; }

.draft-recovery { flex: none; max-height: 25%; overflow: auto; padding: 6px 12px; background: var(--ses-accent-soft); font-size: 13px; }
.draft-recovery div { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.draft-recovery button { color: var(--ses-accent); cursor: pointer; padding: 5px; }
/* === settings tab === */
.settings-host { flex: 1; min-height: 0; display: flex; overflow: hidden; }

/* === code dialog === */
.code-dlg-head {
  display: flex; align-items: center; justify-content: space-between;
  margin-bottom: 12px;
}
.xml-code {
  background: oklch(0.18 0.014 270);
  color: oklch(0.92 0.005 270);
  padding: 16px;
  border-radius: var(--ses-r-md);
  max-height: 500px;
  overflow: auto;
  font-size: 12px;
  font-family: var(--ses-font-mono);
  white-space: pre-wrap;
  word-break: break-all;
  line-height: 1.6;
}

/* === help dialog === */
.help-content h4 { margin: 12px 0 8px; font-size: 13px; font-weight: 600; color: var(--ses-ink); }
.help-content ul { padding-left: 20px; }
.help-content li { margin: 6px 0; font-size: 13px; color: var(--ses-ink-2); }
.help-content p { margin: 6px 0; font-size: 13px; color: var(--ses-ink-2); line-height: 1.6; }

/* === export dialog === */
/* 导出被阻止的提示：概述一行，明细逐条一行；明细区限高并在内部滚动，使下方的格式卡片不必滚动对话框即可看到。 */
.export-error { align-items: flex-start; margin-bottom: 14px; }
/* el-alert 的内容列是 flex 项，缺省 min-width:auto 会被不可折行的长路径撑开并被 overflow:hidden 裁掉 */
.export-error :deep(.el-alert__content) { flex: 1; min-width: 0; }
.export-error :deep(.el-alert__icon) { margin-top: 4px; }
.export-error :deep(.el-alert__title) { font-size: 13px; line-height: 1.6; }
.export-error-text { display: block; font-weight: 600; overflow-wrap: anywhere; word-break: break-all; }
.export-error-items {
  max-height: clamp(96px, 24vh, 220px);
  margin: 6px 0 0;
  padding: 0 8px 0 20px;
  overflow-y: auto;
  font-size: 12px;
  font-weight: normal;
  line-height: 1.55;
}
.export-error-items li { padding: 2px 0; overflow-wrap: anywhere; word-break: break-all; }
.dlg-field-label {
  font-size: 11.5px;
  font-weight: 600;
  letter-spacing: 0.04em;
  color: var(--ses-ink-2);
  margin-bottom: 10px;
}
.export-grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 10px;
}
.export-card {
  display: flex; flex-direction: column; align-items: center; gap: 4px;
  padding: 16px 12px;
  background: var(--ses-surface);
  border: 1.5px solid var(--ses-line);
  border-radius: var(--ses-r-md);
  cursor: pointer;
  transition: all 0.12s ease;
  font-family: inherit;
}
.export-card:hover {
  border-color: var(--ses-accent);
  background: var(--ses-accent-soft);
  transform: translateY(-2px);
}
.export-card.primary {
  background: var(--ses-accent);
  border-color: var(--ses-accent);
  color: white;
}
.export-card.primary:hover { background: var(--ses-accent-2); }
.export-card[disabled] { opacity: 0.5; cursor: wait; }
.ec-glyph {
  font-family: var(--ses-font-mono);
  font-size: 18px;
  font-weight: 700;
  margin-bottom: 4px;
}
.ec-label {
  min-width: 0;
  max-width: 100%;
  font-size: 13px;
  font-weight: 600;
  line-height: 1.35;
  overflow-wrap: anywhere;
}
.ses-scope-options { display: flex; flex-direction: column; align-items: stretch; gap: 10px; width: 100%; }
.ses-scope-option {
  display: flex; align-items: flex-start;
  height: auto; margin-right: 0;
  padding: 10px 12px;
  border: 1.5px solid var(--ses-line);
  border-radius: var(--ses-r-md);
  white-space: normal;
}
.ses-scope-option.is-checked { border-color: var(--ses-accent); background: var(--ses-accent-soft); }
.ses-scope-option :deep(.el-radio__label) { display: flex; flex-direction: column; gap: 2px; white-space: normal; line-height: 1.45; }
.ses-scope-title { font-size: 13px; font-weight: 600; color: var(--ses-ink); }
.ses-scope-desc { font-size: 12px; color: var(--ses-ink-3); }
.ec-sub {
  font-size: 10.5px;
  color: var(--ses-ink-3);
  text-align: center;
}
.export-card.primary .ec-sub { color: oklch(0.95 0.005 270 / 0.85); }

/* 中等宽度：文档操作只留图标（悬停有提示），检查按钮保留文字 */
@media (max-width: 1366px) {
  .nav-actions .nav-btn-label { display: none; }
  .nav-actions .nav-btn { padding: 0 7px; }
  .nav-actions .nav-validation-run { padding: 0 9px; }
}
@media (max-width: 1180px) {
  .tbar-label { display: none; }
  .tbar-search { width: 160px; }
}
@media (max-width: 1000px) {
  .ed-nav {
    grid-template-columns: minmax(0, 1fr) auto;
    grid-template-areas: 'nav-left nav-right' 'nav-tabs nav-tabs';
    gap: 6px 10px;
    height: auto;
    min-height: 52px;
    padding: 7px 10px;
  }
  .nav-l { grid-area: nav-left; }
  .ed-tabs { grid-area: nav-tabs; justify-self: center; }
  .nav-r { grid-area: nav-right; gap: 6px; }
  .doc-crumb { max-width: min(300px, 34vw); }
  .tbar-search { width: 100%; margin-left: 0; order: 10; }
}
@media (max-width: 620px) {
  .ed-nav { padding: 6px 8px; }
  .nav-l { gap: 7px; }
  .brand-sep, .doc-crumb .std-no { display: none; }
  .doc-crumb { max-width: 34vw; padding: 4px 5px; }
  .doc-crumb .crumb-title { font-size: 11px; }
  .nav-r { gap: 4px; }
  .nav-actions { padding-left: 4px; }
  .nav-r > .el-button span { display: none; }
  .nav-r > .el-button { padding: 7px 9px; }
  .ses-save-pill { padding: 4px 7px; font-size: 9px; }
  .ed-tab { padding: 5px 10px; font-size: 11px; }
}

.is-embedded .ed-nav {
  display: flex; flex-wrap: wrap; justify-content: space-between;
  padding: 6px 10px; height: auto; min-height: 44px; gap: 6px;
}
.is-embedded .ed-tab { padding: 4px 10px; font-size: 12px; }
.is-embedded .nav-r { gap: 6px; flex-wrap: wrap; }
.is-embedded .nav-actions { padding-left: 6px; }
.is-embedded .nav-actions .nav-btn { min-width: 28px; padding: 0 5px; height: 28px; }
.is-embedded .ses-save-pill { font-size: 11px; padding: 4px 6px; color: var(--ses-ink-2); }
.is-embedded .embed-save { background: var(--ses-accent-soft); color: var(--ses-accent); font-weight: 600; height: 28px; }
.is-embedded .embed-save:disabled { background: transparent; color: var(--ses-ink-3); }
.is-embedded :deep(.ed-toolbar) { padding: 4px 8px; min-height: 36px; gap: 2px; }
.is-embedded :deep(.tbar-group) { height: 28px; }
.is-embedded :deep(.ed-toolbar .tbar-btn) { padding: 0 5px; min-width: 24px; height: 26px; font-size: 12px; }
.is-embedded :deep(.tbar-sep) { margin: 0 3px; }
.is-embedded :deep(.tbar-search) { width: clamp(100px, calc(100vw - 480px), 145px); }
.is-embedded :deep(.tbar-group[aria-label="插入内容要素"]) { order: 1; }
.is-embedded :deep(.ed-toolbar > .tbar-sep:last-of-type) { display: none; }
.is-embedded :deep(.editor-content::before) { display: none; }
.is-embedded :deep(.editor-content) { border-radius: 8px; }
.is-embedded .nav-validation-run { color: var(--ses-ink-2); font-size: 12px; font-weight: 500; }
.is-embedded .embed-save:not(:disabled) { color: var(--ses-ink); }
.is-embedded :deep(.ed-toolbar .tbar-label) { color: var(--ses-ink-3); }
.is-embedded .conflict-banner { color: var(--ses-ink); }
@media (max-width: 800px) {
  .is-embedded :deep(.editor-content-wrapper) { padding: 10px 6px 40px; min-width: 0; }
  .is-embedded :deep(.editor-content) { padding: 28px clamp(12px, 4vw, 32px); overflow-x: auto; }
  .is-embedded :deep(.outline-host), .is-embedded .version-sidebar {
    position: absolute; inset-block: 0; z-index: 10; max-width: 100%;
    background: var(--ses-surface); box-shadow: var(--ses-shadow-paper);
  }
  .is-embedded .version-sidebar { right: 0; width: min(380px, 100%); min-width: 0; }
  .is-embedded .conflict-banner, .is-embedded .unavailable-banner { padding: 6px 8px; gap: 5px; }
}
@media (max-width: 580px) {
  .is-embedded .ed-nav { padding: 5px 6px; gap: 4px; }
  .is-embedded .nav-r { display: contents; }
  .is-embedded .embed-save { margin-left: auto; }
  .is-embedded .ses-save-pill { min-width: 90px; justify-content: center; }
  .is-embedded .nav-actions {
    order: 2; width: 100%; border-left: 0; padding-left: 0; gap: 6px;
    justify-content: start;
  }
  .is-embedded .nav-split { margin-left: auto; }
  .is-embedded .nav-actions .nav-btn { min-width: 26px; padding: 0 4px; }
  .is-embedded .nav-validation-run { white-space: nowrap; }
  .is-embedded :deep(.ed-toolbar .tbar-label), .is-embedded :deep(.tbar-sep) { display: none; }
  .is-embedded :deep(.ed-toolbar .tbar-btn) { padding: 0 4px; }
  .is-embedded :deep(.ed-toolbar .tbar-group) { max-width: 100%; overflow-x: auto; scrollbar-width: thin; }
  .is-embedded :deep(.ed-toolbar .tbar-group > *) { flex-shrink: 0; }
  .is-embedded :deep(.tbar-search) { flex: 1 0 108px; order: 2; }
}
</style>
