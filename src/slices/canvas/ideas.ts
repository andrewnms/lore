import { getDraft } from '../../core/drafts'
import { listEvents } from '../../core/events'
import { isRecord, readJson, readNumber, readString } from '../../core/read'
import { platform } from '../../platform'
import { askStarterIdeas, shortLabel } from './ai'

export interface Idea {
  key: string
  text: string
  label: string
  code: string
}

type Row = Record<string, unknown>

const idea = (key: string, text: string, code: string): Idea => ({ key, text, label: shortLabel(text), code })

export async function addIdea(brandId: number, text: string, source: 'mine' | 'lore' = 'mine'): Promise<void> {
  const clean = text.replace(/\s+/g, ' ').trim()
  if (!clean) return
  await platform().sql.execute('INSERT OR IGNORE INTO canvas_ideas (brand_id, text, source) VALUES (?, ?, ?)', [brandId, clean, source])
}

export async function updateIdea(id: number, text: string): Promise<void> {
  await platform().sql.execute('UPDATE canvas_ideas SET text = ? WHERE id = ?', [text.replace(/\s+/g, ' ').trim(), id])
}

async function ownIdeas(brandId: number): Promise<Idea[]> {
  const rows = await platform().sql.select<Row>('SELECT id, text, source FROM canvas_ideas WHERE brand_id = ? ORDER BY id DESC', [brandId])
  return rows.map((row) => idea(`idea:${row.id}`, String(row.text), row.source === 'lore' ? 'Lore' : 'Mine'))
}

const ORIGIN_CODE: Record<string, string> = { saved: 'Saved ad', rival: 'Rival ad', outlier: 'Did great', asking: 'Asking' }

export function swipeTake(teardownJson: unknown): string | null {
  const teardown = readJson(typeof teardownJson === 'string' ? teardownJson : null)
  return isRecord(teardown) ? readString(teardown.take, 300) : null
}

export async function swipeIdeas(brandId: number): Promise<Idea[]> {
  const sql = platform().sql
  const [table] = await sql.select<Row>("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'swipes_items'")
  if (!table) return []
  const rows = await sql.select<Row>('SELECT id, origin, line, rival_name, teardown_json FROM swipes_items WHERE brand_id = ? ORDER BY id DESC LIMIT 20', [brandId])
  return rows.flatMap((row) => {
    const text = swipeTake(row.teardown_json) ?? readString(row.line, 300)
    if (!text) return []
    return [idea(`swipe:swipes_items:${row.id}`, text, readString(row.rival_name, 40) ?? ORIGIN_CODE[String(row.origin)] ?? 'Saved ad')]
  })
}

export async function winnerIdeas(brandId: number): Promise<Idea[]> {
  const events = await listEvents({ brandId, kind: 'winner', limit: 50 })
  const seen = new Set<number>()
  const out: Idea[] = []
  for (const event of events) {
    const draftId = isRecord(event.data) ? readNumber(event.data.draftId) : null
    if (draftId === null || seen.has(draftId)) continue
    seen.add(draftId)
    const draft = await getDraft(draftId)
    if (draft) out.push(idea(`winner:${draftId}`, draft.title ?? draft.body, 'Best post'))
  }
  return out
}

export async function loadIdeas(brandId: number): Promise<Idea[]> {
  const [winners, own, swipes] = await Promise.all([winnerIdeas(brandId), ownIdeas(brandId), swipeIdeas(brandId)])
  const seen = new Set<string>()
  return [...winners, ...own, ...swipes].filter((one) => {
    const key = one.text.toLowerCase()
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

const starting = new Map<number, Promise<string | null>>()

export function startIdeas(brandId: number): Promise<string | null> {
  const running = starting.get(brandId)
  if (running) return running
  const job = (async () => {
    const answer = await askStarterIdeas(brandId)
    if (!answer.value) return answer.error ?? 'Lore gave no ideas'
    for (const text of answer.value) await addIdea(brandId, text, 'lore')
    return null
  })().finally(() => starting.delete(brandId))
  starting.set(brandId, job)
  return job
}
