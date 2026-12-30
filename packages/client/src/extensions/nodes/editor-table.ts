import type { CellTextAlign, CellVerticalAlign } from '@ses/shared'
import { Table, type TableOptions } from '@tiptap/extension-table'
import type { Node as PMNode } from '@tiptap/pm/model'
import { NodeSelection, Plugin, PluginKey } from '@tiptap/pm/state'
import type { EditorState } from '@tiptap/pm/state'
import { TableMap, columnResizingPluginKey, isInTable, selectedRect } from '@tiptap/pm/tables'
import type { EditorView } from '@tiptap/pm/view'
import {
  LANDSCAPE_TARGET_WIDTH_PX,
  MIN_COL_WIDTH_PX,
  PORTRAIT_TARGET_WIDTH_PX,
  buildColwidthTransaction,
  isEffectiveLandscapeStdTable,
} from '../../utils/landscapeTable'
import {
  buildTableCellAlignmentTransaction,
  buildToggleTableCellAlignmentTransaction,
} from '../../utils/tableCellAlignment'
import {
  computeAdjacentColumnResize,
  measureTableDomColumnWidths,
  resolveInitialResizeWidths,
} from '../../utils/tableColumnResize'

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    editorTable: {
      setCellTextAlign: (value: CellTextAlign | null) => ReturnType
      toggleCellTextAlign: (value: CellTextAlign) => ReturnType
      setCellVerticalAlign: (value: CellVerticalAlign | null) => ReturnType
      toggleCellVerticalAlign: (value: CellVerticalAlign) => ReturnType
    }
  }
}

export interface EditorTableOptions extends TableOptions {
  forceLandscapeTargetWidth: boolean
}

function standardTableRange(state: EditorState): { from: number; to: number } | null {
  const { selection } = state
  if (selection instanceof NodeSelection && selection.node.type.name === 'stdTable') return { from: selection.from, to: selection.to }
  const $pos = selection.$anchor
  let gridDepth = selection instanceof NodeSelection && selection.node.type.name === 'table' ? $pos.depth + 1 : -1
  for (let depth = $pos.depth; depth > 0; depth--) {
    const name = $pos.node(depth).type.name
    if (name === 'table') {
      if (gridDepth !== -1) return null // A nested bare grid belongs to itself.
      gridDepth = depth
    }
    if (name === 'stdTable') {
      if (gridDepth !== -1 && gridDepth !== depth + 1) return null
      return { from: $pos.before(depth), to: $pos.after(depth) }
    }
  }
  return null
}

function isInScaledTable(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest('.tableWrapper[data-landscape-scale]') !== null
}

function isNearRightOuterBorder(event: MouseEvent, handleTolerancePx = 8): boolean {
  const targetCell = event.target instanceof Element ? event.target.closest('td, th') : null
  if (!targetCell) return false
  const tableEl = targetCell.closest('table')
  if (!tableEl) return false
  const cellRight = targetCell.getBoundingClientRect().right
  const tableRight = tableEl.getBoundingClientRect().right
  return Math.abs(cellRight - tableRight) <= 2 && Math.abs(event.clientX - cellRight) <= handleTolerancePx
}

function findTableContextForHandle(doc: PMNode, cellPos: number): {
  tableNode: PMNode
  tablePos: number
  stdTablePos?: number
  stdTableNode?: PMNode
  leftColIndex: number
  colCount: number
} | null {
  if (cellPos < 0 || cellPos >= doc.content.size) return null
  const $cell = doc.resolve(cellPos)
  let tableNode: PMNode | undefined
  let tablePos: number | undefined
  let stdTableNode: PMNode | undefined
  let stdTablePos: number | undefined
  for (let depth = $cell.depth; depth > 0; depth -= 1) {
    const node = $cell.node(depth)
    if (!tableNode && node.type.name === 'table') {
      tableNode = node
      tablePos = $cell.before(depth)
    } else if (tableNode && node.type.name === 'stdTable') {
      stdTableNode = node
      stdTablePos = $cell.before(depth)
      break
    }
  }
  if (!tableNode || tablePos === undefined) return null
  let map: TableMap
  try {
    map = TableMap.get(tableNode)
  } catch {
    return null
  }
  const offset = cellPos - (tablePos + 1)
  if (offset < 0 || offset >= tableNode.content.size) return null
  let rect
  try {
    rect = map.findCell(offset)
  } catch {
    return null
  }
  return {
    tableNode,
    tablePos,
    ...(stdTablePos !== undefined && stdTableNode ? { stdTablePos, stdTableNode } : {}),
    leftColIndex: rect.right - 1,
    colCount: map.width,
  }
}

