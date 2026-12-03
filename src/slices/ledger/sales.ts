import { addEvent } from '../../core/events'
import { listLinks } from '../../core/links'
import { isRecord, readJson } from '../../core/read'
import { platform } from '../../platform'
import { matchSale, type Rule } from './match'
import type { Mapping, SaleIn } from './orders'

type Row = Record<string, unknown>

export type Source = 'stripe' | 'csv'

export interface Sale {
  id: number
  source: Source
  externalId: string
  amount: number
  currency: string
  email: string | null
  at: string
  utmCampaign: string | null
  utmContent: string | null
  landing: string | null
  draftId: number | null
  rule: Rule
}

const toSale = (row: Row): Sale => ({
  id: Number(row.id),
  source: row.source as Source,
  externalId: String(row.external_id),
  amount: Number(row.amount),
  currency: String(row.currency),
  email: (row.email as string | null) ?? null,
  at: String(row.at),
  utmCampaign: (row.utm_campaign as string | null) ?? null,
  utmContent: (row.utm_content as string | null) ?? null,
  landing: (row.landing_page as string | null) ?? null,
  draftId: row.draft_id == null ? null : Number(row.draft_id),
  rule: row.rule as Rule,
})

export async function importSales(brandId: number, source: Source, sales: SaleIn[], fileName?: string): Promise<{ added: number; repeats: number; traced: number }> {
  const sql = platform().sql
  const links = await listLinks(brandId)
  const draftIds = new Set((await sql.select<Row>('SELECT id FROM drafts WHERE brand_id = ?', [brandId])).map((r) => Number(r.id)))
  let added = 0
  let traced = 0
  for (const sale of sales) {
    const match = matchSale(sale, links, draftIds)
    const { rowsAffected, lastInsertId } = await sql.execute(
      `INSERT INTO ledger_sales (brand_id, source, external_id, amount, currency, email, at, utm_source, utm_medium, utm_campaign, utm_content, landing_page, draft_id, link_id, rule, file_name)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (brand_id, source, external_id) DO NOTHING`,
      [
        brandId,
        source,
        sale.externalId,
        sale.amount,
        sale.currency,
        sale.email,
        sale.at,
        sale.utmSource,
        sale.utmMedium,
        sale.utmCampaign,
        sale.utmContent,
        sale.landing,
        match.draftId,
        match.linkId,
        match.rule,
        fileName ?? null,
      ],
    )
    if (!rowsAffected) continue
    added++
    if (match.draftId != null) traced++
    const eventId = await addEvent(
      brandId,
      'sale',
      { amount: sale.amount, currency: sale.currency, draftId: match.draftId, source, externalId: sale.externalId },
      sale.at,
    )
    await sql.execute('UPDATE ledger_sales SET event_id = ? WHERE id = ?', [eventId, lastInsertId])
  }
  return { added, repeats: sales.length - added, traced }
}

export async function listSales(brandId: number, filter: { since?: string; until?: string; draftId?: number | null } = {}): Promise<Sale[]> {
  const where = ['brand_id = ?', 'at >= ?', 'at < ?']
  const params: unknown[] = [brandId, filter.since ?? '', filter.until ?? '9999']
  if (filter.draftId === null) where.push('draft_id IS NULL')
  else if (filter.draftId !== undefined) {
    where.push('draft_id = ?')
    params.push(filter.draftId)
  }
  const rows = await platform().sql.select<Row>(`SELECT * FROM ledger_sales WHERE ${where.join(' AND ')} ORDER BY at DESC, id DESC`, params)
  return rows.map(toSale)
}

export async function countSales(brandId: number): Promise<number> {
  const [row] = await platform().sql.select<Row>('SELECT COUNT(*) AS n FROM ledger_sales WHERE brand_id = ?', [brandId])
  return Number(row?.n ?? 0)
}

const DAY = 86_400_000

export interface PostMoney {
  draftId: number | null
  amount: number
  currency: string
  sales: number
  text: string
  channel: string | null
  speaker: string | null
}

export interface Money {
  currency: string
  amount: number
}

export interface Week {
  since: string
  currency: string
  total: number
  others: Money[]
  lastWeek: number
  untraced: number
  untracedShare: number
  posts: PostMoney[]
}

const cents = (value: number) => Math.round(value * 100) / 100

