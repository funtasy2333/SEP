<template>
  <div class="editor-view" v-loading="loading">
    <!-- =====================  TOP NAV：文档级操作  ===================== -->
    <header class="ed-nav">
      <div class="nav-l">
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

        <el-button v-if="!isArchived" :disabled="documentUnavailable || writeLocked" @click="handleArchive">归档</el-button>
        <el-button type="primary" aria-label="导出" :disabled="archiving" @click="handleExport">
          <el-icon><Download /></el-icon>
          <span>导出</span>
        </el-button>
      </div>
    </header>

    <div v-if="isArchived" class="unavailable-banner" role="status">
      <span>已归档 · 只读 <template v-if="archiveTime">（{{ new Date(archiveTime).toLocaleString('zh-CN') }}）</template></span>
      <el-button size="small" :disabled="archiving || pendingArchiveRead" @click="handleUnarchive">取消归档并编辑</el-button>
      <el-button size="small" @click="handleConflictSaveAsCopy">复制为新文件</el-button>
    </div>
    <div v-if="parkedArchiveDraft && !isArchived" class="unavailable-banner" role="status">草稿已保留，请处理冲突后继续编辑。<el-button size="small" @click="handleConflictSaveAsCopy">复制为新文件</el-button></div>
    <!-- 保存冲突：关闭对话框后仍保留，避免误以为已保存 -->
    <div v-if="saveConflict" class="conflict-banner" role="alert" aria-label="保存冲突提示">
      <el-icon class="conflict-banner-icon"><WarningFilled /></el-icon>
      <span class="conflict-banner-text">{{ externalConflictBanner(saveConflict.cause) }}</span>
      <el-button size="small" type="danger" plain @click="conflictDialogVisible = true">处理冲突</el-button>
    </div>

    <div v-if="documentUnavailable" class="unavailable-banner" role="alert" aria-label="文档已不可用">
      <el-icon class="conflict-banner-icon"><WarningFilled /></el-icon>
      <span class="conflict-banner-text">{{ unavailableMessage }} 本页未保存内容仍保留；返回标准库并重新打开后才能继续编辑。</span>
      <el-button size="small" type="danger" plain @click="goHome">返回标准库</el-button>
    </div>

    <!-- =====================  EDIT TAB  ===================== -->
    <template v-if="activeTab === 'edit'">
      <StandardEditorToolbar :core="editorCore" :disabled="documentUnavailable || writeLocked" />
      <StandardEditorCanvas :core="editorCore" :disabled="documentUnavailable || writeLocked" :unavailable="documentUnavailable">
        <template #sidebar>
          <transition name="slide-right">
            <div class="version-sidebar" data-testid="version-sidebar" v-if="showVersionPanel">
              <VersionPanel
                :document-id="documentId"
                :get-content="getEditorContent"
                :get-doc="getEditorDoc"
                :set-content="setEditorContent"
                :read-only="documentUnavailable || writeLocked"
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
      width="520px"
      class="ses-conflict-dlg"
      append-to-body
      :close-on-click-modal="false"
    >
      <p class="conflict-lead">当前内容未保存。在处理之前，自动保存与手动保存都已暂停，编辑器中的内容仍然保留。</p>
      <p v-if="conflictDetail" class="conflict-detail">{{ conflictDetail }}</p>
      <ul class="conflict-options">
        <li><strong>重新加载</strong>：放弃本页尚未保存的修改，载入服务端的最新内容后继续编辑。</li>
        <li><strong>另存为副本</strong>：把本页当前内容保存为一份新文档，原文档保持服务端现有内容不变。</li>
      </ul>
      <template #footer>
        <el-button :disabled="resolvingConflict !== null" @click="conflictDialogVisible = false">稍后处理</el-button>
        <el-button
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
import { getDocxExportFeedback } from '@/utils/docxExportFeedback'
import { exportErrorViewOf, exportErrorViewOfText, type ExportErrorView } from '@/utils/exportErrorView'
import { formatXmlProblems } from '@/utils/xmlProblems'
import { createDefaultDocumentContent } from '@/utils/newDocument'
import {
  COVER_SETTINGS_KEYS,
  cloneDocumentSettingsDraft,
  documentMetaFromSettingsDraft,
  documentSettingsDraftFromDocument,
  sameDocumentSettingsDraft,
  synchronizeCoverMetadata,
  type DocumentSettingsDraft,
} from '@/utils/documentSettings'
import { countLegacyUntitledClauses } from '@/utils/untitledClause'
import { createDocumentDuplicate } from '@/utils/duplicateDocument'
import { isRevisionConflict } from '@/utils/documentConflict'
import { startDocumentChangeSync, type DocumentChangeSync, type ExternalChange } from '@/utils/documentChangeSync'
import {
  externalCauseOf,
  externalConflictBanner,
  externalConflictCauseSentence,
  externalConflictTitle,
  externalUpdateNotice,
  type ExternalCause,
} from '@/utils/externalChange'
import { ref, computed, onMounted, onBeforeUnmount, watch } from 'vue'
import { onBeforeRouteLeave, useRoute, useRouter } from 'vue-router'
import { Clock, Download, WarningFilled, Upload, CircleCheck, QuestionFilled } from '@element-plus/icons-vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { documentApi, type DocumentData, type SesVersionScope } from '@/api/document'
import { templateApi } from '@/api/template'
import { useDocumentStore } from '@/stores/document'
import { useVersionStore } from '@/stores/version'
import SesLogo from '@/components/SesLogo.vue'
import DocumentSettingsPanel from '@/components/editor/DocumentSettingsPanel.vue'
import StandardEditorToolbar from '@/components/editor/StandardEditorToolbar.vue'
import StandardEditorCanvas from '@/components/editor/StandardEditorCanvas.vue'
import VersionPanel from '@/components/version/VersionPanel.vue'
import ValidationPanel from '@/components/editor/ValidationPanel.vue'
import { useStandardEditorCore } from '@/composables/useStandardEditorCore'

import { installRemoteDocument, replaceEditorDocument } from '@/utils/editorDocument'
import { createDocumentValidationExtension } from '@/extensions/plugins/documentValidation'
import { useDocumentValidation } from '@/composables/useDocumentValidation'
import { hasNodeIdIssues, normalizeNodeIds } from '@/extensions/plugins/ensureNodeId'
import {
  prepareXmlImportDocumentUpdate,
  exportSemanticJson, exportSemanticHtml,
  buildDocxBlob,
} from '@/serializer'
import { PDF_EXPORT_ENABLED, downgradeCoverLayoutForStandardType, getBuiltinTemplate, irMetaFromDocumentMeta, metadataLines, type DocumentMeta, type IRDocMeta, type PMJsonNode } from '@ses/shared'
import {
  buildXml46687Package,
  checkExportGuard,
  getFootnoteExportError,
  importXml46687,
  importXml46687Package,
  type ContentValidator,
} from '@ses/io'

const route = useRoute()
const router = useRouter()
const store = useDocumentStore()

const loading = ref(true)
const documentLoaded = ref(false)
const saving = ref(false)
const lastSaved = ref('')
const activeTab = ref<'edit' | 'settings'>('edit')
const persistenceOperation = ref<'body-save' | 'settings-save' | 'xml-import' | null>(null)
/**
 * 保存冲突：任一保存路径收到 409（文档在别处被修改）后非空。
 * 与 persistenceOperation 相互独立——后者只描述正在进行的请求，冲突在请求失败后仍然存在，
 * 直到用户选择「重新加载」或「另存为副本」。冲突期间不再安排自动保存，手动保存也不会发出请求。
 */
type SaveConflictSource = 'body-save' | 'settings-save' | 'xml-import' | 'version-save' | 'external'
const saveConflict = ref<{ source: SaveConflictSource; cause?: ExternalCause } | null>(null)
const conflictDialogVisible = ref(false)
const resolvingConflict = ref<'reload' | 'copy' | null>(null)
const conflictDetail = computed(() => {
  const conflict = saveConflict.value
  const bySource = {
    'body-save': '',
    'settings-save': '文件设置的修改也尚未保存，草稿仍保留在「文件设置」中。',
    'xml-import': '本次 XML 导入未生效，编辑器内容保持不变。',
    'version-save': '版本快照已保存，但当前编辑内容没有写入文档。',
    // 变更推送先于任何保存发现外部修改：此时是否有设置草稿取决于当下状态。
    external: settingsDirty.value ? '文件设置的修改也尚未保存，草稿仍保留在「文件设置」中。' : '',
  }[conflict?.source ?? 'body-save']
  return [externalConflictCauseSentence(conflict?.cause), bySource].filter(Boolean).join('')
})
const settingsDraft = ref<DocumentSettingsDraft | null>(null)
const settingsBaseline = ref<DocumentSettingsDraft | null>(null)
const settingsSaveError = ref(false)
const settingsDirty = computed(() => Boolean(settingsDraft.value && settingsBaseline.value)
  && !sameDocumentSettingsDraft(settingsDraft.value!, settingsBaseline.value!))
