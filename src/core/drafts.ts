import { platform } from '../platform'
import { DRAFT_KINDS, DRAFT_STATUSES, whereSql } from './db'
import { lineDiff, type LinePair } from './diff'
import { COPY_DIFFS_HEADING, readLore, writeLoreFile } from './lore'
import { readJson } from './read'

export type DraftKind = (typeof DRAFT_KINDS)[number]
export type DraftStatus = (typeof DRAFT_STATUSES)[number]

export interface Draft {
  id: number
  brandId: number
  slice: string
  kind: DraftKind
  channel: string | null
  speaker: string | null
  title: string | null
  body: string
  payload: unknown
  status: DraftStatus
  reason: string | null
  criticScore: number | null
  createdAt: string
  decidedAt: string | null
  scheduledFor: string | null
  sentAt: string | null
  externalId: string | null
}

export interface NewDraft {
  brandId: number
  slice: string
  kind: DraftKind
  body: string
  channel?: string | null
  speaker?: string | null
  title?: string | null
  payload?: unknown
  criticScore?: number | null
}

type Row = Record<string, unknown>

function toDraft(row: Row): Draft {
  return {
    id: Number(row.id),
    brandId: Number(row.brand_id),
    slice: String(row.slice),
    kind: row.kind as DraftKind,
    channel: (row.channel as string | null) ?? null,
    speaker: (row.speaker as string | null) ?? null,
    title: (row.title as string | null) ?? null,
    body: String(row.body ?? ''),
    payload: readJson(row.payload_json as string | null),
    status: row.status as DraftStatus,
    reason: (row.reason as string | null) ?? null,
    criticScore: row.critic_score == null ? null : Number(row.critic_score),
    createdAt: String(row.created_at),
    decidedAt: (row.decided_at as string | null) ?? null,
    scheduledFor: (row.scheduled_for as string | null) ?? null,
    sentAt: (row.sent_at as string | null) ?? null,
    externalId: (row.external_id as string | null) ?? null,
  }
}

const now = () => new Date().toISOString()

