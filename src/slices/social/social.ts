import { platform } from '../../platform'
import { askJson } from '../../core/ai'
import { addDraft, assertApproved, listDrafts, markFailed, markScheduled, markSent, type Draft } from '../../core/drafts'
import { addEvent } from '../../core/events'
import { trackedLink } from '../../core/links'
import { isRecord, readList, readString } from '../../core/read'
import { SECRET_NAMES } from '../../core/secrets'
import { askBuffer, createPostInput, CREATE_POST_MUTATION, findChannels, POST_QUERY, postStats, readCreatePost, readPost, type BufferChannel } from './buffer'
import { fitProblem, PLACE_IDS, PLACES, placeOf, type PlaceId } from './places'
import { dayKey, moveToDay, spread } from './week'

export const SLICE = 'social'
export const SHOWN = ['approved', 'scheduled', 'sent', 'failed'] as const

export interface Post {
  draft: Draft
  at: Date | null
}

type Row = Record<string, unknown>

export async function loadPosts(brandId: number): Promise<Post[]> {
  const plans = await platform().sql.select<Row>('SELECT draft_id, at FROM social_plan WHERE brand_id = ?', [brandId])
  const planned = new Map(plans.map((row) => [Number(row.draft_id), String(row.at)]))
  const drafts = (await listDrafts({ brandId, kind: 'post' })).filter((d) => (SHOWN as readonly string[]).includes(d.status))
  return drafts
    .map((draft) => {
      const when = draft.status === 'sent' ? (draft.sentAt ?? draft.scheduledFor) : (planned.get(draft.id) ?? draft.scheduledFor)
      return { draft, at: when ? new Date(when) : null }
    })
    .sort((a, b) => (a.at?.getTime() ?? 0) - (b.at?.getTime() ?? 0))
}

async function setPlan(brandId: number, draftId: number, at: Date) {
  await platform().sql.execute(
    'INSERT INTO social_plan (draft_id, brand_id, at) VALUES (?, ?, ?) ON CONFLICT(draft_id) DO UPDATE SET at = excluded.at',
    [draftId, brandId, at.toISOString()],
  )
}

export async function planApproved(brandId: number, now: Date): Promise<number> {
  const posts = await loadPosts(brandId)
  const waiting = posts.filter((p) => p.draft.status === 'approved' && !p.at).sort((a, b) => a.draft.id - b.draft.id)
  if (!waiting.length) return 0
  const taken = new Map<string, number>()
  for (const post of posts) if (post.at) taken.set(dayKey(post.at), (taken.get(dayKey(post.at)) ?? 0) + 1)
  const times = spread(waiting.length, taken, now)
  for (const [i, post] of waiting.entries()) await setPlan(brandId, post.draft.id, times[i])
  return waiting.length
}

export const canMove = (post: Post) => post.draft.status === 'approved' || post.draft.status === 'failed'

export function stayNote(post: Post): string {
  const time = post.at ? ` at ${post.at.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}` : ''
  return `Buffer will post it${time} by itself. To change the day, change it in Buffer`
}

export function whyItStays(post: Post): string {
  if (post.draft.status === 'sent') return 'This post is already out, so it stays on its day'
  return `This post is already with Buffer, so it stays on its day. ${stayNote(post)}`
}

export async function movePost(post: Post, day: Date, now: Date): Promise<void> {
  if (!canMove(post)) throw new Error(whyItStays(post))
  await setPlan(post.draft.brandId, post.draft.id, moveToDay(post.at ?? now, day, now))
}

