import { computed, onBeforeUnmount, onMounted, ref, watch, type ComputedRef, type Ref, type ShallowRef } from 'vue'
import type { Editor } from '@tiptap/core'
import type { Node as PMNode } from '@tiptap/pm/model'
import { ElMessage } from 'element-plus'
import {
  downgradeCoverLayoutForStandardType,
  getBuiltinTemplate,
  irMetaFromDocumentMeta,
  type IRDocMeta,
} from '@ses/shared'
import {
  buildXml46687Package,
  checkExportGuard,
  getFootnoteExportError,
} from '@ses/io'
import { documentApi, type DocumentData, type SesVersionScope } from '@/api/document'
import { templateApi } from '@/api/template'
import { useDocumentStore } from '@/stores/document'
import {
  exportSemanticJson,
  exportSemanticHtml,
  buildDocxBlob,
} from '@/serializer'
import { downloadBlob } from '@/utils/download'
import { getDocxExportFeedback } from '@/utils/docxExportFeedback'
import { exportErrorViewOf, exportErrorViewOfText, type ExportErrorView } from '@/utils/exportErrorView'
import { formatXmlProblems } from '@/utils/xmlProblems'
import type { PersistenceOperation, SaveConflictState } from '@/composables/useDocumentPersistence'

export const SES_SCOPE_STORAGE_KEY = 'ses.export.sesVersionScope'

export type ExportFormat = 'docx' | 'pdf' | 'xml' | 'html' | 'json' | 'ses'
export type AsyncExportFormat = 'docx' | 'pdf' | 'xml' | 'ses'
export type CodeViewFormat = 'xml' | 'json' | 'html' | 'raw'

export interface ExportCapabilities {
  htmlToPdf: boolean
}

export interface UseDocumentExportOptions {
  documentId: ComputedRef<number> | Ref<number>
  editor: ShallowRef<Editor | undefined>
  docRevision: Ref<number>
  archiving: Ref<boolean>
  parkedArchiveDraft: Ref<boolean>
  pendingArchiveRead: Ref<boolean>
  committedArchive: Ref<DocumentData | null>
  persistenceOperation: Ref<PersistenceOperation>
  settingsDirty: ComputedRef<boolean> | Ref<boolean>
  dirty: Ref<boolean>
  saveConflict: Ref<SaveConflictState | null>
  documentUnavailable: ComputedRef<boolean> | Ref<boolean>
  getSynchronizedEditorDoc: () => PMNode | null
  handleSave: () => Promise<boolean>
  waitForLocalWrites: () => Promise<void>
  openSettingsTab: () => void
  store?: Pick<ReturnType<typeof useDocumentStore>, 'currentDocument'>
}

export interface DocumentExport {
  showXmlCode: Ref<boolean>
  codeViewFormat: Ref<CodeViewFormat>
  codeViewError: ComputedRef<string>
  codeViewActionDisabled: ComputedRef<boolean>
  codeViewContent: ComputedRef<string>
  showExport: Ref<boolean>
  exportingFormat: Ref<AsyncExportFormat | null>
  exportError: Ref<string>
  exportErrorItems: Ref<string[]>
  capabilities: Ref<ExportCapabilities>
  sesScopeDialogVisible: Ref<boolean>
  sesScopeDraft: Ref<SesVersionScope>
  isExportBusy: () => boolean
  handleExport: () => void
  handleExportFormat: (format: ExportFormat) => Promise<void>
  finishSesScopeChoice: (scope: SesVersionScope | null) => void
  copyCodeContent: () => void
  downloadCodeContent: () => void
}