const showXmlCode = ref(false)
const showHelp = ref(false)
const showExport = ref(false)
const SES_SCOPE_STORAGE_KEY = 'ses.export.sesVersionScope'
const sesScopeDialogVisible = ref(false)
const sesScopeDraft = ref<SesVersionScope>('all')
let sesScopeResolver: ((scope: SesVersionScope | null) => void) | null = null
const codeViewFormat = ref<'xml' | 'json' | 'html' | 'raw'>('xml')
const xmlFileInput = ref<HTMLInputElement | null>(null)
const showVersionPanel = ref(false)
const showValidationPanel = ref(false)
const documentId = computed(() => Number(route.params.id))
const archiveTime = ref<string | null>(null)
const parkedArchiveDraft = ref(false)
const committedArchive = ref<DocumentData | null>(null)
const archiving = ref(false)
const pendingArchiveRead = ref(false)
const writeLocked = computed(() => Boolean(archiveTime.value) || parkedArchiveDraft.value || archiving.value || pendingArchiveRead.value)
const isArchived = computed(() => Boolean(archiveTime.value))
const documentUnavailable = computed(() => store.isDocumentUnavailable(documentId.value))
const unavailableMessage = ref('文档已移入回收站或当前页面已失效。')
const exportingFormat = ref<'docx' | 'pdf' | 'xml' | 'ses' | null>(null)
/** 导出对话框中的错误提示：概述一行；导出被阻止时另有逐条明细（每条一行），其他导出错误没有明细。 */
const exportError = ref('')
const exportErrorItems = ref<string[]>([])
/** 出件能力（服务端探测）：htmlToPdf=Vivliostyle 管线 */
const capabilities = ref<{ htmlToPdf: boolean }>({
  htmlToPdf: false,
})

let autoSaveTimer: ReturnType<typeof setTimeout> | null = null
const dirty = ref(false)
const contentReady = ref(false)
let importingXml = false
let bodyChangeVersion = 0
let bodySavePromise: Promise<boolean> | null = null

watch(settingsDraft, () => {
  if (settingsDirty.value) settingsSaveError.value = false
}, { deep: true })

function scheduleAutoSave() {
  if (!contentReady.value || writeLocked.value) return
  bodyChangeVersion += 1
  dirty.value = true
  queueAutoSave()
}

function queueAutoSave(delay = 3000) {
  // 冲突未解决前不安排自动保存：再保存只会得到同样的 409。
  if (saveConflict.value || documentUnavailable.value || writeLocked.value) return
  if (autoSaveTimer) clearTimeout(autoSaveTimer)
  autoSaveTimer = setTimeout(() => { void handleSave() }, delay)
}

/**
 * 进入冲突状态并弹出处理提示；已在冲突中时只重新弹出提示。
 * cause 为已知的外部修改原因（变更推送先于保存发现了修改），用于让提示说明是 AI 还是别处修改的。
 */
function enterSaveConflict(source: SaveConflictSource, cause?: ExternalCause) {
  clearAutoSaveTimer()
  if (!saveConflict.value) saveConflict.value = { source, ...(cause ? { cause } : {}) }
  conflictDialogVisible.value = true
}

const editorCore = useStandardEditorCore({
  extraExtensions: [createDocumentValidationExtension()],
  onUpdate: scheduleAutoSave,
  onSaveShortcut: () => { void handleSave() },
  getForewordMeta: () => store.currentDocument?.meta,
  getUnavailable: () => documentUnavailable.value || writeLocked.value,
  getResourceKey: () => documentId.value,
})
const { editor, docRevision, hasUnappliedLandscapeEdits, setSuppressUpdate } = editorCore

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

function hydrateSettingsDraft(document = store.currentDocument) {
  if (!document) {
    settingsDraft.value = null
    settingsBaseline.value = null
    return
  }
  const draft = documentSettingsDraftFromDocument(document as {
    title: string
    meta: DocumentMeta
    stage: string
    content: Record<string, unknown>
  })
  settingsDraft.value = draft
  settingsBaseline.value = cloneDocumentSettingsDraft(draft)
  settingsSaveError.value = false
}

function resetSettingsDraft() {
  if (persistenceOperation.value !== null) return
  hydrateSettingsDraft()
  ElMessage.success('已恢复为最近一次保存的设置')
}

/** Update the cover and edited metadata while retaining the body, selection and undo history. */
function synchronizeEditorCover(meta: DocumentMeta, edited: { standardNo?: boolean; issuer?: boolean } = {}): Record<string, unknown> {
  const currentEditor = editor.value
  if (!currentEditor) return {}
  const synchronizedJson = synchronizeCoverMetadata(currentEditor.getJSON(), meta, edited)
  const synchronizedDoc = currentEditor.schema.nodeFromJSON(synchronizedJson)
  const state = currentEditor.state
  const transaction = state.tr
  let coverPosition = -1
  let metadataPosition = -1
  state.doc.forEach((node, position) => {
    if (coverPosition < 0 && node.type.name === 'coverPage') {
      coverPosition = position
    }
    if (metadataPosition < 0 && node.type.name === 'metadataBlock') metadataPosition = position
  })

  const nextCoverIndex = synchronizedDoc.content.content.findIndex((node) => node.type.name === 'coverPage')
  if (nextCoverIndex < 0) throw new Error('无法建立封面元数据节点')
  const nextCover = synchronizedDoc.child(nextCoverIndex)
  if (coverPosition >= 0) {
    transaction.setNodeMarkup(coverPosition, nextCover.type, nextCover.attrs, nextCover.marks)
  } else {
    transaction.insert(0, nextCover)
  }

  if ((edited.standardNo || edited.issuer) && metadataPosition >= 0) {
    const nextMetadata = synchronizedDoc.content.content.find((node) => node.type.name === 'metadataBlock')
    const currentMetadata = state.doc.nodeAt(metadataPosition)
    if (nextMetadata && currentMetadata && !nextMetadata.eq(currentMetadata)) {
      const from = transaction.mapping.map(metadataPosition)
      transaction.replaceWith(from, from + currentMetadata.nodeSize, nextMetadata)
    }
  }

  const rootKeys: readonly string[] = [
    ...COVER_SETTINGS_KEYS,
    ...(edited.standardNo ? ['identifiers'] : []),
    ...(edited.issuer ? ['publishers'] : []),
  ]
  for (const key of rootKeys) {
    if (Object.prototype.hasOwnProperty.call(state.doc.attrs, key)
      && JSON.stringify(state.doc.attrs[key]) !== JSON.stringify(synchronizedDoc.attrs[key])) {
      transaction.setDocAttribute(key, synchronizedDoc.attrs[key])
    }
  }

  if (transaction.docChanged) {
    transaction.setMeta('addToHistory', false)
    setSuppressUpdate(true)
    try {
      currentEditor.view.dispatch(transaction)
    } finally {
      setSuppressUpdate(false)
    }
  }
  return synchronizeCoverMetadata(currentEditor.getJSON(), meta)
}

function getSynchronizedEditorDoc() {
  const currentEditor = editor.value
  const currentDocument = parkedArchiveDraft.value ? committedArchive.value : store.currentDocument
  if (!currentEditor || !currentDocument) return currentEditor?.state.doc ?? null
  const sourceContent = parkedArchiveDraft.value ? (currentDocument.content ?? createDefaultDocumentContent(currentDocument.meta)) : currentEditor.getJSON()
  const synchronizedJson = synchronizeCoverMetadata(sourceContent, currentDocument.meta)
  return currentEditor.schema.nodeFromJSON(synchronizedJson)
}

function clearAutoSaveTimer() {
  if (autoSaveTimer) {
    clearTimeout(autoSaveTimer)
    autoSaveTimer = null
  }
}

async function handleSettingsSave() {
  if (documentUnavailable.value || writeLocked.value) return
  const currentDocument = store.currentDocument
  const draft = settingsDraft.value
  const currentEditor = editor.value
  if (!currentDocument?.id || !draft || !currentEditor) return
  if (saveConflict.value) {
    conflictDialogVisible.value = true
    return
  }
  if (persistenceOperation.value !== null) {
    if (dirty.value && persistenceOperation.value !== 'body-save') queueAutoSave()
    return
  }

  const title = draft.titleCn.trim()
  if (!title) {
    ElMessage.warning('标准中文名称不能为空')
    return
  }

  const draftSnapshot = { ...draft, titleCn: title }
  const meta = documentMetaFromSettingsDraft(currentDocument.meta, draftSnapshot)
  const baseline = settingsBaseline.value
  const edited = {
    standardNo: baseline !== null && meta.standardNo !== metadataLines(baseline.standardNo).join('\n'),
    issuer: baseline !== null && meta.issuer !== metadataLines(baseline.issuer).join('\n'),
  }
  clearAutoSaveTimer()
  persistenceOperation.value = 'settings-save'
  saving.value = true
  settingsSaveError.value = false
  const bodyVersionAtSave = bodyChangeVersion
  try {
    const content = synchronizeCoverMetadata(currentEditor.getJSON(), meta, edited)
    // Validate the candidate against the live production schema without changing editor state.
    const validatedContent = currentEditor.schema.nodeFromJSON(content)
    validatedContent.check()
    const updated = await store.updateDocument(currentDocument.id, {
      title,
      meta,
      stage: draftSnapshot.stage,
      content,
    })
    // An archive event can lock the editor while this request is in flight.
    if (writeLocked.value || documentUnavailable.value) return
    // Apply metadata after persistence succeeds because the request may have overlapped body edits.
    synchronizeEditorCover(meta, edited)
    hydrateSettingsDraft(updated)
    if (bodyChangeVersion === bodyVersionAtSave) dirty.value = false
    else dirty.value = true
    lastSaved.value = new Date().toLocaleTimeString('zh-CN')
    ElMessage.success('文件设置已保存')
  } catch (error) {
    settingsSaveError.value = true
    // 409：设置草稿与正文都保留，由冲突提示接管，不再弹出泛化的失败消息。
    if (isRevisionConflict(error)) { enterSaveConflict('settings-save'); void resyncArchivedConflict(error) }
    else ElMessage.error(`设置保存失败，草稿已保留${error instanceof Error ? `：${error.message}` : ''}`)
  } finally {
    persistenceOperation.value = null
    saving.value = false
    if (dirty.value) queueAutoSave()
  }
}