const LINK = /https?:\/\/[^\s<>"'()]+[^\s<>"'().,!?;:]/g

export async function swapLinks(text: string, swap: (url: string) => Promise<string>): Promise<string> {
  const urls = [...new Set(text.match(LINK) ?? [])]
  let out = text
  for (const url of urls) {
    const tagged = await swap(url)
    out = out.split(url).join(tagged)
  }
  return out
}

export function trackLinks(draft: Draft, text: string, place: PlaceId | null): Promise<string> {
  return swapLinks(text, (url) => trackedLink(draft.brandId, draft.id, url, { source: place ?? draft.channel ?? 'social', medium: 'social', campaign: 'calendar' }))
}

export const bufferToken = () => platform().secrets.get(SECRET_NAMES.buffer)

export interface SendResult {
  scheduled: number
  failed: { draftId: number; reason: string }[]
}

const videoUrl = (draft: Draft) => {
  const payload = isRecord(draft.payload) ? draft.payload : {}
  const url = readString(payload.videoUrl)
  return url && /^https?:\/\//.test(url) ? url : null
}

async function sendOne(post: Post, token: string, channels: BufferChannel[], now: Date): Promise<string | null> {
  const draft = await assertApproved(post.draft.id)
  const place = placeOf(draft.channel)
  if (!place) return `Lore does not know where "${draft.channel ?? 'nowhere'}" is`
  const info = PLACES[place]
  if (!info.buffer) return `Buffer can't post to ${info.label}. Post this one by hand`
  const channel = channels.find((c) => c.service === info.buffer && c.usable)
  if (!channel) return `Your Buffer has no ${info.label} account. Add one in Buffer`
  const video = videoUrl(draft)
  if (info.video && !video) return `${info.label} needs a video, and this post has none`
  const text = await trackLinks(draft, draft.body, place)
  const soon = new Date(now.getTime() + 10 * 60_000)
  const due = post.at && post.at > soon ? post.at : soon
  const answer = await askBuffer(token, CREATE_POST_MUTATION, { input: createPostInput({ channel, place, text, title: draft.title, dueAt: due.toISOString(), videoUrl: video }) })
  if (!answer.ok) return answer.error
  const created = readCreatePost(answer.value)
  if (!created.ok) return created.error
  await markScheduled(draft.id, created.value.dueAt ?? due.toISOString(), created.value.id)
  return null
}

export async function sendPosts(posts: Post[], token: string, now: Date, onStep: (done: number, total: number) => void): Promise<SendResult> {
  const ready = posts.filter((p) => canMove(p) && p.at)
  const result: SendResult = { scheduled: 0, failed: [] }
  if (!ready.length) return result
  const channels = await findChannels(token)
  for (const [i, post] of ready.entries()) {
    onStep(i, ready.length)
    let reason: string | null
    try {
      reason = channels.ok ? await sendOne(post, token, channels.value, now) : channels.error
    } catch (error) {
      reason = error instanceof Error ? error.message : String(error)
    }
    if (reason) {
      await markFailed(post.draft.id, reason).catch(() => undefined)
      result.failed.push({ draftId: post.draft.id, reason })
    } else result.scheduled++
  }
  onStep(ready.length, ready.length)
  return result
}

export async function refreshPosts(brandId: number, token: string): Promise<number> {
  const rows = await platform().sql.select<Row>(
    `SELECT d.id, d.status, d.external_id, p.stats_at FROM drafts d JOIN social_plan p ON p.draft_id = d.id
     WHERE d.brand_id = ? AND d.status IN ('scheduled', 'sent') AND d.external_id IS NOT NULL`,
    [brandId],
  )
  let changed = 0
  for (const row of rows) {
    const draftId = Number(row.id)
    const answer = await askBuffer(token, POST_QUERY, { input: { id: String(row.external_id) } })
    if (!answer.ok) continue
    const post = readPost(answer.value)
    if (!post) continue
    if (row.status === 'scheduled' && post.status === 'sent') {
      await markSent(draftId, post.id)
      changed++
    }
    if (row.status === 'scheduled' && post.status === 'error') {
      await markFailed(draftId, post.error ?? 'Buffer could not post it')
      changed++
    }
    const stats = postStats(post)
    if (post.metricsUpdatedAt && post.metricsUpdatedAt !== row.stats_at && Object.keys(stats).length) {
      await addEvent(brandId, 'post_stats', { draftId, ...stats })
      await platform().sql.execute('UPDATE social_plan SET stats_at = ? WHERE draft_id = ?', [post.metricsUpdatedAt, draftId])
      changed++
    }
  }
  return changed
}

export function composeUrl(place: PlaceId, text: string): string | null {
  if (place === 'x') return `https://x.com/intent/post?text=${encodeURIComponent(text)}`
  if (place === 'linkedin') return `https://www.linkedin.com/feed/?shareActive=true&text=${encodeURIComponent(text)}`
  return null
}

export async function openByHand(post: Post): Promise<void> {
  const draft = await assertApproved(post.draft.id)
  const place = placeOf(draft.channel)
  const url = place && composeUrl(place, await trackLinks(draft, draft.body, place))
  if (!url) throw new Error('Lore can only open X and LinkedIn by hand')
  await platform().openUrl(url)
}

export const postedByHand = (post: Post) => markSent(post.draft.id)

export interface Speaker {
  id: number
  name: string
  role: string
  notes: string
  places: PlaceId[]
}

export const MAX_SPEAKERS = 5

export async function listSpeakers(brandId: number): Promise<Speaker[]> {
  const rows = await platform().sql.select<Row>('SELECT * FROM social_speakers WHERE brand_id = ? ORDER BY id', [brandId])
  return rows.map((row) => ({
    id: Number(row.id),
    name: String(row.name),
    role: String(row.role ?? ''),
    notes: String(row.notes ?? ''),
    places: String(row.places ?? '')
      .split(',')
      .map(placeOf)
      .filter((p): p is PlaceId => p !== null),
  }))
}

export async function addSpeaker(brandId: number, speaker: Omit<Speaker, 'id'>): Promise<number> {
  const name = speaker.name.trim()
  if (!name) throw new Error('A speaker needs a name')
  if ((await listSpeakers(brandId)).length >= MAX_SPEAKERS) throw new Error('Five speakers is the most: the founder and four teammates')
  const { lastInsertId } = await platform().sql.execute('INSERT INTO social_speakers (brand_id, name, role, notes, places) VALUES (?, ?, ?, ?, ?)', [
    brandId,
    name,
    speaker.role.trim(),
    speaker.notes.trim(),
    speaker.places.join(','),
  ])
  return Number(lastInsertId)
}

export async function removeSpeaker(id: number): Promise<void> {
  await platform().sql.execute('DELETE FROM social_speakers WHERE id = ?', [id])
}

export const BRAND_SPEAKER: Speaker = { id: 0, name: 'The brand', role: 'the brand itself', notes: '', places: ['x', 'linkedin', 'threads'] }

export interface FanoutPost {
  speaker: string
  place: PlaceId
  title: string | null
  body: string
}

export const FANOUT_SCHEMA = {
  type: 'object',
  properties: {
    posts: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          speaker: { type: 'string' },
          place: { type: 'string', enum: PLACE_IDS },
          title: { type: 'string' },
          body: { type: 'string' },
        },
        required: ['speaker', 'place', 'body'],
      },
    },
  },
  required: ['posts'],
}

