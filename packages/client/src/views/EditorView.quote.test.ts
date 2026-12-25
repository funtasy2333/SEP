// @vitest-environment happy-dom
import { expect, it, vi } from 'vitest'
import { mount, core, persistence, put, session, doc, edit } from './embeddedEditor.fixture'

async function select() {
  const editor = core.editor.value!
  editor.state.doc.descendants((node, pos) => {
    if (node.isText && node.text?.includes('原文')) {
      editor.commands.setTextSelection({ from: pos, to: pos + 2 })
    }
  })
  await vi.waitFor(() => expect(document.querySelector('[data-quote]')).toBeTruthy())
  return document.querySelector<HTMLButtonElement>('[data-quote]')!
}

const quotes = () => session.port.postMessage.mock.calls.map(([data]) => data).filter(d => d.type === 'ses:quote')

it.each([false, true])('waits for the real revision and cancels on intervening edits (%s)', async change => {
  await mount()
  persistence.settingsDraft.value!.titleCn = '不提交设置'
  edit('新增')
  let finish!: () => void
  put.mockImplementationOnce((_id, payload) => new Promise(resolve => {
    finish = () => resolve({ data: { ...doc(8), content: payload.content } })
  }))
  const btn = await select()
  expect(quotes()).toEqual([])
  btn.click()
  await vi.waitFor(() => expect(put).toHaveBeenCalledTimes(1))
  expect(quotes()).toEqual([])
  expect(put.mock.calls[0][1]).not.toHaveProperty('meta')
  if (change) edit('再次输入')
  finish()
  await vi.waitFor(() => expect(document.querySelector('[data-quote-busy]')).toBeNull())
  if (change) {
    expect(quotes()).toEqual([])
    expect(persistence.dirty.value).toBe(true)
  } else {
    await vi.waitFor(() => expect(quotes()).toMatchObject([{quote:{
      documentId: 17, uid: 'stable', revision: 8, selectedText: '新增', anchor: { container: 'foreword' },
    }}]))
  }
  expect(persistence.settingsDirty.value).toBe(true)
})

it.each(['conflict','offline','landscape'])('does not quote or lose the draft on %s', async reason => {
  await mount()
  edit('新增')
  if (reason === 'landscape') vi.spyOn(core, 'hasUnappliedLandscapeEdits').mockReturnValue(true)
  else put.mockRejectedValueOnce(reason === 'conflict' ? { response: { status: 409 } } : new Error())
  const btn = await select()
  btn.click()
  await vi.waitFor(() => expect(document.querySelector('[data-quote-error]')).toBeTruthy())
  expect(quotes()).toEqual([])
  expect(persistence.dirty.value).toBe(true)
  if (reason === 'landscape') expect(put).not.toHaveBeenCalled()
})

it('opens a context menu for the selection without sending, and quotes saved text without PUT', async () => {
  await mount()
  const btn = await select()
  const e = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 20, clientY: 40 })
  core.editor.value!.view.dom.dispatchEvent(e)
  expect(e.defaultPrevented).toBe(true)
  expect(quotes()).toEqual([])
  btn.click()
  await vi.waitFor(() => expect(quotes()).toHaveLength(1))
  expect(put).not.toHaveBeenCalled()
})

it('does not quote text missing from the acknowledged snapshot', async () => {
  await mount()
  edit('本地')
  const btn = await select()
  put.mockResolvedValueOnce({ data: doc(8) })
  btn.click()
  await vi.waitFor(() => expect(document.querySelector('[data-quote-error]')).toBeTruthy())
  expect(quotes()).toEqual([])
})
