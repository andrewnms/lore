import { platform } from '../../platform'
import { countDrafts, getDraft, listDrafts, type Draft } from '../../core/drafts'
import { listEvents } from '../../core/events'
import { listLoreChanges, type LoreChange } from '../../core/lore'
import { getReceipt, listReceipts, type Receipt } from '../../core/receipts'
import { isRecord, readNumber, readString } from '../../core/read'
import type { ScreenId } from '../types'

export const PANEL_LIMIT = 8
export const ALERT_SHARE = 0.2
export const TRACE_LIMIT = 5

export function dayStart(now: Date): Date {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate())
}

export function weekStart(now: Date): Date {
  const day = dayStart(now)
  day.setDate(day.getDate() - ((day.getDay() + 6) % 7))
  return day
}

const DAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const MONTH = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const pad = (n: number) => String(n).padStart(2, '0')

export function whenLabel(iso: string, now: Date): string {
  const at = new Date(iso)
  if (Number.isNaN(at.getTime())) return ''
  const days = Math.round((dayStart(at).getTime() - dayStart(now).getTime()) / 86_400_000)
  const time = `${pad(at.getHours())}:${pad(at.getMinutes())}`
  if (days === 0) return `Today ${time}`
  if (days === -1) return `Yesterday ${time}`
  if (days === 1) return `Tomorrow ${time}`
  if (Math.abs(days) < 7) return `${DAY[at.getDay()]} ${time}`
  return `${MONTH[at.getMonth()]} ${at.getDate()}`
}

const CHANNELS: Record<string, string> = {
  x: 'X',
  linkedin: 'LinkedIn',
  instagram: 'Instagram',
  tiktok: 'TikTok',
  youtube: 'YouTube',
  reddit: 'Reddit',
  substack: 'Substack',
  email: 'Email',
  website: 'Website',
}

export function channelLabel(draft: Pick<Draft, 'channel' | 'kind'>): string {
  const key = (draft.channel ?? '').trim().toLowerCase()
  if (CHANNELS[key]) return CHANNELS[key]
  if (key) return key[0].toUpperCase() + key.slice(1)
  return draft.kind[0].toUpperCase() + draft.kind.slice(1)
}

export function speakerLabel(speaker: string | null): string {
  const who = speaker?.trim()
  if (!who) return 'As the brand'
  if (/^(the )?(founder|ceo|team|brand|owner)$/i.test(who)) return `As the ${who.toLowerCase().replace(/^the /, '')}`
  return `As ${who}`
}

export function excerpt(draft: Pick<Draft, 'kind' | 'title' | 'body'>, max = 140): string {
  if (draft.kind === 'email' && draft.title?.trim()) return draft.title.trim()
  const first = draft.body.split(/\n\s*\n/).map((part) => part.trim()).find(Boolean) ?? draft.title ?? ''
  const flat = first.replace(/\s+/g, ' ')
  if (flat.length <= max) return flat
  const cut = flat.slice(0, max)
  return `${cut.slice(0, cut.lastIndexOf(' ') > max / 2 ? cut.lastIndexOf(' ') : max).replace(/[\s,.;:]+$/, '')}…`
}

export interface NextStep {
  headline: string
  button: string
  go: ScreenId
  kbd?: string
  empty: string
}

const posts = (n: number) => (n === 1 ? '1 post is' : `${n} posts are`)

export function nextStep(counts: { waiting: number; ready: number; ideas: number | null }): NextStep {
  if (counts.waiting > 0) return { headline: `${posts(counts.waiting)} waiting for your OK`, button: 'Check them', go: 'approve', kbd: '⌘6', empty: 'All checked' }
  if (counts.ready > 0) return { headline: `${posts(counts.ready)} ready to go out`, button: 'See the calendar', go: 'send', empty: 'All checked' }
  if (counts.ideas === 0) return { headline: 'Save an ad you like to get started', button: 'Find ideas', go: 'swipes', kbd: '⌘2', empty: 'No ideas yet' }
  return { headline: 'Nothing waits. Plan your next week', button: 'Plan the week', go: 'canvas', kbd: '⌘3', empty: 'All clear' }
}

export interface Sale {
  amount: number
  currency: string
  draftId: number | null
}

export function readSale(data: unknown): Sale | null {
  if (!isRecord(data)) return null
  const amount = readNumber(data.amount)
  if (amount === null) return null
  return { amount, currency: readString(data.currency)?.toUpperCase() ?? 'USD', draftId: readNumber(data.draftId) }
}

export interface WeekFacts {
  sent: number
  made: number
  currency: string
  untraced: number | null
}

export function weekFacts(sent: number, sales: Sale[]): WeekFacts {
  const made = sales.reduce((sum, sale) => sum + sale.amount, 0)
  const lost = sales.filter((sale) => sale.draftId === null).reduce((sum, sale) => sum + sale.amount, 0)
  return { sent, made, currency: sales[0]?.currency ?? 'USD', untraced: made > 0 ? lost / made : null }
}