const xmlCodeView = ref<{
  content: string
  error: string
  loading: boolean
  bytes?: Uint8Array
  hasResources?: boolean
}>({
  content: '',
  error: '',
  loading: false,
})
let xmlCodeViewRequestId = 0

async function refreshXmlCodeView() {
  const requestId = ++xmlCodeViewRequestId
  if (archiving.value || ((parkedArchiveDraft.value || pendingArchiveRead.value) && !committedArchive.value)) {
    xmlCodeView.value = { content: '', error: '', loading: true }
    return
  }
  if (!showXmlCode.value || codeViewFormat.value !== 'xml' || !editor.value) {
    if (!showXmlCode.value || codeViewFormat.value !== 'xml') {
      xmlCodeView.value = { content: '', error: '', loading: false }
    }
    return
  }
  const doc = getSynchronizedEditorDoc() || editor.value.state.doc
  const guardFailure = checkExportGuard(doc, 'xml')
  if (guardFailure) {
    if (requestId === xmlCodeViewRequestId) {
      xmlCodeView.value = { content: '', error: `XML 导出错误：${guardFailure.detail}`, loading: false }
    }
    return
  }
  xmlCodeView.value = { content: '', error: '', loading: true }
  try {
    const result = await buildXml46687Package({
      pmDoc: doc,
      documentMeta: committedArchive.value?.meta ?? store.currentDocument?.meta,
    })
    if (requestId !== xmlCodeViewRequestId) return
    const errorProblems = result.problems.filter((problem) => problem.severity === 'error')
    if (!result.xml || errorProblems.length > 0) {
      const detail = errorProblems.length ? formatXmlProblems(errorProblems) : '生成 GB/T 46687.2 XML 失败'
      xmlCodeView.value = { content: '', error: `XML 导出错误：${detail}`, loading: false }
      return
    }
    xmlCodeView.value = {
      content: result.xml,
      error: '',
      loading: false,
      bytes: result.bytes,
      hasResources: result.manifest.entries.length > 0,
    }
  } catch (error) {
    if (requestId !== xmlCodeViewRequestId) return
    const detail = error instanceof Error ? error.message : String(error)
    xmlCodeView.value = { content: '', error: `XML 导出错误：${detail}`, loading: false }
  }
}

watch(
  [showXmlCode, codeViewFormat, docRevision, () => store.currentDocument?.meta, committedArchive, pendingArchiveRead, parkedArchiveDraft, archiving],
  () => { void refreshXmlCodeView() },
  { immediate: true },
)

const syncCodeViewResult = computed(() => {
  void docRevision.value
  if (!editor.value || archiving.value || ((parkedArchiveDraft.value || pendingArchiveRead.value) && !committedArchive.value)) return { content: '', error: '' }
  const format = codeViewFormat.value
  if (format === 'xml') return { content: '', error: '' }
  const doc = getSynchronizedEditorDoc() || editor.value.state.doc
  try {
    const content = format === 'json' ? JSON.stringify(exportSemanticJson(doc), null, 2)
      : format === 'html' ? exportSemanticHtml(doc)
      : JSON.stringify(doc.toJSON(), null, 2)
    return { content, error: '' }
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    return { content: '', error: `${format.toUpperCase()} 导出错误：${detail}` }
  }
})
const codeViewError = computed(() => (
  codeViewFormat.value === 'xml' ? xmlCodeView.value.error : syncCodeViewResult.value.error
))
const codeViewActionDisabled = computed(() => (
  archiving.value || ((parkedArchiveDraft.value || pendingArchiveRead.value) && !committedArchive.value)
  || Boolean(codeViewError.value) || (codeViewFormat.value === 'xml' && xmlCodeView.value.loading)
))
const codeViewContent = computed(() => {
  if (codeViewFormat.value === 'xml') {
    if (xmlCodeView.value.loading) return '正在生成 GB/T 46687.2 XML…'
    return xmlCodeView.value.error || xmlCodeView.value.content
  }
  return syncCodeViewResult.value.error || syncCodeViewResult.value.content
})

onMounted(async () => {
  window.addEventListener('beforeunload', guardUnsavedSettings)
  const id = Number(route.params.id)
  try {
    await store.fetchDocument(id)
    archiveTime.value = store.currentDocument?.archivedAt ?? null
    editor.value?.setEditable(!writeLocked.value, false)
    documentLoaded.value = true
    const updatedAt = store.currentDocument?.updatedAt
    lastSaved.value = updatedAt ? new Date(updatedAt).toLocaleTimeString('zh-CN') : ''
    hydrateSettingsDraft()
    let needsNodeIdPersistence = false
    // 旧稿的无题条（条文在 clauseTitle）：载入事务里由编辑器规范化，数量在载入前统计，用于提示与保存。
    let legacyUntitledClauses = 0
    if (store.currentDocument?.content && Object.keys(store.currentDocument.content).length > 0) {
      if (editor.value) {
        const candidate = editor.value.schema.nodeFromJSON(store.currentDocument.content)
        candidate.check()
        needsNodeIdPersistence = hasNodeIdIssues(candidate)
        legacyUntitledClauses = countLegacyUntitledClauses(candidate)
        // 打开文件建立撤销起点，第一次编辑或粘贴只撤回用户自己的改动。
        replaceEditorDocument(editor.value, store.currentDocument.content, true, false)
      }
    } else {
      // 新文档加载默认结构
      if (editor.value) {
        const initialContent = createDefaultDocumentContent(store.currentDocument?.meta)
        const candidate = editor.value.schema.nodeFromJSON(initialContent)
        candidate.check()
        needsNodeIdPersistence = hasNodeIdIssues(candidate)
        replaceEditorDocument(editor.value, initialContent, true, false)
      }
    }
    contentReady.value = true
    // 文档已载入、本地 revision 已确定：开始订阅变更。连接成功后会再读取一次 revision 与本地比较，
    // 补上「读取文档」与「订阅生效」之间可能错过的修改。连接失败不影响编辑。
    startChangeSync()
    noteLegacyUntitledClauses(legacyUntitledClauses)
    if (needsNodeIdPersistence && !writeLocked.value) {
      // The NodeId plugin has already normalized the live editor state. Persist
      // that exact document now so a cold reopen does not generate new anchors.
      scheduleAutoSave()
      await handleSave()
    }
  } catch {
    ElMessage.error('文档加载失败')
    router.push('/')
  } finally {
    loading.value = false
  }
  // 探测服务端 PDF 出件能力。
  try {
    const resp = await fetch('/api/convert/capabilities')
    if (resp.ok) capabilities.value = await resp.json()
  } catch {
    // 忽略：保持默认能力
  }
})

onBeforeUnmount(() => {
  finishSesScopeChoice(null)
  window.removeEventListener('beforeunload', guardUnsavedSettings)
  changeSyncStopped = true
  changeSync?.stop()
  changeSync = null
  releaseIdleWaiters()
  if (autoSaveTimer) clearTimeout(autoSaveTimer)
  // 冲突状态下内容已无法写回服务端（会得到同样的 409），离开前已由路由守卫确认放弃。
  if (dirty.value && !importingXml && !saveConflict.value && !documentUnavailable.value && !writeLocked.value && editor.value && store.currentDocument) {
    const content = synchronizeCoverMetadata(editor.value.getJSON(), store.currentDocument.meta)
    const currentId = store.currentDocument.id
    const baseRevision = store.currentDocument.revision
    if (currentId != null) {
      // 离开时的兜底保存同样带 baseRevision。此时页面已无法再让用户选择，409 只能提示未保存。
      void (async () => {
        try {
          await documentApi.update(currentId, { content, baseRevision })
        } catch (error) {
          if (isRevisionConflict(error)) ElMessage.warning('文档已在其他地方被修改，离开前的修改未保存')
          else throw error
        }
      })()
    }
  }
  editor.value?.destroy()
})

function guardUnsavedSettings(event: BeforeUnloadEvent) {
  if (!dirty.value && !settingsDirty.value && !hasUnappliedLandscapeEdits()) return
  event.preventDefault()
  event.returnValue = ''
}

