import { expect, it } from 'vitest'
import { initialState, transition } from './state'

it('only accepts ready on the active handshake and never times out a live editor', () => {
  const first = transition(initialState, { type: 'connect' })
  const preview = transition(first, { type: 'preview', attempt: first.attempt })
  expect(preview.mode).toBe('preview')
  expect(transition(preview, { type: 'ready', attempt: first.attempt })).toBe(preview)
  const retry = transition(preview, { type: 'connect' })
  expect(transition(retry, { type: 'ready', attempt: first.attempt })).toBe(retry)
  const editor = transition(retry, { type: 'ready', attempt: retry.attempt })
  expect(editor.mode).toBe('editor')
  expect(transition(editor, { type: 'preview', attempt: retry.attempt })).toBe(editor)
  const disposed = transition(editor, { type: 'dispose' })
  expect(transition(disposed, { type: 'connect' })).toBe(disposed)
})