function resolveTableDomElement(view: EditorView, tablePos: number): HTMLTableElement | null {
  const dom = view.nodeDOM(tablePos)
  if (!dom || !(dom instanceof Element)) return null
  if (dom.tagName === 'TABLE') return dom as HTMLTableElement
  return dom.querySelector('table')
}

function applyLiveDomColumnWidths(tableEl: HTMLTableElement | null, widths: readonly number[]): void {
  if (!tableEl) return
  const cols = Array.from(tableEl.querySelectorAll<HTMLTableColElement>(':scope > colgroup > col'))
  if (cols.length === widths.length) {
    widths.forEach((w, idx) => {
      cols[idx]!.style.width = `${w}px`
      cols[idx]!.style.minWidth = ''
    })
  }
  const sum = widths.reduce((a, b) => a + b, 0)
  tableEl.style.width = `${sum}px`
  tableEl.style.minWidth = ''
}

const editorTableResizeCleanupKey = new PluginKey('editorTableResizeCleanup')

/** Deleting the grid alone makes the schema recreate a required table inside stdTable. */
export const EditorTable = Table.extend<EditorTableOptions>({
  addOptions() {
    return {
      ...this.parent!(),
      forceLandscapeTargetWidth: false,
    }
  },

  addProseMirrorPlugins() {
    const plugins = this.parent!()
    const resize = plugins.find(plugin => plugin.spec.key === columnResizingPluginKey)
    const events = resize?.props.handleDOMEvents
    if (!resize || !events) return plugins

    let activeDragCleanup: (() => void) | null = null
    const cleanupPlugin = new Plugin({
      key: editorTableResizeCleanupKey,
      view: () => ({
        destroy: () => {
          activeDragCleanup?.()
          activeDragCleanup = null
        },
      }),
    })

    // Keep normal ProseMirror mouse handling available for selection inside scaled previews.
    const { mousemove, mouseleave } = events
    const clearHandle = (view: EditorView) => {
      const current = columnResizingPluginKey.getState(view.state)?.activeHandle ?? -1
      if (current >= 0) {
        view.dispatch(view.state.tr.setMeta(columnResizingPluginKey, { setHandle: -1 }))
      }
    }

    events.mousemove = (view, event) => {
      if (isInScaledTable(event.target) || isNearRightOuterBorder(event)) {
        mouseleave?.call(resize, view, event)
        clearHandle(view)
        return false
      }
      const result = mousemove?.call(resize, view, event) ?? false
      const nextHandle = columnResizingPluginKey.getState(view.state)?.activeHandle ?? -1
      if (nextHandle >= 0) {
        const ctx = findTableContextForHandle(view.state.doc, nextHandle)
        if (!ctx || ctx.leftColIndex < 0 || ctx.leftColIndex >= ctx.colCount - 1) {
          clearHandle(view)
        }
      }
      return result
    }

    events.mousedown = (view, event) => {
      if (!view.editable || event.button !== 0) return false
      const activeHandle = columnResizingPluginKey.getState(view.state)?.activeHandle ?? -1
      // The preview may have scaled since the last mousemove activated this handle.
      if (isInScaledTable(event.target) || (activeHandle >= 0 && isInScaledTable(view.nodeDOM(activeHandle)))) {
        mouseleave?.call(resize, view, event)
        clearHandle(view)
        return false
      }
      if (activeHandle < 0) return false
      if (isNearRightOuterBorder(event)) {
        clearHandle(view)
        event.preventDefault()
        return true
      }

      const ctx = findTableContextForHandle(view.state.doc, activeHandle)
      if (!ctx || ctx.leftColIndex < 0 || ctx.leftColIndex >= ctx.colCount - 1) {
        clearHandle(view)
        event.preventDefault()
        return true
      }

      const isLandscape = this.options.forceLandscapeTargetWidth
        || (ctx.stdTablePos !== undefined && isEffectiveLandscapeStdTable(view.state.doc, ctx.stdTablePos))
      const targetWidthPx = isLandscape ? LANDSCAPE_TARGET_WIDTH_PX : PORTRAIT_TARGET_WIDTH_PX
      const minColWidth = typeof this.options.cellMinWidth === 'number' && this.options.cellMinWidth > 0
        ? this.options.cellMinWidth
        : MIN_COL_WIDTH_PX

      const tableEl = resolveTableDomElement(view, ctx.tablePos)
      const domWidths = measureTableDomColumnWidths(tableEl, ctx.colCount)
      const baseWidths = resolveInitialResizeWidths({
        tableNode: ctx.tableNode,
        stdTableNode: ctx.stdTableNode,
        targetWidthPx,
        domWidths,
        preferredMinPx: minColWidth,
      })
      if (baseWidths.length !== ctx.colCount) return false

      const win = view.dom.ownerDocument.defaultView ?? window
      const startX = event.clientX
      let lastWidths = [...baseWidths]

      activeDragCleanup?.()
      event.preventDefault()
      view.dispatch(
        view.state.tr.setMeta(columnResizingPluginKey, {
          setDragging: { startX, startWidth: baseWidths[ctx.leftColIndex]! },
        }),
      )

      const onMouseMove = (moveEvent: MouseEvent) => {
        if (!moveEvent.buttons && moveEvent.which === 0) {
          onMouseUp()
          return
        }
        lastWidths = computeAdjacentColumnResize(
          baseWidths,
          ctx.leftColIndex,
          moveEvent.clientX - startX,
          targetWidthPx,
          minColWidth,
        )
        applyLiveDomColumnWidths(resolveTableDomElement(view, ctx.tablePos), lastWidths)
      }

      const cleanup = () => {
        win.removeEventListener('mousemove', onMouseMove)
        win.removeEventListener('mouseup', onMouseUp)
        if (activeDragCleanup === cleanup) activeDragCleanup = null
      }

      const onMouseUp = () => {
        cleanup()
        const tr = buildColwidthTransaction(view.state, lastWidths, { tablePos: ctx.tablePos }) ?? view.state.tr
        tr.setMeta(columnResizingPluginKey, { setDragging: null })
        view.dispatch(tr)
      }

      activeDragCleanup = cleanup
      win.addEventListener('mousemove', onMouseMove)
      win.addEventListener('mouseup', onMouseUp)
      return true
    }

    return [...plugins, cleanupPlugin]
  },

  addCommands() {
    const base = this.parent!()
    return {
      ...base,
      deleteTable: () => props => {
        const range = standardTableRange(props.state)
        if (!range) return base.deleteTable!()(props)
        if (props.dispatch) props.tr.delete(range.from, range.to).scrollIntoView()
        return true
      },
      deleteRow: () => props => {
        if (standardTableRange(props.state) && isInTable(props.state)) {
          const rect = selectedRect(props.state)
          if (rect.bottom - rect.top === rect.map.height) return props.commands.deleteTable()
        }
        return base.deleteRow!()(props)
      },
      deleteColumn: () => props => {
        if (standardTableRange(props.state) && isInTable(props.state)) {
          const rect = selectedRect(props.state)
          if (rect.right - rect.left === rect.map.width) return props.commands.deleteTable()
        }
        return base.deleteColumn!()(props)
      },
      setCellTextAlign: value => props => {
        if (!props.editor.isEditable) return false
        const tr = buildTableCellAlignmentTransaction(props.state, 'textAlign', value)
        if (!tr) return false
        if (props.dispatch) props.dispatch(tr)
        return true
      },
      toggleCellTextAlign: value => props => {
        if (!props.editor.isEditable) return false
        const tr = buildToggleTableCellAlignmentTransaction(props.state, 'textAlign', value)
        if (!tr) return false
        if (props.dispatch) props.dispatch(tr)
        return true
      },
      setCellVerticalAlign: value => props => {
        if (!props.editor.isEditable) return false
        const tr = buildTableCellAlignmentTransaction(props.state, 'verticalAlign', value)
        if (!tr) return false
        if (props.dispatch) props.dispatch(tr)
        return true
      },
      toggleCellVerticalAlign: value => props => {
        if (!props.editor.isEditable) return false
        const tr = buildToggleTableCellAlignmentTransaction(props.state, 'verticalAlign', value)
        if (!tr) return false
        if (props.dispatch) props.dispatch(tr)
        return true
      },
    }
  },
})