onBeforeRouteLeave(async () => {
  if (documentUnavailable.value) {
    const landscapeDirty = hasUnappliedLandscapeEdits()
    if (!dirty.value && !settingsDirty.value && !landscapeDirty) return true
    try {
      await ElMessageBox.confirm(
        landscapeDirty
          ? '文档已不可用，离开后将丢失本页未保存的修改，包括横页表格中尚未应用的修改。'
          : '文档已不可用，本页尚未保存的正文和文件设置将在离开后丢失。',
        '离开不可用文档？',
        { confirmButtonText: '离开并放弃修改', cancelButtonText: '继续查看', type: 'warning' },
      )
      return true
    } catch {
      return false
    }
  }
  // 冲突状态下无法保存：只能让用户确认放弃，或留下来选择重新加载 / 另存为副本。
  if (saveConflict.value) return await confirmLeaveWithSaveConflict()
  if (!await saveDirtyBodyBeforeRouteLeave()) return false
  const landscapeDirty = hasUnappliedLandscapeEdits()
  if (!settingsDirty.value && !landscapeDirty) return true
  const pendingEdits = [
    settingsDirty.value ? '文件设置中有尚未保存的修改' : '',
    landscapeDirty ? '横页表格中有尚未应用的修改' : '',
  ].filter(Boolean).join('，')
  try {
    await ElMessageBox.confirm(
      `${pendingEdits}，离开后这些修改将丢失。`,
      landscapeDirty ? '离开并放弃修改？' : '离开文件设置？',
      { confirmButtonText: '离开并放弃修改', cancelButtonText: '继续编辑', type: 'warning' },
    )
    // The user can still edit the body while the confirmation is open.
    return await saveDirtyBodyBeforeRouteLeave()
  } catch {
    return false
  }
})

async function confirmLeaveWithSaveConflict(): Promise<boolean> {
  try {
    await ElMessageBox.confirm(
      '文档已在其他地方被修改，当前编辑内容尚未保存，离开后这些修改将丢失。',
      '离开并放弃修改？',
      { confirmButtonText: '离开并放弃修改', cancelButtonText: '留在此页', type: 'warning' },
    )
    return true
  } catch {
    return false
  }
}

async function saveDirtyBodyBeforeRouteLeave(): Promise<boolean> {
  if (persistenceOperation.value === 'body-save') {
    const saved = await (bodySavePromise ?? Promise.resolve(false))
    if (!saved) {
      // 保存因 409 失败时，冲突提示已经弹出，不再叠加泛化的失败消息。
      if (!saveConflict.value) ElMessage.warning('正文保存失败，请重试后再离开')
      return false
    }
  } else if (persistenceOperation.value !== null) {
    ElMessage.warning('文档仍在保存或导入，请稍后再离开')
    return false
  }
  if (!dirty.value) return true
  const saved = await handleSave()
  if (!saved || dirty.value) {
    if (!saveConflict.value) ElMessage.warning('正文尚未保存成功，请重试后再离开')
    return false
  }
  return true
}

function handleSave(): Promise<boolean> {
  if (!editor.value || !store.currentDocument || importingXml || documentUnavailable.value || writeLocked.value) return Promise.resolve(false)
  if (saveConflict.value) {
    // 冲突未解决：再保存只会得到同样的 409，改为重新弹出冲突提示。
    conflictDialogVisible.value = true
    return Promise.resolve(false)
  }
  if (persistenceOperation.value !== null) {
    if (persistenceOperation.value === 'body-save') return bodySavePromise ?? Promise.resolve(false)
    if (dirty.value) queueAutoSave()
    return Promise.resolve(false)
  }
  clearAutoSaveTimer()
  persistenceOperation.value = 'body-save'
  saving.value = true
  const currentEditor = editor.value
  const currentDocumentId = store.currentDocument.id!
  const persistedMeta = store.currentDocument.meta
  try {
    synchronizeEditorCover(persistedMeta)
  } catch (error) {
    persistenceOperation.value = null
    saving.value = false
    ElMessage.error(`封面元数据同步失败：${error instanceof Error ? error.message : String(error)}`)
    return Promise.resolve(false)
  }
  clearAutoSaveTimer()
  const changeVersionAtStart = bodyChangeVersion
  const promise = (async (): Promise<boolean> => {
    try {
      const content = synchronizeCoverMetadata(currentEditor.getJSON(), persistedMeta)
      await store.updateDocument(currentDocumentId, { content })
      if (bodyChangeVersion === changeVersionAtStart) dirty.value = false
      lastSaved.value = new Date().toLocaleTimeString('zh-CN')
      return true
    } catch (error) {
      // 409：编辑器内容基于过期的修订号，暂停自动保存并让用户选择如何处理；内容仍保留在编辑器中。
      if (isRevisionConflict(error)) { enterSaveConflict('body-save'); void resyncArchivedConflict(error) }
      else ElMessage.error('保存失败；正文仍保留在编辑器中')
      return false
    } finally {
      persistenceOperation.value = null
      saving.value = false
      // A failed snapshot stays dirty, but only edits made during this request
      // require another autosave. Otherwise wait for a new edit or manual save.
      if (dirty.value && bodyChangeVersion !== changeVersionAtStart) queueAutoSave()
    }
  })()
  bodySavePromise = promise
  void promise.finally(() => { if (bodySavePromise === promise) bodySavePromise = null })
  return promise
}

/** 冲突处理一：放弃本地未保存修改，载入服务端最新内容。 */
async function handleConflictReload() {
  const currentEditor = editor.value
  const documentToReload = store.currentDocument
  if (!currentEditor || !documentToReload?.id || resolvingConflict.value) return
  try {
    await ElMessageBox.confirm(
      '重新加载将放弃本页尚未保存的修改（包括文件设置草稿），并载入服务端的最新内容。此操作不能撤销。',
      '放弃本地修改并重新加载？',
      { confirmButtonText: '放弃修改并重新加载', cancelButtonText: '取消', type: 'warning' },
    )
  } catch {
    return
  }

  resolvingConflict.value = 'reload'
  try {
    // 只读取、不碰 store：fetchDocument 会立即把远端 revision 与 meta 装进 store.currentDocument，
    // 内容随后若装不进编辑器，冲突期间仍可用的「保存版本」会带着旧内容和新 revision 写入，静默覆盖远端修改。
    const latest = await store.readDocument(documentToReload.id)
    // 读取期间页面已离开（或 store 已切到别的文档）：不再改动编辑器与 store。
    if (changeSyncStopped || currentEditor.isDestroyed || store.currentDocument?.id !== latest.id) return
    const hasContent = Boolean(latest.content) && Object.keys(latest.content).length > 0
    const content = hasContent ? latest.content : createDefaultDocumentContent(latest.meta)
    // 先用生产 schema 校验，通过后才改动编辑器；失败时保持冲突状态、本地内容，store 的 revision 与 meta 也不变。
    const candidate = currentEditor.schema.nodeFromJSON(content)
    candidate.check()
    const needsNodeIdPersistence = hasNodeIdIssues(candidate)
    const legacyUntitledClauses = countLegacyUntitledClauses(candidate)
    // 重载不进入撤销历史：否则 Ctrl+Z 会把旧内容带回并在下一次自动保存时覆盖最新版本；
    // 此前的撤销记录也一并清空（与自动载入外部修改相同，见 installRemoteDocument）。
    installRemoteDocument(currentEditor, content)
    // 编辑器已换成服务端内容，store 必须同步成同一份。冲突时服务端 revision 正常都大于本地，adoptDocument 会前进；
    // 它返回 false 只可能是 revision 相等（store 已是这份文档）或比本地更小（服务端回滚 / 从备份恢复）。
    // 「重新加载」以服务端为准，后一种情形若保留较大的本地 revision，之后每次保存的 baseRevision 都对不上服务端，永远 409，
    // 所以直接装入读到的文档（与原先 fetchDocument 的结果一致）。上面已确认仍是同一份文档，不会冲掉别的文档。
    if (!store.adoptDocument(latest)) store.currentDocument = latest
    hydrateSettingsDraft(latest)
    parkedArchiveDraft.value = false
    committedArchive.value = null
    archiveTime.value = latest.archivedAt ?? null
    currentEditor.setEditable(!writeLocked.value && !documentUnavailable.value, false)
    dirty.value = false
    lastSaved.value = latest.updatedAt ? new Date(latest.updatedAt).toLocaleTimeString('zh-CN') : ''
    saveConflict.value = null
    conflictDialogVisible.value = false
    ElMessage.success('已载入最新内容')
    // 与首次打开一致：规范化补出的 nodeId 需要立即持久化，冲突已解除，自动保存恢复。
    if (needsNodeIdPersistence && !writeLocked.value) scheduleAutoSave()
    noteLegacyUntitledClauses(legacyUntitledClauses)
  } catch (error) {
    ElMessage.error(`重新加载失败，本页内容保持不变${error instanceof Error ? `：${error.message}` : ''}`)
  } finally {
    resolvingConflict.value = null
  }
}