export function useDocumentExport(options: UseDocumentExportOptions): DocumentExport {
  const {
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
    openSettingsTab,
  } = options
  const store = options.store ?? useDocumentStore()

  const showXmlCode = ref(false)
  const showExport = ref(false)
  const sesScopeDialogVisible = ref(false)
  const sesScopeDraft = ref<SesVersionScope>('all')
  let sesScopeResolver: ((scope: SesVersionScope | null) => void) | null = null
  const codeViewFormat = ref<CodeViewFormat>('xml')
  const exportingFormat = ref<AsyncExportFormat | null>(null)
  /** 导出对话框中的错误提示：概述一行；导出被阻止时另有逐条明细（每条一行），其他导出错误没有明细。 */
  const exportError = ref('')
  const exportErrorItems = ref<string[]>([])
  /** 出件能力（服务端探测）：htmlToPdf=Vivliostyle 管线 */
  const capabilities = ref<ExportCapabilities>({
    htmlToPdf: false,
  })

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
  let unmounted = false

  function isWaitingForCommittedArchive(): boolean {
    return (parkedArchiveDraft.value || pendingArchiveRead.value) && !committedArchive.value
  }

  function isExportBusy(): boolean {
    return exportingFormat.value !== null || Boolean(sesScopeResolver)
  }

  async function refreshXmlCodeView() {
    const requestId = ++xmlCodeViewRequestId
    if (archiving.value || isWaitingForCommittedArchive()) {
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
    if (!editor.value || archiving.value || isWaitingForCommittedArchive()) return { content: '', error: '' }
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
    archiving.value || isWaitingForCommittedArchive()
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
    // 探测服务端 PDF 出件能力。
    try {
      const resp = await fetch('/api/convert/capabilities')
      if (resp.ok) {
        const data = await resp.json() as ExportCapabilities
        if (!unmounted) capabilities.value = data
      }
    } catch {
      // 忽略：保持默认能力
    }
  })

  onBeforeUnmount(() => {
    unmounted = true
    xmlCodeViewRequestId += 1
    finishSesScopeChoice(null)
  })

  function setExportError(view: ExportErrorView) {
    exportError.value = view.summary
    exportErrorItems.value = view.items
  }

  function clearExportError() {
    setExportError(exportErrorViewOfText(''))
  }

  function handleExport() {
    if (archiving.value) return
    if (isWaitingForCommittedArchive()) {
      ElMessage.warning('正在读取已归档正文，请稍后再导出。')
      return
    }
    if (persistenceOperation.value !== null) {
      ElMessage.warning('文档保存或导入完成后再导出')
      return
    }
    if (settingsDirty.value && !committedArchive.value) {
      ElMessage.warning('文件设置有未保存修改，请先保存或重置')
      openSettingsTab()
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

  async function ensureServerExportSynced(requestedDocumentId: number): Promise<DocumentData | null> {
    if (dirty.value && !committedArchive.value) {
      const saved = await handleSave()
      if (!saved) return null
    }
    await waitForLocalWrites()

    const currentDocument = store.currentDocument
    if (
      documentId.value !== requestedDocumentId
      || currentDocument?.id !== requestedDocumentId
      || documentUnavailable.value
      || (saveConflict.value && !committedArchive.value)
    ) return null
    if (dirty.value && !committedArchive.value) {
      ElMessage.warning('正文仍有未保存修改，请保存后再导出')
      return null
    }
    if (settingsDirty.value && !committedArchive.value) {
      ElMessage.warning('文件设置有未保存修改，请先保存或重置')
      openSettingsTab()
      return null
    }
    return currentDocument
  }

  async function handleExportFormat(format: ExportFormat) {
    if (archiving.value) return
    if (isWaitingForCommittedArchive()) return
    if (!editor.value) return
    if (exportingFormat.value !== null) return
    if (sesScopeResolver) return
    if (persistenceOperation.value !== null) {
      ElMessage.warning('文档保存或导入完成后再导出')
      return
    }
    if (settingsDirty.value && !committedArchive.value) {
      ElMessage.warning('文件设置有未保存修改，请先保存或重置')
      openSettingsTab()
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
        const currentDocument = await ensureServerExportSynced(requestedDocumentId)
        if (!currentDocument) return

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
        const currentDocument = await ensureServerExportSynced(requestedDocumentId)
        if (!currentDocument) return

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
    const formatInfo: Record<CodeViewFormat, { ext: string; mime: string }> = {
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

  return {
    showXmlCode,
    codeViewFormat,
    codeViewError,
    codeViewActionDisabled,
    codeViewContent,
    showExport,
    exportingFormat,
    exportError,
    exportErrorItems,
    capabilities,
    sesScopeDialogVisible,
    sesScopeDraft,
    isExportBusy,
    handleExport,
    handleExportFormat,
    finishSesScopeChoice,
    copyCodeContent,
    downloadCodeContent,
  }
}
