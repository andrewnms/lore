import { addDraft } from '../../core/drafts'
import { askMore, SAMPLES, SLICE, WEEK, type Post } from './ai'

export interface Made {
  draftId: number
  post: Post
}

export type WeekState =
  | { phase: 'pick' }
  | { phase: 'sampling'; ideas: string[]; rejected: Post[] }
  | { phase: 'samples'; ideas: string[]; rejected: Post[]; samples: Post[] }
  | { phase: 'making'; ideas: string[]; samples: Post[]; made: Made[] }
  | { phase: 'stopped'; ideas: string[]; samples: Post[]; made: Made[] }
  | { phase: 'done'; made: Made[] }
  | { phase: 'error'; error: string; retry: WeekState }

export type WeekAction =
  | { type: 'start'; ideas: string[] }
  | { type: 'samples'; samples: Post[] }
  | { type: 'again' }
  | { type: 'approve' }
  | { type: 'made'; made: Made[] }
  | { type: 'finish' }
  | { type: 'stop' }
  | { type: 'resume' }
  | { type: 'fail'; error: string }
  | { type: 'retry' }
  | { type: 'reset' }

export function week(state: WeekState, action: WeekAction): WeekState {
  switch (action.type) {
    case 'start':
      return state.phase === 'pick' && action.ideas.length ? { phase: 'sampling', ideas: action.ideas, rejected: [] } : state
    case 'samples':
      return state.phase === 'sampling' && action.samples.length ? { ...state, phase: 'samples', samples: action.samples.slice(0, SAMPLES) } : state
    case 'again':
      return state.phase === 'samples' ? { phase: 'sampling', ideas: state.ideas, rejected: [...state.rejected, ...state.samples] } : state
    case 'approve':
      return state.phase === 'samples' ? { phase: 'making', ideas: state.ideas, samples: state.samples, made: [] } : state
    case 'made':
      return state.phase === 'making' ? { ...state, made: action.made } : state
    case 'finish':
      return state.phase === 'making' ? { phase: 'done', made: state.made } : state
    case 'stop':
      if (state.phase === 'sampling') return { phase: 'pick' }
      return state.phase === 'making' ? { ...state, phase: 'stopped' } : state
    case 'resume':
      return state.phase === 'stopped' ? { ...state, phase: 'making' } : state
    case 'fail':
      return state.phase === 'sampling' || state.phase === 'making' ? { phase: 'error', error: action.error, retry: state } : state
    case 'retry':
      return state.phase === 'error' ? state.retry : state
    case 'reset':
      return { phase: 'pick' }
  }
}

async function save(brandId: number, post: Post, sample: boolean): Promise<Made> {
  const draftId = await addDraft({
    brandId,
    slice: SLICE,
    kind: 'post',
    channel: post.channel,
    speaker: post.channel === 'linkedin' ? 'Founder' : null,
    title: post.title,
    body: post.body,
    payload: { fromIdea: post.idea, why: post.why, sample },
  })
  return { draftId, post }
}

export interface RestRun {
  signal: AbortSignal
  onMade: (made: Made[]) => void
  batch?: number
}

export async function makeRest(brandId: number, state: WeekState, run: RestRun): Promise<{ made: Made[]; error: string | null; stopped: boolean }> {
  if (state.phase !== 'making') throw new Error('The three samples must look right before Lore makes the rest')
  let made = state.made
  if (!made.length) {
    made = []
    for (const sample of state.samples) made.push(await save(brandId, sample, true))
    run.onMade(made)
  }
  while (made.length < WEEK) {
    if (run.signal.aborted) return { made, error: null, stopped: true }
    const count = Math.min(run.batch ?? 2, WEEK - made.length)
    const answer = await askMore(brandId, state.ideas, state.samples, made.map((m) => m.post), count, run.signal)
    if (run.signal.aborted) return { made, error: null, stopped: true }
    if (!answer.value) return { made, error: answer.error ?? 'Lore gave no posts', stopped: false }
    const next = [...made]
    for (const post of answer.value.slice(0, WEEK - made.length)) next.push(await save(brandId, post, false))
    made = next
    run.onMade(made)
  }
  return { made, error: null, stopped: false }
}