/** 冲突处理二：把当前编辑器内容（及未保存的文件设置）存成新文档，原文档保持服务端版本不变。 */
async function handleConflictSaveAsCopy() {
  const currentEditor = editor.value
  const sourceDocument = store.currentDocument
  if (!currentEditor || !sourceDocument || resolvingConflict.value) return
  resolvingConflict.value = 'copy'
  try {
    // 未保存的设置草稿（标题非空时）一并带入副本，避免冲突时丢失这部分修改。
    const draft = settingsDraft.value
    const draftMeta = draft && settingsDirty.value && draft.titleCn.trim()
      ? documentMetaFromSettingsDraft(sourceDocument.meta, { ...draft, titleCn: draft.titleCn.trim() })
      : null
    const duplicate = createDocumentDuplicate({
      title: draftMeta ? draftMeta.titleCn : sourceDocument.title,
      meta: draftMeta ?? sourceDocument.meta,
      content: currentEditor.getJSON(),
    })
    // 阶段不在 meta 里，createDocumentDuplicate 固定为工作草案：带入设置草稿时阶段也用草稿的值。
    const copyData = draftMeta && draft ? { ...duplicate, stage: draft.stage } : duplicate
    const copy = await store.createDocument(copyData)
    ElMessage.success('已另存为副本')
    // 内容已保存在副本中：清除本页的冲突与未保存状态，避免离开时再被拦截或触发兜底保存。
    saveConflict.value = null
    conflictDialogVisible.value = false
    dirty.value = false
    clearAutoSaveTimer()
    if (settingsDraft.value) settingsBaseline.value = cloneDocumentSettingsDraft(settingsDraft.value)
    // 进入副本的编辑器（App.vue 的 router-view 以路径为 key，会重建编辑器页面）。
    void router.push({ name: 'editor', params: { id: copy.id! } })
  } catch (error) {
    ElMessage.error(`另存为副本失败，当前内容仍保留在编辑器中${error instanceof Error ? `：${error.message}` : ''}`)
  } finally {
    resolvingConflict.value = null
  }
}

// === 变更推送：感知 AI 或其他地方对文档的修改（设计文档 §6.2） ===
// 规则（订阅与 revision 比较在 utils/documentChangeSync.ts，这里只决定「怎么处理」）：
// - revision 不大于本地已知值（含自己保存产生的事件）：忽略；保存进行中收到事件则等保存落定后再比较；
// - system 事件（服务端只补齐 nodeId，语义不变）：静默追上 revision，不改内容、不提示；
// - 已处于冲突状态：只补上原因文案，不再次弹窗；
// - 有未保存的正文/设置草稿：直接进入冲突状态（暂停自动保存），提示是 AI 还是别处修改，不等下一次保存 409；
// - 其余：读取最新内容，通过生产 schema 校验后载入编辑器（不进入撤销历史、保留光标位置），提示来源。
let changeSync: DocumentChangeSync | null = null
let changeSyncStopped = false
const idleWaiters: Array<() => void> = []

watch([persistenceOperation, archiving], ([operation, transitioning]) => {
  if (operation === null && !transitioning) releaseIdleWaiters()
})

function releaseIdleWaiters() {
  idleWaiters.splice(0).forEach((resolve) => resolve())
}

/**
 * 等到本页没有进行中或排队的写入：store 里排队的写入（正文、设置、导入、版本面板保存都经过它）
 * 以及本页的保存/导入流程（persistenceOperation）都已结束，本地 revision 因此是最新的。
 */
async function waitForLocalWrites(): Promise<void> {
  const id = documentId.value
  while (!changeSyncStopped) {
    await store.waitForPendingUpdates(id)
    if (persistenceOperation.value === null && !archiving.value) return
    await new Promise<void>((resolve) => { idleWaiters.push(resolve) })
  }
}

function hasUnsavedLocalChanges(): boolean {
  // store 里排队或进行中的写入（如版本面板的保存）不经过 persistenceOperation。读取最新内容期间才开始的这类写入，
  // 带的是读取之前的本地内容：此时再载入外部修改并前移 revision，它的 PUT 会静默覆盖外部修改，所以同样视为本地有未落定的修改。
  // 横页表格展开编辑弹窗内如有未应用改动，同样视为本地未落定修改，避免外部修订在背后静默替换主文档。
  return dirty.value || settingsDirty.value || persistenceOperation.value !== null || importingXml
    || store.hasPendingUpdates(documentId.value)
    || hasUnappliedLandscapeEdits()
}

function startChangeSync() {
  // 页面在文档加载期间就被离开时，onBeforeUnmount 已经执行过，不能再建立连接。
  if (changeSyncStopped) return
  const id = documentId.value
  changeSync = startDocumentChangeSync({
    documentId: id,
    getLocalRevision: () => (store.currentDocument?.id === id ? store.currentDocument.revision : undefined),
    readRevision: async () => (await store.readDocument(id)).revision,
    settle: waitForLocalWrites,
    onExternalChange: handleExternalChange,
    onEvent(event) {
      if (event.lifecycle === 'archived' && event.revision > (store.currentDocument?.revision ?? -1)) {
        archiveTime.value = event.at ?? new Date().toISOString()
        pendingArchiveRead.value = true
        committedArchive.value = null
        clearAutoSaveTimer()
        editor.value?.setEditable(false, false)
        void waitForLocalWrites().then(() => {
          const latest = store.currentDocument
          if (changeSyncStopped || latest?.id !== id || latest.revision < event.revision) return
          pendingArchiveRead.value = false
          archiveTime.value = latest.archivedAt ?? null
          if (!writeLocked.value && !saveConflict.value && !documentUnavailable.value) {
            editor.value?.setEditable(true, false)
          }
        })
      }
      // AI 与 SES 导入都会在同一事务里追加版本记录；版本面板开着时立即刷新列表。
      if ((event.source !== 'ai' && event.source !== 'import') || !showVersionPanel.value) return
      void useVersionStore().fetchVersions(id, { silent: true }).catch(() => undefined)
    },
  })
}

/** 返回 false 表示这次没有处理成功（读取或校验失败），同一 revision 之后还会再上报。 */
async function handleExternalChange(change: ExternalChange): Promise<boolean> {
  const currentEditor = editor.value
  const current = store.currentDocument
  if (changeSyncStopped || !currentEditor || currentEditor.isDestroyed || !current?.id || current.id !== documentId.value) return false
  if (change.lifecycle === 'deleted' || change.lifecycle === 'restored') {
    markDocumentUnavailable(change.lifecycle)
    return true
  }
  if (change.revision <= current.revision) return true
  if (change.lifecycle === 'archived' || change.lifecycle === 'unarchived' || change.source === 'unknown') {
    let latest: DocumentData
    try { latest = await store.readDocument(current.id) } catch (error) {
      if (isNotFoundError(error)) { markDocumentUnavailable(); return true }
      return false
    }
    if (changeSyncStopped || store.currentDocument?.id !== current.id || latest.revision < (store.currentDocument?.revision ?? 0)) return true
    const wasLocked = writeLocked.value
    if (latest.archivedAt || wasLocked) {
      await adoptLifecycleResponse(latest, externalCauseOf(change))
      return true
    }
    pendingArchiveRead.value = false
    archiveTime.value = null
    if (change.source !== 'system' && !hasUnsavedLocalChanges() && !saveConflict.value) return await loadExternalRevision(externalCauseOf(change), latest)
  }
  const cause = externalCauseOf(change)

  if (saveConflict.value) {
    // 已经在冲突里：本页内容反正要由用户选择如何处理，只把原因补进提示，不再弹窗。
    // 原因只会变得更具体（没有 → 别处修改 → AI 修改），不会倒退。
    const known = saveConflict.value.cause
    if (change.source !== 'system' && (!known || (known.kind !== 'ai' && cause.kind === 'ai'))) {
      saveConflict.value = { ...saveConflict.value, cause }
    }
    return true
  }
  if (change.source === 'system') {
    store.adoptRevision(current.id, change.revision)
    return true
  }
  if (hasUnsavedLocalChanges()) {
    enterSaveConflict('external', cause)
    return true
  }
  return await loadExternalRevision(cause)
}

async function loadExternalRevision(cause: ExternalCause, alreadyRead?: DocumentData): Promise<boolean> {
  const currentEditor = editor.value
  const id = store.currentDocument?.id
  if (!currentEditor || !id) return false
  let latest: DocumentData
  try {
    latest = alreadyRead ?? await store.readDocument(id)
  } catch (error) {
    if (isNotFoundError(error)) {
      markDocumentUnavailable()
      return true
    }
    ElMessage.warning({ message: '文档已在其他地方更新，但读取最新内容失败；稍后保存时会提示冲突', grouping: true })
    return false
  }

  // 读取期间用户可能已经开始输入、开始保存，或页面已经离开：以读取完成这一刻的状态为准。
  const current = store.currentDocument
  if (changeSyncStopped || currentEditor.isDestroyed || current?.id !== id) return true
  if (latest.revision <= current.revision) return true
  if (saveConflict.value) return true
  if (hasUnsavedLocalChanges()) {
    enterSaveConflict('external', cause)
    return true
  }

  const hasContent = Boolean(latest.content) && Object.keys(latest.content).length > 0
  const content = hasContent ? latest.content : createDefaultDocumentContent(latest.meta)
  let needsNodeIdPersistence: boolean
  let legacyUntitledClauses: number
  try {
    // 先用生产 schema 校验，通过后才改动编辑器与本地 revision：装不进去时不能让 revision 前进，
    // 否则之后的自动保存会带着新 revision 把外部修改静默覆盖。
    const candidate = currentEditor.schema.nodeFromJSON(content)
    candidate.check()
    needsNodeIdPersistence = hasNodeIdIssues(candidate)
    legacyUntitledClauses = countLegacyUntitledClauses(candidate)
  } catch (error) {
    ElMessage.error({
      message: `文档已被更新，但最新内容无法载入编辑器，本页内容保持不变${error instanceof Error ? `：${error.message}` : ''}`,
      grouping: true,
    })
    return false
  }
  installRemoteDocument(currentEditor, content)
  archiveTime.value = latest.archivedAt ?? null
  parkedArchiveDraft.value = false
  committedArchive.value = null
  currentEditor.setEditable(!writeLocked.value && !documentUnavailable.value, false)
  store.adoptDocument(latest)
  hydrateSettingsDraft(latest)
  dirty.value = false
  lastSaved.value = latest.updatedAt ? new Date(latest.updatedAt).toLocaleTimeString('zh-CN') : ''
  ElMessage.info({ message: externalUpdateNotice(cause), grouping: true })
  // 与首次打开一致：规范化补出的 nodeId 需要持久化。
  if (needsNodeIdPersistence && !writeLocked.value) scheduleAutoSave()
  noteLegacyUntitledClauses(legacyUntitledClauses)
  return true
}

