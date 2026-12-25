export type ViewState = {
  mode: 'waiting' | 'link' | 'connecting' | 'editor' | 'preview' | 'error' | 'disposed'
  attempt: number
  visible: boolean
}
export type ViewEvent =
  | { type: 'link' | 'connect' | 'error' | 'dispose' }
  | { type: 'preview' | 'ready'; attempt: number }
  | { type: 'visibility'; visible: boolean }

export const initialState: ViewState = { mode: 'waiting', attempt: 0, visible: true }

export function transition(state: ViewState, event: ViewEvent): ViewState {
  if (state.mode === 'disposed') return state
  if ('attempt' in event && event.attempt !== state.attempt) return state
  switch (event.type) {
    case 'visibility': return { ...state, visible: event.visible }
    case 'ready': return state.mode === 'connecting' ? { ...state, mode: 'editor' } : state
    case 'preview':
      if (state.mode !== 'connecting' && state.mode !== 'link') return state
      return { ...state, mode: 'preview', attempt: state.attempt + 1 }
    default:
      return { ...state, attempt: state.attempt + 1, mode:
        event.type === 'dispose' ? 'disposed' : event.type === 'connect' ? 'connecting' : event.type }
  }
}