// Index 0 is Monday. Sales outside this week are left out.
export function moneyByDay(sales: { amount: number; at: string }[], now: Date): number[] {
  const start = weekStart(now).getTime()
  const days = new Array<number>(7).fill(0)
  for (const sale of sales) {
    const day = Math.round((dayStart(new Date(sale.at)).getTime() - start) / 86_400_000)
    if (day >= 0 && day < 7) days[day] += sale.amount
  }
  return days
}

export function todayIndex(now: Date): number {
  return (now.getDay() + 6) % 7
}

export interface ChannelMoney {
  channel: string
  sales: number
  money: number
}

// Only sales traced to a post have a channel; the untraced share is shown on its own.
export function moneyByChannel(sales: Sale[], drafts: Map<number, Pick<Draft, 'channel' | 'kind'>>, top = 4): ChannelMoney[] {
  const rows = new Map<string, ChannelMoney>()
  for (const sale of sales) {
    const draft = sale.draftId === null ? undefined : drafts.get(sale.draftId)
    if (!draft) continue
    const channel = channelLabel(draft)
    const row = rows.get(channel) ?? { channel, sales: 0, money: 0 }
    row.sales += 1
    row.money += sale.amount
    rows.set(channel, row)
  }
  return [...rows.values()].sort((a, b) => b.money - a.money || a.channel.localeCompare(b.channel)).slice(0, top)
}

export function money(amount: number, currency: string): string {
  try {
    return new Intl.NumberFormat('en-US', { style: 'currency', currency, maximumFractionDigits: Number.isInteger(amount) ? 0 : 2 }).format(amount)
  } catch {
    return `${amount.toFixed(2)} ${currency}`
  }
}

export function share(value: number | null): string {
  return value === null ? '–' : `${Math.round(value * 100)}%`
}