function handleVersionConflict(error?: unknown) {
  const code = (error as { response?: { data?: { code?: string } } })?.response?.data?.code
  enterSaveConflict(code === 'document-archived' ? 'external' : 'version-save')
  if (error) void resyncArchivedConflict(error)
}

/** A parked snapshot is safe for read flows only when its content passes the editor schema. */
function validatedParkedSnapshot(doc: DocumentData): DocumentData | null {
  try {
    const content = doc.content && Object.keys(doc.content).length > 0
      ? doc.content : createDefaultDocumentContent(doc.meta)
    const candidate = editor.value?.schema.nodeFromJSON(content)
    if (!candidate) return null
    candidate.check()
    return doc
  } catch {
    return null
  }
}

async function resyncArchivedConflict(error: unknown) {
  const response = (error as { response?: { data?: { code?: string } } })?.response
  if (response?.data?.code !== 'document-archived') return
  const id = documentId.value
  archiveTime.value = new Date().toISOString()
  parkedArchiveDraft.value = true
  clearAutoSaveTimer()
  editor.value?.setEditable(false, false)
  try {
    const latest = await store.readDocument(id)
    if (documentId.value === id && store.currentDocument?.id === id && latest.revision >= store.currentDocument.revision) {
      archiveTime.value = latest.archivedAt ?? null
      committedArchive.value = validatedParkedSnapshot(latest)
    }
  } catch { /* Keep draft locked for recovery. */ }
}

function isNotFoundError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false
  const response = (error as { response?: unknown }).response
  if (typeof response !== 'object' || response === null) return false
  return (response as { status?: unknown }).status === 404
}

function markDocumentUnavailable(lifecycle?: 'deleted' | 'restored') {
  unavailableMessage.value = lifecycle === 'restored'
    ? '文档已恢复，但本页仍是删除前的旧版本。'
    : '文档已移入回收站或当前页面已失效。'
  store.markDocumentUnavailable(documentId.value)
  clearAutoSaveTimer()
  if (editor.value && !editor.value.isDestroyed) editor.value.setEditable(false, false)
  stopChangeSync()
}

function stopChangeSync() {
  changeSyncStopped = true
  changeSync?.stop()
  changeSync = null
  releaseIdleWaiters()
}

watch(documentUnavailable, (unavailable) => {
  if (!unavailable) return
  clearAutoSaveTimer()
  if (editor.value && !editor.value.isDestroyed) editor.value.setEditable(false, false)
  stopChangeSync()
})

/** Install a lifecycle response only after the editor has accepted the same content and settings. */
async function adoptLifecycleResponse(doc: DocumentData, cause = externalCauseOf({ source: 'unknown' })): Promise<void> {
  const current = store.currentDocument
  if (changeSyncStopped || documentUnavailable.value || !current || current.id !== documentId.value || current.id !== doc.id) return
  if (doc.revision <= current.revision) {
    // Another asynchronous path advanced the store without this installation.
    // Do not assume the editor and its settings match that revision.
    archiveTime.value = current.archivedAt ?? null
    pendingArchiveRead.value = false
    parkedArchiveDraft.value = true
    committedArchive.value = null
    enterSaveConflict('external', cause)
    editor.value?.setEditable(false, false)
    return
  }

  archiveTime.value = doc.archivedAt ?? null
  pendingArchiveRead.value = true
  clearAutoSaveTimer()
  editor.value?.setEditable(false, false)
  if (hasUnsavedLocalChanges() || saveConflict.value) {
    pendingArchiveRead.value = false
    parkedArchiveDraft.value = true
    committedArchive.value = validatedParkedSnapshot(doc)
    enterSaveConflict('external', cause)
    return
  }

  const adopted = await loadExternalRevision(cause, doc)
  if (changeSyncStopped || documentUnavailable.value || store.currentDocument?.id !== doc.id) return
  if (!adopted || store.currentDocument.revision !== doc.revision) {
    // A transition already committed, but its content could not be loaded. Do not
    // expose the old body as the committed archive or advance its revision.
    parkedArchiveDraft.value = true
    committedArchive.value = null
    enterSaveConflict('external', cause)
  }
  pendingArchiveRead.value = false
  if (!writeLocked.value && !saveConflict.value) editor.value?.setEditable(true, false)
}

async function handleArchive() {
  const id = store.currentDocument?.id
  if (!id || writeLocked.value || documentUnavailable.value || exportingFormat.value !== null || sesScopeResolver) return
  if (settingsDirty.value) { await handleSettingsSave(); if (settingsDirty.value) return }
  if (dirty.value && !await handleSave()) return
  await store.waitForPendingUpdates(id)
  if (documentId.value !== id || store.currentDocument?.id !== id || dirty.value || settingsDirty.value || saveConflict.value || persistenceOperation.value !== null || writeLocked.value || documentUnavailable.value || exportingFormat.value !== null || sesScopeResolver) return
  archiving.value = true
  editor.value?.setEditable(false, false)
  try {
    const doc = await store.archiveDocument(id, false)
    await adoptLifecycleResponse(doc)
  } catch (error) {
    ElMessage.error(`归档失败：${error instanceof Error ? error.message : String(error)}`)
  } finally {
    archiving.value = false
    if (!writeLocked.value && !saveConflict.value && !documentUnavailable.value) editor.value?.setEditable(true, false)
  }
}
async function handleUnarchive() {
  const id = store.currentDocument?.id
  if (!id || archiving.value || pendingArchiveRead.value || documentUnavailable.value || !isArchived.value || exportingFormat.value !== null || sesScopeResolver) return
  archiving.value = true
  try {
    const doc = await store.unarchiveDocument(id, false)
    await adoptLifecycleResponse(doc)
  } catch (error) {
    ElMessage.error(`取消归档失败：${error instanceof Error ? error.message : String(error)}`)
  } finally {
    archiving.value = false
    if (!writeLocked.value && !saveConflict.value && !documentUnavailable.value) editor.value?.setEditable(true, false)
  }
}

function goHome() {
  router.push('/')
}