export function fanoutPairs(speakers: Speaker[]): { speaker: Speaker; place: PlaceId }[] {
  return speakers.flatMap((speaker) => speaker.places.map((place) => ({ speaker, place })))
}

export function fanoutPrompt(source: string, speakers: Speaker[]): string {
  const lines = speakers.map((s) => {
    const places = s.places.map((p) => `  - ${p}: ${PLACES[p].habit}`).join('\n')
    return `Speaker "${s.name}"${s.role ? `, ${s.role}` : ''}.${s.notes ? ` How they talk: ${s.notes}` : ''}\n${places}`
  })
  return [
    'Turn this one post or launch note into one new post for each speaker and each place listed under them.',
    'Write each one as that speaker, in their own words, and fit the habits and the letter limit of the place. Keep every fact and link from the source; never add claims it does not make.',
    'Give a title only where the place asks for one (youtube, reddit). Use the exact speaker names and place ids below.',
    `\nThe source:\n"""\n${source.trim()}\n"""`,
    `\nThe speakers and their places:\n${lines.join('\n\n')}`,
  ].join('\n')
}

export function readFanout(value: unknown, speakers: Speaker[]): FanoutPost[] | null {
  if (!isRecord(value)) return null
  const wanted = new Set(fanoutPairs(speakers).map((p) => `${p.speaker.name}|${p.place}`))
  const seen = new Set<string>()
  const posts = readList(value.posts, (entry) => {
    if (!isRecord(entry)) return null
    const speaker = readString(entry.speaker, 200)
    const place = placeOf(readString(entry.place, 40))
    const body = readString(entry.body, 50_000)
    if (!speaker || !place || !body) return null
    const key = `${speaker}|${place}`
    if (!wanted.has(key) || seen.has(key)) return null
    const post = { speaker, place, title: PLACES[place].titleLimit ? readString(entry.title, 1000) : null, body }
    if (fitProblem(place, post)) return null
    seen.add(key)
    return post
  })
  return posts.length ? posts : null
}

export async function fanOut(brandId: number, source: { text: string; fromDraftId: number | null }, speakers: Speaker[]): Promise<{ ids: number[]; asked: number; error: string | null }> {
  const asked = fanoutPairs(speakers).length
  const answer = await askJson({
    brandId,
    slice: SLICE,
    task: 'social.fanout',
    prompt: fanoutPrompt(source.text, speakers),
    schema: FANOUT_SCHEMA,
    read: (value) => readFanout(value, speakers),
    timeoutMs: 240_000,
  })
  if (!answer.value) return { ids: [], asked, error: answer.error ?? 'Lore could not write the posts' }
  const ids: number[] = []
  for (const post of answer.value) {
    ids.push(
      await addDraft({
        brandId,
        slice: SLICE,
        kind: 'post',
        channel: post.place,
        speaker: post.speaker === BRAND_SPEAKER.name ? null : post.speaker,
        title: post.title,
        body: post.body,
        payload: { why: source.fromDraftId ? `Turned from post ${source.fromDraftId} for ${post.speaker}` : `Turned from a launch note for ${post.speaker}`, fromDraftId: source.fromDraftId },
      }),
    )
  }
  return { ids, asked, error: null }
}
