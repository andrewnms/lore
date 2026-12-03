export type Verdict = 'approved' | 'rejected'

export interface Decision {
  id: number
  verdict: Verdict
  reason?: string
  index: number
}

export interface Inbox {
  ids: number[]
  at: number
  done: Decision[]
}

export type InboxAction =
  | { type: 'move'; by: number }
  | { type: 'at'; index: number }
  | { type: 'decide'; verdict: Verdict; reason?: string }
  | { type: 'undo' }
  | { type: 'forget'; id: number }
  | { type: 'load'; ids: number[] }

export interface Step {
  inbox: Inbox
  save: Decision | null
  reopen: Decision | null
}

const clamp = (index: number, length: number) => Math.max(0, Math.min(length - 1, index))

export function startInbox(ids: number[]): Inbox {
  return { ids, at: 0, done: [] }
}

export function step(inbox: Inbox, action: InboxAction): Step {
  const only = (next: Inbox): Step => ({ inbox: next, save: null, reopen: null })
  switch (action.type) {
    case 'move':
      return only({ ...inbox, at: clamp(inbox.at + action.by, inbox.ids.length) })
    case 'at':
      return only({ ...inbox, at: clamp(action.index, inbox.ids.length) })
    case 'decide': {
      const id = inbox.ids[inbox.at]
      if (id === undefined) return only(inbox)
      const ids = inbox.ids.filter((_, i) => i !== inbox.at)
      const decision: Decision = { id, verdict: action.verdict, reason: action.reason?.trim() || undefined, index: inbox.at }
      return { inbox: { ids, at: clamp(inbox.at, ids.length), done: [...inbox.done, decision] }, save: decision, reopen: null }
    }
    case 'undo': {
      const last = inbox.done[inbox.done.length - 1]
      if (!last) return only(inbox)
      const index = Math.min(last.index, inbox.ids.length)
      const ids = [...inbox.ids.slice(0, index), last.id, ...inbox.ids.slice(index)]
      return { inbox: { ids, at: index, done: inbox.done.slice(0, -1) }, save: null, reopen: last }
    }
    case 'forget':
      return only({ ...inbox, done: inbox.done.filter((d) => d.id !== action.id) })
    case 'load': {
      const current = inbox.ids[inbox.at]
      const keep = current === undefined ? -1 : action.ids.indexOf(current)
      return only({ ...inbox, ids: action.ids, at: keep >= 0 ? keep : clamp(inbox.at, action.ids.length) })
    }
  }
}

export type KeyIntent = InboxAction | { type: 'no' } | { type: 'edit' }

export function keyIntent(event: { key: string; metaKey?: boolean; ctrlKey?: boolean; altKey?: boolean }): KeyIntent | null {
  const key = event.key.length === 1 ? event.key.toLowerCase() : event.key
  if (key === 'Enter' && (event.metaKey || event.ctrlKey)) return { type: 'decide', verdict: 'approved' }
  if (event.metaKey || event.ctrlKey || event.altKey) return null
  if (key === 'j' || key === 'ArrowDown' || key === 'ArrowRight') return { type: 'move', by: 1 }
  if (key === 'k' || key === 'ArrowUp' || key === 'ArrowLeft') return { type: 'move', by: -1 }
  if (key === 'x') return { type: 'no' }
  if (key === 'e') return { type: 'edit' }
  if (key === 'u') return { type: 'undo' }
  return null
}