/** 旧稿的无题条（条文放在 clauseTitle）已由编辑器规范化为 IR 模型：需要持久化，并告知用户。 */
function noteLegacyUntitledClauses(count: number) {
  if (count <= 0) return
  scheduleAutoSave()
  ElMessage.info(`已将 ${count} 处无题条的条文移入正文段`)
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

// === 导出 ===
function setExportError(view: ExportErrorView) {
  exportError.value = view.summary
  exportErrorItems.value = view.items
}

function clearExportError() {
  setExportError(exportErrorViewOfText(''))
}

function handleExport() {
  if (archiving.value) return
  if ((parkedArchiveDraft.value || pendingArchiveRead.value) && !committedArchive.value) { ElMessage.warning('正在读取已归档正文，请稍后再导出。'); return }
  if (persistenceOperation.value !== null) {
    ElMessage.warning('文档保存或导入完成后再导出')
    return
  }
  if (settingsDirty.value && !committedArchive.value) {
    ElMessage.warning('文件设置有未保存修改，请先保存或重置')
    activeTab.value = 'settings'
    return
  }
  clearExportError()
  showExport.value = true
}

/** 从文档元数据构建 IR 元数据覆盖项 */
function buildDocMeta(): Partial<IRDocMeta> {
  return irMetaFromDocumentMeta(committedArchive.value?.meta ?? store.currentDocument?.meta)
}

/** 读取上次选择的 SES 导出范围；localStorage 不可用或值不认识时回退为全部历史快照。 */
function readStoredSesScope(): SesVersionScope {
  try {
    return localStorage.getItem(SES_SCOPE_STORAGE_KEY) === 'latest' ? 'latest' : 'all'
  } catch {
    return 'all'
  }
}

function rememberSesScope(scope: SesVersionScope) {
  try {
    localStorage.setItem(SES_SCOPE_STORAGE_KEY, scope)
  } catch {
    // 忽略：下次仍使用默认选项
  }
}

/** 弹出 SES 导出范围选择；返回 null 表示用户取消。 */
function askSesVersionScope(): Promise<SesVersionScope | null> {
  sesScopeDraft.value = readStoredSesScope()
  sesScopeDialogVisible.value = true
  return new Promise((resolve) => { sesScopeResolver = resolve })
}

function finishSesScopeChoice(scope: SesVersionScope | null) {
  const resolve = sesScopeResolver
  sesScopeResolver = null
  sesScopeDialogVisible.value = false
  if (!resolve) return
  if (scope) rememberSesScope(scope)
  resolve(scope)
}

async function handleExportFormat(format: 'docx' | 'pdf' | 'xml' | 'html' | 'json' | 'ses') {
  if (archiving.value) return
  if ((parkedArchiveDraft.value || pendingArchiveRead.value) && !committedArchive.value) return
  if (!editor.value) return
  if (exportingFormat.value !== null) return
  if (sesScopeResolver) return
  if (persistenceOperation.value !== null) {
    ElMessage.warning('文档保存或导入完成后再导出')
    return
  }
  if (settingsDirty.value && !committedArchive.value) {
    ElMessage.warning('文件设置有未保存修改，请先保存或重置')
    activeTab.value = 'settings'
    showExport.value = false
    return
  }

  // SES 是完整文档包，不受 DOCX/XML/HTML 等单格式出件能力边界限制。
  if (format === 'ses') {
    const requestedDocumentId = documentId.value
    const initialDocument = store.currentDocument
    if (!initialDocument?.id || initialDocument.id !== requestedDocumentId || documentUnavailable.value) return

    // 未保存检查已在上面完成，再让用户选范围，避免选完才被告知有未保存修改。
    const scope = await askSesVersionScope()
    if (!scope || documentId.value !== requestedDocumentId || documentUnavailable.value) return

    exportingFormat.value = 'ses'
    clearExportError()
    try {
      if (dirty.value && !committedArchive.value) {
        const saved = await handleSave()
        if (!saved) return
      }
      await waitForLocalWrites()

      const currentDocument = store.currentDocument
      if (
        documentId.value !== requestedDocumentId
        || currentDocument?.id !== requestedDocumentId
        || documentUnavailable.value
        || (saveConflict.value && !committedArchive.value)
      ) return
      if (dirty.value && !committedArchive.value) {
        ElMessage.warning('正文仍有未保存修改，请保存后再导出')
        return
      }
      if (settingsDirty.value && !committedArchive.value) {
        ElMessage.warning('文件设置有未保存修改，请先保存或重置')
        activeTab.value = 'settings'
        return
      }

      const currentTitle = buildDocMeta().title || currentDocument.meta?.titleCn || '标准文件'
      const result = await documentApi.exportSesPackage(requestedDocumentId, scope)
      const latestOnly = scope === 'latest'
      downloadBlob(result.blob, `${currentTitle}${latestOnly ? '（最新稿）' : ''}.ses`)
      showExport.value = false
      const packageLabel = latestOnly ? 'SES 文档包（最新稿）' : 'SES 文档包'
      if (result.warningCount > 0) {
        const details = result.warnings.map((warning) => warning.message).filter(Boolean)
        const truncated = result.warningsTruncated ? '（部分告警明细未包含）' : ''
        const detailText = details.length > 0 ? `：${details.join('；')}` : ''
        ElMessage.warning(`${packageLabel}已导出；${result.warningCount} 处外部图片引用未打包${detailText}${truncated}`)
      } else {
        ElMessage.success(`${packageLabel}已导出`)
      }
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error)
      setExportError(exportErrorViewOfText(`SES 文档包导出失败：${detail}`))
      ElMessage.error(exportError.value)
    } finally {
      exportingFormat.value = null
    }
    return
  }

  const doc = getSynchronizedEditorDoc() || editor.value.state.doc
  // 脚注校验与输出边界检查（json 不检查）；判定与提示文本见 @ses/io 的 exportGuard
  const guardFailure = checkExportGuard(doc, format)
  if (guardFailure) {
    setExportError(exportErrorViewOf(guardFailure))
    ElMessage.error(guardFailure.message)
    return
  }
  const meta = buildDocMeta()
  const docTitle = meta.title || store.currentDocument?.meta?.titleCn || '标准文件'

  if (format === 'docx') {
    exportingFormat.value = format
    clearExportError()
    try {
      const exportEditor = editor.value
      const current = store.currentDocument
      let documentMeta = committedArchive.value?.meta ?? current?.meta
      const sourceUid = documentMeta?.sourceTemplateUid?.trim()
      if (documentMeta && sourceUid && !getBuiltinTemplate(sourceUid)) {
        const requestDocumentId = documentId.value
        const { layout, failed } = await templateApi.readExportCoverLayout(sourceUid).then(
          (layout) => ({ layout, failed: false }),
          () => ({ layout: undefined, failed: true }),
        )
        if (documentId.value !== requestDocumentId || editor.value !== exportEditor || exportEditor.isDestroyed) return
        if (failed) {
          ElMessage.warning('无法读取最新模板版式，本次 Word 导出将使用文档保存的版式')
        } else if (layout !== undefined) {
          const { coverLayout } = downgradeCoverLayoutForStandardType(layout ?? undefined, documentMeta.standardType)
          documentMeta = { ...documentMeta, coverLayout }
        }
      }
      const { blob, warnings } = await buildDocxBlob({
        pmDoc: doc,
        editorView: exportEditor.view,
        documentMeta,
        stage: committedArchive.value?.stage ?? current?.stage,
      })

      downloadBlob(blob, `${docTitle}.docx`)
      ElMessage(getDocxExportFeedback(warnings))
      showExport.value = false
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error)
      setExportError(exportErrorViewOfText(`DOCX 导出失败：${detail}`))
      ElMessage.error(exportError.value)
    } finally {
      exportingFormat.value = null
    }
    return
  }

  if (format === 'pdf') {
    // PDF 由服务端按文档 id 导出库中已保存的内容（不再把浏览器生成的 HTML 交给服务端渲染），
    // 所以与 SES 一样：正文有未保存修改时先保存，再导出。
    const requestedDocumentId = documentId.value
    const initialDocument = store.currentDocument
    if (!initialDocument?.id || initialDocument.id !== requestedDocumentId || documentUnavailable.value) return

    exportingFormat.value = 'pdf'
    clearExportError()
    try {
      if (dirty.value && !committedArchive.value) {
        const saved = await handleSave()
        if (!saved) return
      }
      await waitForLocalWrites()

      const currentDocument = store.currentDocument
      if (
        documentId.value !== requestedDocumentId
        || currentDocument?.id !== requestedDocumentId
        || documentUnavailable.value
        || (saveConflict.value && !committedArchive.value)
      ) return
      if (dirty.value && !committedArchive.value) {
        ElMessage.warning('正文仍有未保存修改，请保存后再导出')
        return
      }
      if (settingsDirty.value && !committedArchive.value) {
        ElMessage.warning('文件设置有未保存修改，请先保存或重置')
        activeTab.value = 'settings'
        return
      }

      const result = await documentApi.exportPdf(requestedDocumentId)
      downloadBlob(result.blob, `${docTitle}.pdf`)
      showExport.value = false
      if (result.warningCount > 0) {
        ElMessage.warning(`PDF 已导出；${result.warningCount} 张外部图片未嵌入（服务端导出不访问网络资源）`)
      } else {
        ElMessage.success('PDF 文件已导出')
      }
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error)
      setExportError(exportErrorViewOfText(`PDF 导出失败：${detail}`))
      ElMessage.error(exportError.value)
    } finally {
      exportingFormat.value = null
    }
    return
  }

  if (format === 'xml') {
    exportingFormat.value = 'xml'
    clearExportError()
    try {
      const result = await buildXml46687Package({
        pmDoc: doc,
        documentMeta: committedArchive.value?.meta ?? store.currentDocument?.meta,
      })
      const errorProblems = result.problems.filter((problem) => problem.severity === 'error')
      if (!result.xml || errorProblems.length > 0) {
        if (errorProblems.length > 0) {
          const items = errorProblems.map((problem) => {
            const location = [
              problem.nodeId ? `节点 ${problem.nodeId}` : '',
              problem.path ? `位置 ${problem.path}` : '',
            ].filter(Boolean).join('，')
            return `${problem.message}${location ? `【${location}】` : ''}`
          })
          const firstProblem = errorProblems[0]!
          const message = errorProblems.length > 1
            ? `导出被阻止：${firstProblem.message}（另有 ${errorProblems.length - 1} 项，详见导出详情）`
            : `导出被阻止：${firstProblem.message}`
          setExportError({
            summary: `导出被阻止：XML 有 ${errorProblems.length} 处内容暂不能导出`,
            items,
          })
          ElMessage.error(message)
        } else {
          setExportError(exportErrorViewOfText('XML 导出失败'))
          ElMessage.error(exportError.value)
        }
        return
      }

      if (result.manifest.entries.length > 0) {
        downloadBlob(new Blob([result.bytes as Uint8Array<ArrayBuffer>], { type: 'application/zip' }), `${docTitle}.zip`)
      } else {
        downloadFile(result.xml, `${docTitle}.xml`, 'application/xml')
      }
      showExport.value = false
      const warnings = result.problems.filter((problem) => problem.severity === 'warning')
      if (warnings.length > 0) {
        const firstMsg = warnings[0]?.message
        ElMessage.warning(
          warnings.length === 1 && firstMsg
            ? `XML 文件已导出：${firstMsg}`
            : `XML 文件已导出（含 ${warnings.length} 条兼容性提示：${firstMsg ?? ''}）`,
        )
      } else {
        ElMessage.success('XML 文件已导出')
      }
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error)
      setExportError(exportErrorViewOfText(`XML 导出失败：${detail}`))
      ElMessage.error(exportError.value)
    } finally {
      exportingFormat.value = null
    }
    return
  }

  try {
    let content = ''
    let filename = ''
    let mimeType = ''

    switch (format) {
      case 'html':
        content = exportSemanticHtml(doc)
        filename = `${docTitle}.html`
        mimeType = 'text/html'
        break
      case 'json':
        content = JSON.stringify(exportSemanticJson(doc), null, 2)
        filename = `${docTitle}.json`
        mimeType = 'application/json'
        break
      default:
        return
    }

    downloadFile(content, filename, mimeType)
    showExport.value = false
    ElMessage.success(`${format.toUpperCase()} 文件已导出`)
  } catch (e) {
    setExportError(exportErrorViewOfText(`导出失败：${e instanceof Error ? e.message : String(e)}`))
    ElMessage.error(exportError.value)
  }
}