export async function swipesSaved(brandId?: number): Promise<number | null> {
  const sql = platform().sql
  const found = (await sql.select<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'swipes\\_%' ESCAPE '\\'")).map((t) => t.name)
  if (!found.length) return null
  const tables = found.includes('swipes_items') ? ['swipes_items'] : found
  let total = 0
  for (const name of tables) {
    const quoted = `"${name.replace(/"/g, '""')}"`
    const byBrand = brandId !== undefined && (await sql.select(`SELECT 1 FROM pragma_table_info(?) WHERE name = 'brand_id'`, [name])).length > 0
    const [row] = await sql.select<{ n: number }>(`SELECT COUNT(*) AS n FROM ${quoted}${byBrand ? ' WHERE brand_id = ?' : ''}`, byBrand ? [brandId] : [])
    total += Number(row?.n ?? 0)
  }
  return total
}

export function yesterdayStart(now: Date): Date {
  const day = dayStart(now)
  day.setDate(day.getDate() - 1)
  return day
}

export interface Learned {
  newest: LoreChange
  count: number
}

export function whatLoreLearned(changes: LoreChange[], now: Date): Learned | null {
  const since = yesterdayStart(now).toISOString()
  const fresh = changes
    .filter((change) => (change.file === 'VOICE.md' || change.file === 'DO_NOT_SAY.md') && change.at >= since)
    .sort((a, b) => b.at.localeCompare(a.at) || b.id - a.id)
  return fresh.length ? { newest: fresh[0], count: fresh.length } : null
}

const clip = (text: string, max: number) => {
  if (text.length <= max) return text
  const cut = text.slice(0, max)
  return `${cut.slice(0, cut.lastIndexOf(' ') > max / 2 ? cut.lastIndexOf(' ') : max).replace(/[\s,.;:]+$/, '')}…`
}
const plain = (line: string) => line.replace(/^[-*→]\s*/, '').replace(/~~/g, '').replace(/\*\*/g, '').replace(/\s+/g, ' ').trim()
const linesOnlyIn = (text: string | null, other: string | null) => {
  const had = new Set((other ?? '').split('\n').map((line) => line.trim()))
  return (text ?? '')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#') && !had.has(line))
}

// A change keeps the whole part before and after; the panel shows only the first line that is new.
export function learnedLine(change: Pick<LoreChange, 'before' | 'after'>, max = 140): string | null {
  const added = linesOnlyIn(change.after, change.before)[0]
  return added ? clip(plain(added), max) : null
}

export interface LearnedPair {
  struck: string | null
  line: string | null
}

// Check writes a copy diff as "- ~~old~~" then "  → new" ("- (new)" and "→ (cut)" when a side is missing).
// Any other change is the first line it removed and the first line it added.
export function learnedPair(change: Pick<LoreChange, 'before' | 'after'>, max = 140): LearnedPair | null {
  const added = linesOnlyIn(change.after, change.before)
  const [first, next] = added
  if (!first) return null
  const side = (line: string | undefined) => (line && !/^[-→]?\s*\((new|cut)\)$/.test(line) ? clip(plain(line), max) : null)
  if (/^- ~~.*~~$/.test(first) || first === '- (new)') return { struck: side(first), line: next?.startsWith('→') ? side(next) : null }
  const removed = linesOnlyIn(change.before, change.after)[0]
  return { struck: removed ? clip(plain(removed), max) : null, line: clip(plain(first), max) }
}

export function learnedNote(change: Pick<LoreChange, 'reason'>): string {
  const reason = change.reason?.trim().replace(/[.!\s]+$/, '')
  return reason ? `${reason}.` : ''
}

export interface Briefing {
  drafts: Draft[]
  learned: Learned | null
  waiting: number
  ready: number
  ideas: number | null
  facts: WeekFacts
  days: number[]
  channels: ChannelMoney[]
  trace: Receipt[]
  step: NextStep
}

export async function loadBriefing(brandId: number | undefined, now: Date): Promise<Briefing> {
  const since = weekStart(now).toISOString()
  const fresh = { since: yesterdayStart(now).toISOString() }
  const [drafts, waiting, ready, sent, events, ideas, voice, never, trace] = await Promise.all([
    listDrafts({ brandId, status: 'waiting', limit: PANEL_LIMIT }),
    countDrafts({ brandId, status: 'waiting' }),
    countDrafts({ brandId, status: 'approved' }),
    countDrafts({ brandId, status: 'sent', since }),
    listEvents({ brandId, kind: 'sale', since, limit: 100_000 }),
    swipesSaved(brandId),
    brandId === undefined ? [] : listLoreChanges(brandId, 'VOICE.md', fresh),
    brandId === undefined ? [] : listLoreChanges(brandId, 'DO_NOT_SAY.md', fresh),
    listReceipts({ brandId, limit: TRACE_LIMIT }),
  ])
  const sales = events.flatMap((event) => {
    const sale = readSale(event.data)
    return sale ? [{ ...sale, at: event.at }] : []
  })
  // ponytail: one read per traced post; a week's sales name few posts.
  const ids = [...new Set(sales.flatMap((sale) => (sale.draftId === null ? [] : [sale.draftId])))]
  const posts = new Map((await Promise.all(ids.map(getDraft))).flatMap((draft) => (draft ? [[draft.id, draft] as const] : [])))
  return {
    drafts,
    learned: whatLoreLearned([...voice, ...never], now),
    waiting,
    ready,
    ideas,
    facts: weekFacts(sent, sales),
    days: moneyByDay(sales, now),
    channels: moneyByChannel(sales, posts),
    trace,
    step: nextStep({ waiting, ready, ideas }),
  }
}

export async function receiptChain(id: number, max = 50): Promise<Receipt[]> {
  const chain: Receipt[] = []
  const seen = new Set<number>()
  let next: number | null = id
  while (next !== null && !seen.has(next) && chain.length < max) {
    seen.add(next)
    const receipt = await getReceipt(next)
    if (!receipt) break
    chain.push(receipt)
    next = receipt.parentId
  }
  return chain
}

export function duration(ms: number | null): string {
  if (ms === null) return '–'
  return ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`
}

export function cost(usd: number | null): string {
  if (usd === null) return '–'
  if (usd === 0) return '$0'
  return usd < 0.01 ? `$${usd.toFixed(3)}` : `$${usd.toFixed(2)}`
}

// Receipts keep the task's inside name; the person reads what Lore did in plain words.
const TASKS: Record<string, string> = {
  'drop-read-site': 'Read your website',
  'read-site': 'Read your website',
  'drop-write-lore': 'Wrote your Lore',
  'write-lore': 'Wrote your Lore',
  'drop-rivals': 'Found your rivals',
  'drop-ai-search': 'Checked what buyers ask',
  'first-posts': 'Wrote your first posts',
  'canvas-starter-ideas': 'Thought of ideas',
  'canvas-samples': 'Wrote three samples',
  'canvas-more': 'Wrote the rest of the week',
  'canvas-write-from': 'Wrote a post from an idea',
  'studio.script': 'Wrote a video script',
  'studio.rewrite': 'Changed the video script',
  'studio.grade': 'Checked the video',
  'swipes.teardown': 'Took an idea apart',
  'swipes.make': 'Made a post like an idea',
  'swipes.rival': 'Checked a rival',
  'swipes.asking': 'Found people asking',
  'swipes.answer': 'Wrote an answer',
  'ledger.ask': 'Answered a money question',
  'outbound.sequence': 'Wrote emails',
  'outbound.ads': 'Wrote ads',
  'outbound.web': 'Wrote pages for AI search',
  'outbound.search-terms': 'Found search words',
  'social.fanout': 'Turned one post into many',
  'rewrite-shorter': 'Made a post shorter',
  'rewrite-friendlier': 'Made a post friendlier',
  'rewrite-less-ad': 'Made a post less like an ad',
}

export function plainTask(task: string): string {
  if (TASKS[task]) return TASKS[task]
  if (task.startsWith('job:')) return `Ran a job: ${task.slice(4).replace(/[-_]+/g, ' ')}`
  const words = task.replace(/[-_.:]+/g, ' ').trim()
  return words ? words[0].toUpperCase() + words.slice(1) : task
}