export async function addDraft(draft: NewDraft): Promise<number> {
  const { lastInsertId } = await platform().sql.execute(
    `INSERT INTO drafts (brand_id, slice, kind, channel, speaker, title, body, payload_json, critic_score)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      draft.brandId,
      draft.slice,
      draft.kind,
      draft.channel ?? null,
      draft.speaker ?? null,
      draft.title ?? null,
      draft.body,
      draft.payload === undefined ? null : JSON.stringify(draft.payload),
      draft.criticScore ?? null,
    ],
  )
  return Number(lastInsertId)
}

export async function getDraft(id: number): Promise<Draft | null> {
  const [row] = await platform().sql.select<Row>('SELECT * FROM drafts WHERE id = ?', [id])
  return row ? toDraft(row) : null
}

export async function listDrafts(
  filter: { brandId?: number; status?: DraftStatus; slice?: string; kind?: DraftKind; channel?: string; limit?: number } = {},
): Promise<Draft[]> {
  const where = whereSql([
    ['brand_id = ?', filter.brandId],
    ['status = ?', filter.status],
    ['slice = ?', filter.slice],
    ['kind = ?', filter.kind],
    ['channel = ?', filter.channel],
  ])
  const rows = await platform().sql.select<Row>(`SELECT * FROM drafts ${where.sql} ORDER BY created_at DESC, id DESC LIMIT ?`, [
    ...where.params,
    filter.limit ?? 500,
  ])
  return rows.map(toDraft)
}

async function mustGet(id: number): Promise<Draft> {
  const draft = await getDraft(id)
  if (!draft) throw new Error(`Draft ${id} does not exist`)
  return draft
}

function copyDiffEntry(pairs: LinePair[], reason: string | undefined, draft: Draft): string {
  const lines = pairs.map((pair) =>
    [pair.before !== null ? `- ~~${pair.before.trim()}~~` : '- (new)', pair.after !== null ? `  → ${pair.after.trim()}` : '  → (cut)'].join('\n'),
  )
  const where = `(${[draft.kind, draft.channel].filter(Boolean).join(' on ')}, draft ${draft.id})`
  return `${lines.join('\n')}\n  ${reason?.trim() ? `Why: ${reason.trim()} ${where}` : where}`
}

export const AVOID_HEADING = '## Do not do this again'

function avoidLine(draft: Draft, reason: string): string {
  const first = draft.body.trim().split('\n')[0].trim()
  const quote = first.length > 60 ? `${first.slice(0, 57).trimEnd()}...` : first
  return `- ${reason.trim()} (about "${quote}")`
}

function withAvoidLine(voice: string, line: string): string {
  if (voice.split('\n').includes(line)) return voice
  const at = voice.indexOf(AVOID_HEADING)
  if (at < 0) {
    const diffs = voice.indexOf(COPY_DIFFS_HEADING)
    const section = `${AVOID_HEADING}\n\n${line}\n`
    if (diffs < 0) return `${voice.trimEnd()}\n\n${section}`.trimStart()
    return `${voice.slice(0, diffs).trimEnd()}\n\n${section}\n${voice.slice(diffs)}`.trimStart()
  }
  const next = voice.indexOf('\n## ', at + AVOID_HEADING.length)
  if (next < 0) return `${voice.trimEnd()}\n${line}\n`
  return `${voice.slice(0, next).trimEnd()}\n${line}\n${voice.slice(next)}`
}

async function teachVoice(draft: Draft, change: (voice: string) => string, reason: string): Promise<void> {
  const voice = (await readLore(draft.brandId))['VOICE.md']
  const next = change(voice)
  if (next !== voice) await writeLoreFile(draft.brandId, 'VOICE.md', next, reason, 'said-no')
}

export async function editDraft(id: number, body: string, reason?: string): Promise<LinePair[]> {
  const draft = await mustGet(id)
  if (draft.status !== 'waiting') throw new Error(`Draft ${id} is ${draft.status}; only a waiting Draft can be edited`)
  if (draft.body === body) return []
  const pairs = lineDiff(draft.body, body)
  await platform().sql.execute('UPDATE drafts SET body = ? WHERE id = ?', [body, id])
  if (pairs.length) {
    const voice = (await readLore(draft.brandId))['VOICE.md']
    const base = voice.includes(COPY_DIFFS_HEADING) ? voice.trimEnd() : `${voice.trimEnd()}\n\n${COPY_DIFFS_HEADING}`
    await writeLoreFile(draft.brandId, 'VOICE.md', `${base.trimStart()}\n\n${copyDiffEntry(pairs, reason, draft)}\n`, reason ?? 'Draft edited before approving', 'copy-diff')
  }
  return pairs
}

export async function decide(id: number, decision: 'approved' | 'rejected', reason?: string): Promise<void> {
  const draft = await mustGet(id)
  if (draft.status !== 'waiting' && draft.status !== decision) throw new Error(`Draft ${id} is already ${draft.status}`)
  await platform().sql.execute('UPDATE drafts SET status = ?, reason = ?, decided_at = ? WHERE id = ?', [decision, reason ?? null, now(), id])
  if (decision === 'rejected' && reason?.trim()) await teachVoice(draft, (voice) => withAvoidLine(voice, avoidLine(draft, reason)), `Said no: ${reason.trim()}`)
}

export async function reopenDraft(id: number): Promise<void> {
  const draft = await mustGet(id)
  if (draft.status !== 'approved' && draft.status !== 'rejected')
    throw new Error(`Draft ${id} is ${draft.status}; only an approved or rejected Draft can go back to waiting`)
  await platform().sql.execute("UPDATE drafts SET status = 'waiting', reason = NULL, decided_at = NULL WHERE id = ?", [id])
  if (draft.status === 'rejected' && draft.reason?.trim()) {
    const line = avoidLine(draft, draft.reason)
    await teachVoice(draft, (voice) => voice.split('\n').filter((l) => l !== line).join('\n'), `Took back a no: ${draft.reason.trim()}`)
  }
}

export async function editDraftTitle(id: number, title: string | null): Promise<void> {
  const draft = await mustGet(id)
  if (draft.status !== 'waiting') throw new Error(`Draft ${id} is ${draft.status}; only a waiting Draft can be edited`)
  await platform().sql.execute('UPDATE drafts SET title = ? WHERE id = ?', [title?.trim() || null, id])
}

export async function countDrafts(filter: { brandId?: number; status: DraftStatus; since?: string }): Promise<number> {
  const where = whereSql([
    ['brand_id = ?', filter.brandId],
    ['status = ?', filter.status],
    ['COALESCE(sent_at, decided_at, created_at) >= ?', filter.since],
  ])
  const [row] = await platform().sql.select<{ n: number }>(`SELECT COUNT(*) AS n FROM drafts ${where.sql}`, where.params)
  return Number(row?.n ?? 0)
}

const SENDABLE: DraftStatus[] = ['approved', 'scheduled', 'failed']

export async function assertApproved(id: number): Promise<Draft> {
  const draft = await mustGet(id)
  if (!SENDABLE.includes(draft.status)) throw new Error(`Draft ${id} is ${draft.status}, not approved: nothing goes out until it passes Check`)
  return draft
}

export async function markScheduled(id: number, when: string, externalId?: string): Promise<void> {
  await assertApproved(id)
  await platform().sql.execute("UPDATE drafts SET status = 'scheduled', scheduled_for = ?, external_id = COALESCE(?, external_id) WHERE id = ?", [
    when,
    externalId ?? null,
    id,
  ])
}

export async function markSent(id: number, externalId?: string): Promise<void> {
  await assertApproved(id)
  await platform().sql.execute("UPDATE drafts SET status = 'sent', sent_at = ?, external_id = COALESCE(?, external_id) WHERE id = ?", [
    now(),
    externalId ?? null,
    id,
  ])
}

export async function markFailed(id: number, reason: string): Promise<void> {
  await assertApproved(id)
  await platform().sql.execute("UPDATE drafts SET status = 'failed', reason = ? WHERE id = ?", [reason, id])
}