/** 下载文件辅助函数 */
function downloadFile(content: string, filename: string, mimeType: string) {
  downloadBlob(new Blob([content], { type: `${mimeType};charset=utf-8` }), filename)
}

/** 下载 Blob（PDF/DOCX 等二进制）辅助函数 */
function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
}

/** 复制代码内容 */
function copyCodeContent() {
  if (codeViewActionDisabled.value) return
  if (persistenceOperation.value !== null || settingsDirty.value) {
    ElMessage.warning(settingsDirty.value ? '文件设置有未保存修改，请先保存或重置' : '文档保存或导入完成后再复制')
    return
  }
  const doc = getSynchronizedEditorDoc()
  if (doc && !['json', 'raw'].includes(codeViewFormat.value)) {
    const footnoteError = getFootnoteExportError(doc)
    if (footnoteError) {
      ElMessage.error(footnoteError)
      return
    }
  }
  const content = codeViewContent.value
  navigator.clipboard.writeText(content).then(() => {
    ElMessage.success('已复制到剪贴板')
  }).catch(() => {
    ElMessage.error('复制失败')
  })
}

/** 下载代码内容 */
function downloadCodeContent() {
  if (codeViewActionDisabled.value) return
  if (persistenceOperation.value !== null || settingsDirty.value) {
    ElMessage.warning(settingsDirty.value ? '文件设置有未保存修改，请先保存或重置' : '文档保存或导入完成后再下载')
    return
  }
  const formatInfo: Record<string, { ext: string; mime: string }> = {
    xml: { ext: 'xml', mime: 'application/xml' },
    json: { ext: 'json', mime: 'application/json' },
    html: { ext: 'html', mime: 'text/html' },
    raw: { ext: 'json', mime: 'application/json' },
  }
  const info = formatInfo[codeViewFormat.value] || formatInfo.raw
  const doc = getSynchronizedEditorDoc()
  if (doc && !['json', 'raw'].includes(codeViewFormat.value)) {
    const footnoteError = getFootnoteExportError(doc)
    if (footnoteError) {
      ElMessage.error(footnoteError)
      return
    }
  }
  const titleCn = store.currentDocument?.meta?.titleCn || store.currentDocument?.title || '标准文件'
  if (codeViewFormat.value === 'xml' && xmlCodeView.value.hasResources && xmlCodeView.value.bytes?.length) {
    downloadBlob(new Blob([xmlCodeView.value.bytes as Uint8Array<ArrayBuffer>], { type: 'application/zip' }), `${titleCn}.zip`)
    return
  }
  downloadFile(codeViewContent.value, `${titleCn}.${info.ext}`, info.mime)
}

async function readImportFileBytes(file: File): Promise<Uint8Array> {
  if (typeof file.arrayBuffer === 'function') {
    return new Uint8Array(await file.arrayBuffer())
  }
  return await new Promise<Uint8Array>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      const result = reader.result
      if (result instanceof ArrayBuffer) resolve(new Uint8Array(result))
      else reject(new Error('无法读取 XML 文件内容'))
    }
    reader.onerror = () => reject(new Error('XML 文件读取失败'))
    reader.readAsArrayBuffer(file)
  })
}

function isZipImportFile(file: File, bytes: Uint8Array): boolean {
  const name = file.name.toLowerCase()
  const type = file.type.toLowerCase()
  const hasPkMagic = bytes.length >= 2 && bytes[0] === 0x50 && bytes[1] === 0x4b
  return name.endsWith('.zip')
    || type === 'application/zip'
    || type === 'application/x-zip-compressed'
    || hasPkMagic
}

// === 导入 XML ===
function triggerXmlImport() {
  if (writeLocked.value) return
  xmlFileInput.value?.click()
}

function handleXmlFileImport(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  const currentEditor = editor.value
  const currentDocument = store.currentDocument
  if (!file || !currentEditor) return
  if (documentUnavailable.value || writeLocked.value) {
    input.value = ''
    ElMessage.warning('文档已不可用，不能导入 XML')
    return
  }
  if (saveConflict.value) {
    input.value = ''
    conflictDialogVisible.value = true
    return
  }
  if (persistenceOperation.value !== null || importingXml) {
    input.value = ''
    ElMessage.warning('文档正在保存或导入，请稍后再导入 XML')
    return
  }
  if (settingsDirty.value) {
    input.value = ''
    ElMessage.warning('文件设置有未保存修改，请先保存或重置')
    activeTab.value = 'settings'
    return
  }
  if (!currentDocument?.id) {
    input.value = ''
    ElMessage.error('当前文档不可用，无法导入 XML')
    return
  }
  const currentDocumentId = currentDocument.id

  importingXml = true
  persistenceOperation.value = 'xml-import'
  saving.value = true
  const wasEditable = currentEditor.isEditable
  const wasDirty = dirty.value
  currentEditor.setEditable(false)
  if (autoSaveTimer) {
    clearTimeout(autoSaveTimer)
    autoSaveTimer = null
  }

  let persisted = false
  const finishImport = () => {
    if (!currentEditor.isDestroyed && !documentUnavailable.value && !writeLocked.value) currentEditor.setEditable(wasEditable)
    importingXml = false
    persistenceOperation.value = null
    saving.value = false
    input.value = ''
    if (!persisted && wasDirty && !currentEditor.isDestroyed && !documentUnavailable.value) scheduleAutoSave()
  }

  void (async () => {
    try {
      const bytes = await readImportFileBytes(file)
      // Parse against the live production schema without altering generated nodeIds before importXml46687 checks roundtrip parity.
      const validateContent: ContentValidator = (candidate) => {
        try {
          const validatedDoc = currentEditor.schema.nodeFromJSON(candidate)
          validatedDoc.check()
          return { ok: true, content: validatedDoc.toJSON() as PMJsonNode }
        } catch (error) {
          return {
            ok: false,
            code: 'xml-schema-invalid',
            message: error instanceof Error ? error.message : String(error),
          }
        }
      }
      const importResult = isZipImportFile(file, bytes)
        ? await importXml46687Package(bytes, { validateContent })
        : await importXml46687(new TextDecoder('utf-8', { fatal: true }).decode(bytes), { validateContent })

      const importErrors = importResult.problems.filter((problem) => problem.severity === 'error')
      if (!importResult.pmDoc || importErrors.length > 0) {
        const reason = importErrors.length > 0
          ? formatXmlProblems(importErrors)
          : '无法解析 GB/T 46687.2 XML 文档'
        throw new Error(reason)
      }

      const validatedDoc = currentEditor.schema.nodeFromJSON(importResult.pmDoc)
      validatedDoc.check()
      const validatedJson = normalizeNodeIds(validatedDoc).toJSON() as PMJsonNode
      if (currentEditor.isDestroyed || store.currentDocument?.id !== currentDocumentId) {
        throw new Error('当前文档已切换，请重新导入')
      }
      if (writeLocked.value || documentUnavailable.value) return
      const update = prepareXmlImportDocumentUpdate(validatedJson, currentDocument.meta)
      const meta = { ...currentDocument.meta, ...update.meta }
      const content = synchronizeCoverMetadata(validatedJson as unknown as Record<string, unknown>, meta)
      const finalCandidate = currentEditor.schema.nodeFromJSON(content)
      finalCandidate.check()
      const normalizedContent = normalizeNodeIds(finalCandidate).toJSON()
      const updated = await store.updateDocument(currentDocumentId, {
        title: update.title,
        meta,
        content: normalizedContent,
      })
      persisted = true
      if (currentEditor.isDestroyed || store.currentDocument?.id !== currentDocumentId) {
        throw new Error('当前文档已切换，导入结果已保存但无法安装到此编辑器')
      }
      // The candidate has already passed the production schema and NodeId rules.
      // Install only after persistence succeeds so a failed request cannot alter
      // the live selection or undo history.
      if (writeLocked.value || documentUnavailable.value) return
      replaceEditorDocument(currentEditor, normalizedContent, false)
      hydrateSettingsDraft(updated)
      dirty.value = false
      lastSaved.value = new Date().toLocaleTimeString('zh-CN')
      ElMessage.success('XML 文件导入成功')
      if (update.coverLayoutDowngraded) {
        ElMessage.warning('国家标准和指导性技术文件禁止替换右上角标志，已将封面徽标位置调整为左上角。')
      }
    } catch (err) {
      // 409：导入结果没有写入文档，编辑器内容保持不变；由冲突提示接管。
      if (isRevisionConflict(err)) {
        enterSaveConflict('xml-import')
        void resyncArchivedConflict(err)
      }
      else ElMessage.error(`XML 导入失败: ${err instanceof Error ? err.message : String(err)}`)
    } finally {
      finishImport()
    }
  })()
}
</script>

<style scoped>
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
</style>
