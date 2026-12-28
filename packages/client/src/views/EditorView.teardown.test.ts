// @vitest-environment happy-dom
import { nextTick } from 'vue'
import { expect, it, vi } from 'vitest'
import * as drafts from '@/mcp-embed/drafts'
import { mount, dispose, core, persistence, get, put, session, doc, edit, landscape } from './embeddedEditor.fixture'

it('recover after abrupt disposal without overwriting a newer server revision', async () => {
  await mount()
  edit('修改')
  persistence.settingsDraft.value!.titleCn = '新标题'
  landscape?.({ table: '未应用' })
  dispose()
  await mount(8)
  expect(document.querySelectorAll('[data-draft-kind]')).toHaveLength(3)
  expect(document.body.textContent).toContain('版本不一致')
  expect(document.querySelector('[data-restore]')).toBeNull()
  expect(core.editor.value!.getText()).not.toContain('修改')
  expect(put).not.toHaveBeenCalled()
})

function flushCard() {
  session.port.dispatchEvent(new MessageEvent('message', { data: { type: 'ses:flush', requestId: 'abc' } }))
}

it('reports storage failure and prevents body or settings writes', async () => {
  vi.stubGlobal('indexedDB', undefined)
  await mount()
  expect(core.editor.value!.isEditable).toBe(false)
  expect(document.body.textContent).toContain('只读')
  expect(await persistence.handleSave()).toBe(false)
  await persistence.handleSettingsSave()
  expect(put).not.toHaveBeenCalled()
})

const warning = () => document.querySelector('.draft-recovery [role="alert"]')?.textContent

it('clears a failed body checkpoint warning after the server saves the edit', async () => {
  await mount()
  vi.spyOn(drafts, 'checkpoint').mockRejectedValueOnce(new Error('write failed'))
  edit('修改')
  await vi.waitFor(() => expect(warning()).toContain('草稿写入失败'))
  expect(await persistence.handleSave()).toBe(true)
  await nextTick()
  expect(warning()).toBeUndefined()
})

it('clears only the recovered draft kind and ignores late checkpoint failures', async () => {
  await mount()
  const checkpoint = vi.spyOn(drafts, 'checkpoint')
  checkpoint.mockRejectedValueOnce(new Error('write failed'))
  landscape({ table: '未保存' })
  await vi.waitFor(() => expect(warning()).toContain('横页表格'))
  edit('修改')
  await vi.waitFor(async () => expect(await drafts.restore(session.ref)).toHaveLength(1))
  expect(warning()).toContain('横页表格')
  let reject!: (error: Error) => void
  checkpoint.mockImplementationOnce(() => new Promise((_, fail) => { reject = fail }))
  landscape({ table: '旧修改' })
  landscape({ table: '新修改' })
  await vi.waitFor(() => expect(warning()).toBeUndefined())
  reject(new Error('stale'))
  await nextTick()
  await nextTick()
  expect(warning()).toBeUndefined()
})

it('recovers only on request, without automatically submitting a recovered draft', async () => {
  await mount()
  edit('本地稿')
  await vi.waitFor(async () => expect(await drafts.restore(session.ref)).toHaveLength(1))
  dispose()
  await mount()
  expect(core.editor.value!.getText()).not.toContain('本地稿')
  document.querySelector<HTMLButtonElement>('[data-restore]')!.click()
  await nextTick()
  expect(core.editor.value!.getText()).toContain('本地稿')
  expect(persistence.dirty.value).toBe(true)
  expect(put).not.toHaveBeenCalled()
  await persistence.handleSave()
  await vi.waitFor(async () => expect(await drafts.restore(session.ref)).toHaveLength(0))
})

it('waits for in-flight save, retains newer edits and never saves settings during teardown', async () => {
  await mount()
  edit('先写')
  let finish!: () => void
  put.mockImplementationOnce(() => new Promise(resolve => { finish = () => resolve({ data: doc(8) }) }))
  const saving = persistence.handleSave()
  await vi.waitFor(() => expect(put).toHaveBeenCalledTimes(1))
  edit('再写')
  persistence.settingsDraft.value!.titleCn = '独立草稿'
  flushCard()
  finish()
  await saving
  await vi.waitFor(() => expect(session.port.postMessage).toHaveBeenCalledWith({
    type: 'ses:flushed', requestId: 'abc', result: 'draft',
  }))
  dispose()
  const stored = await drafts.restore(session.ref)
  expect(stored.map(d => d.kind).sort()).toEqual(['body','settings'])
  expect(JSON.stringify(stored)).toContain('再写')
  expect(put).toHaveBeenCalledTimes(1)
  expect(put.mock.calls[0]![1]).not.toHaveProperty('meta')
})

async function saveSettingsWhileEditing(title: string) {
  await mount()
  const saved = { ...doc(8), title: '已提交', meta: { ...doc(8).meta, titleCn: '已提交' } }
  persistence.settingsDraft.value!.titleCn = saved.title
  let finish!: () => void
  put.mockImplementationOnce(() => new Promise(resolve => { finish = () => resolve({ data: saved }) }))
  const saving = persistence.handleSettingsSave()
  await vi.waitFor(() => expect(put).toHaveBeenCalledTimes(1))
  persistence.settingsDraft.value!.titleCn = title
  finish()
  await saving
  expect(persistence.settingsDraft.value!.titleCn).toBe(title)
  expect(persistence.settingsDirty.value).toBe(true)
  return saved
}

it.each(['稍后输入', doc(7).meta.titleCn])('retains settings changed to "%s" while saving', async title => {
  await saveSettingsWhileEditing(title)
  await vi.waitFor(async () => expect(await drafts.restore(session.ref)).toMatchObject([
    { kind: 'settings', baseRevision: 8, payload: { titleCn: title } },
  ]))
  flushCard()
  await vi.waitFor(() => expect(session.port.postMessage).toHaveBeenCalledWith({
    type: 'ses:flushed', requestId: 'abc', result: 'draft',
  }))
  expect(put).toHaveBeenCalledTimes(1)
})

it('recovers settings reverted to the old baseline even without a teardown notification', async () => {
  const original = doc(7).meta.titleCn
  const saved = await saveSettingsWhileEditing(original)
  dispose()
  get.mockResolvedValueOnce({ data: saved })
  await mount(saved.revision)
  expect(persistence.settingsDraft.value!.titleCn).toBe(saved.title)
  const recover = document.querySelector<HTMLButtonElement>('[data-draft-kind="settings"] [data-restore]')
  expect(recover).not.toBeNull()
  recover!.click()
  await nextTick()
  expect(persistence.settingsDraft.value!.titleCn).toBe(original)
  expect(persistence.settingsDirty.value).toBe(true)
  expect(put).toHaveBeenCalledTimes(1)
})