export async function moneyThisWeek(brandId: number, now = new Date()): Promise<Week> {
  const since = new Date(now.getTime() - 7 * DAY).toISOString()
  const before = new Date(now.getTime() - 14 * DAY).toISOString()
  const sql = platform().sql
  const rows = await sql.select<Row>(
    `SELECT s.draft_id, s.currency, SUM(s.amount) AS amount, COUNT(*) AS sales, d.title, d.body, d.channel, d.speaker
     FROM ledger_sales s LEFT JOIN drafts d ON d.id = s.draft_id
     WHERE s.brand_id = ? AND s.at >= ? GROUP BY s.draft_id, s.currency ORDER BY amount DESC`,
    [brandId, since],
  )
  const all: PostMoney[] = rows.map((row) => ({
    draftId: row.draft_id == null ? null : Number(row.draft_id),
    amount: cents(Number(row.amount)),
    currency: String(row.currency || 'usd').toLowerCase(),
    sales: Number(row.sales),
    text: String(row.body || row.title || ''),
    channel: (row.channel as string | null) ?? null,
    speaker: (row.speaker as string | null) ?? null,
  }))
  const totals = new Map<string, number>()
  for (const post of all) totals.set(post.currency, (totals.get(post.currency) ?? 0) + post.amount)
  const ranked = [...totals].map(([currency, amount]) => ({ currency, amount: cents(amount) })).sort((a, b) => b.amount - a.amount)
  const currency = ranked[0]?.currency ?? 'usd'
  const total = ranked[0]?.amount ?? 0
  const [last] = await sql.select<Row>('SELECT COALESCE(SUM(amount), 0) AS amount FROM ledger_sales WHERE brand_id = ? AND currency = ? AND at >= ? AND at < ?', [
    brandId,
    currency,
    before,
    since,
  ])
  const untraced = all.find((p) => p.draftId === null && p.currency === currency)?.amount ?? 0
  const order = (p: PostMoney) => (p.draftId === null ? 2 : 0) + (p.currency === currency ? 0 : 1)
  return {
    since,
    currency,
    total,
    others: ranked.slice(1),
    lastWeek: cents(Number(last?.amount ?? 0)),
    untraced,
    untracedShare: total > 0 ? untraced / total : 0,
    posts: [...all].sort((a, b) => order(a) - order(b) || b.amount - a.amount),
  }
}

export function moneyByDay(sales: Pick<Sale, 'amount' | 'currency' | 'at'>[], since: string, currency: string, days = 7): number[] {
  const start = new Date(since).getTime()
  const totals = Array.from({ length: days }, () => 0)
  for (const sale of sales) {
    if (sale.currency.toLowerCase() !== currency) continue
    const day = Math.floor((new Date(sale.at).getTime() - start) / DAY)
    if (day >= 0 && day < days) totals[day] += sale.amount
  }
  return totals.map(cents)
}

export interface Customer {
  email: string
  currency: string
  total: number
  orders: number
  first: string
  last: string
}

export async function moneyPerCustomer(brandId: number, limit = 50): Promise<Customer[]> {
  const rows = await platform().sql.select<Row>(
    `SELECT email, currency, SUM(amount) AS total, COUNT(*) AS orders, MIN(at) AS first, MAX(at) AS last
     FROM ledger_sales WHERE brand_id = ? AND email IS NOT NULL GROUP BY email, currency ORDER BY total DESC, email LIMIT ?`,
    [brandId, limit],
  )
  return rows.map((row) => ({
    email: String(row.email),
    currency: String(row.currency || 'usd').toLowerCase(),
    total: cents(Number(row.total)),
    orders: Number(row.orders),
    first: String(row.first),
    last: String(row.last),
  }))
}

export async function markWinner(brandId: number, draftId: number, amount: number): Promise<number> {
  return addEvent(brandId, 'winner', { draftId, amount })
}

export async function savedMapping(brandId: number, key: string): Promise<Mapping | null> {
  const [row] = await platform().sql.select<Row>('SELECT mapping_json FROM ledger_mappings WHERE brand_id = ? AND header_key = ?', [brandId, key])
  const value = readJson(row?.mapping_json as string | undefined)
  return isRecord(value) ? (value as Mapping) : null
}

export async function saveMapping(brandId: number, key: string, mapping: Mapping): Promise<void> {
  await platform().sql.execute(
    'INSERT INTO ledger_mappings (brand_id, header_key, mapping_json) VALUES (?, ?, ?) ON CONFLICT (brand_id, header_key) DO UPDATE SET mapping_json = excluded.mapping_json',
    [brandId, key, JSON.stringify(mapping)],
  )
}

const CHANNELS: Record<string, string> = { x: 'X', linkedin: 'LinkedIn', instagram: 'Instagram', tiktok: 'TikTok', youtube: 'YouTube', reddit: 'Reddit', substack: 'Substack', email: 'Email', website: 'Website' }

export const channelName = (channel: string | null) => (channel ? (CHANNELS[channel.toLowerCase()] ?? channel) : 'Post')

export const postLabel = (post: { channel: string | null; title: string | null } | undefined) => post?.title?.trim() || `The ${channelName(post?.channel ?? null)} post`

export function money(amount: number, currency = 'usd'): string {
  const number = amount.toLocaleString('en-US', { minimumFractionDigits: amount % 1 ? 2 : 0, maximumFractionDigits: 2 })
  return currency.toLowerCase() === 'usd' ? `$${number}` : `${number} ${currency.toUpperCase()}`
}

export function plusOthers(others: Money[]): string | null {
  if (!others.length) return null
  const names = others.map((other) => money(other.amount, other.currency))
  return `plus ${names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names[0]}`
}
