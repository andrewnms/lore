export const FIELDS = ['amount', 'date', 'email', 'id', 'currency', 'status', 'utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'landing'] as const
export type Field = (typeof FIELDS)[number]
export type Mapping = Partial<Record<Field, string>>

export const FIELD_LABELS: Record<Field, string> = {
  amount: 'Amount paid',
  date: 'Date',
  email: 'Email',
  id: 'Order number',
  currency: 'Currency',
  status: 'Paid or refunded',
  utm_source: 'Tag: source',
  utm_medium: 'Tag: medium',
  utm_campaign: 'Tag: campaign',
  utm_content: 'Tag: content',
  landing: 'Landing page',
}

export interface SaleIn {
  externalId: string
  amount: number
  currency: string
  at: string
  email: string | null
  utmSource: string | null
  utmMedium: string | null
  utmCampaign: string | null
  utmContent: string | null
  landing: string | null
}

export interface OrdersFile {
  headers: string[]
  rows: Record<string, string>[]
}

function delimiterOf(text: string): string {
  const firstLine = text.split(/\r?\n/, 1)[0] ?? ''
  const counts = [',', ';', '\t'].map((d) => [d, firstLine.split(d).length] as const)
  return counts.sort((a, b) => b[1] - a[1])[0][0]
}

export function parseCsv(input: string): string[][] {
  const text = input.replace(/^﻿/, '')
  const delimiter = delimiterOf(text)
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"'
        i++
      } else if (ch === '"') quoted = false
      else cell += ch
    } else if (ch === '"' && cell.trim() === '') {
      quoted = true
      cell = ''
    } else if (ch === delimiter) {
      row.push(cell)
      cell = ''
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++
      row.push(cell)
      rows.push(row)
      row = []
      cell = ''
    } else cell += ch
  }
  if (cell !== '' || row.length) {
    row.push(cell)
    rows.push(row)
  }
  return rows.map((r) => r.map((c) => c.trim())).filter((r) => r.some((c) => c !== ''))
}

export function readOrdersFile(text: string): OrdersFile {
  const [head = [], ...body] = parseCsv(text)
  const seen = new Map<string, number>()
  const headers = head.map((name, i) => {
    const base = name || `Column ${i + 1}`
    const n = (seen.get(base) ?? 0) + 1
    seen.set(base, n)
    return n > 1 ? `${base} (${n})` : base
  })
  const rows = body.map((cells) => Object.fromEntries(headers.map((h, i) => [h, cells[i] ?? ''])))
  return { headers, rows }
}

const GUESSES: Record<Field, RegExp[]> = {
  amount: [/^amount$/, /^(order )?total$/, /^sale price/, /^price/, /^net/, /^gross/, /amount/, /total/],
  date: [/^created/, /^(order |purchase |sale )?date/, /^paid at/, /date/, /^time/],
  email: [/^(customer |purchase |billing )?e-?mail/, /e-?mail/],
  id: [/^(order |purchase |payment |charge )?(id|number|no\.?)$/, /^name$/, /^id$/],
  currency: [/^currency/],
  status: [/^(financial |payment )?status/],
  utm_source: [/utm.?source/],
  utm_medium: [/utm.?medium/],
  utm_campaign: [/utm.?campaign/],
  utm_content: [/utm.?content/],
  landing: [/landing/, /^(first |entry )?page/, /referr?ing url/],
}

export function guessMapping(headers: string[]): Mapping {
  const mapping: Mapping = {}
  const taken = new Set<string>()
  for (const field of FIELDS) {
    for (const pattern of GUESSES[field]) {
      const hit = headers.find((h) => !taken.has(h) && pattern.test(h.toLowerCase().replace(/[_]+/g, ' ').trim()))
      if (hit) {
        mapping[field] = hit
        taken.add(hit)
        break
      }
    }
  }
  return mapping
}

export function headerKey(headers: string[]): string {
  return [...headers].map((h) => h.toLowerCase()).sort().join('|')
}

export function readAmount(raw: string): number | null {
  const negative = /^\(.*\)$/.test(raw.trim()) || /^-|-$/.test(raw.trim().replace(/[^\d.,-]/g, ''))
  let text = raw.replace(/[^\d.,]/g, '')
  if (!/\d/.test(text)) return null
  const lastDot = text.lastIndexOf('.')
  const lastComma = text.lastIndexOf(',')
  if (lastDot >= 0 && lastComma >= 0) {
    const decimal = lastDot > lastComma ? '.' : ','
    const thousands = decimal === '.' ? ',' : '.'
    text = text.split(thousands).join('').replace(decimal, '.')
  } else if (lastComma >= 0) {
    text = /,\d{1,2}$/.test(text) && text.split(',').length === 2 ? text.replace(',', '.') : text.split(',').join('')
  } else if (text.split('.').length > 2) {
    text = text.split('.').join('')
  }
  const value = Number(text)
  if (!Number.isFinite(value)) return null
  return Math.round((negative ? -value : value) * 100) / 100
}

export function readDate(raw: string): string | null {
  const text = raw.trim()
  if (!text) return null
  if (/^\d{10}$/.test(text)) return new Date(Number(text) * 1000).toISOString()
  const iso = text.match(/^(\d{4}-\d{2}-\d{2})(?:[ T](\d{1,2}:\d{2}(?::\d{2}(?:\.\d+)?)?))?\s*(Z|UTC|[+-]\d{2}:?\d{2})?$/i)
  if (iso) {
    const [, day, time = '00:00:00', zone = 'Z'] = iso
    const offset = /^utc$/i.test(zone) ? 'Z' : zone.replace(/^([+-]\d{2})(\d{2})$/, '$1:$2')
    const parsed = new Date(`${day}T${time.replace(/^(\d):/, '0$1:')}${offset}`)
    return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString()
  }
  const us = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})(?:,?\s+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(am|pm)?)?$/i)
  if (us) {
    const [, m, d, y, h = '0', min = '0', s = '0', half] = us
    let hour = Number(h)
    if (half && /pm/i.test(half) && hour < 12) hour += 12
    if (half && /am/i.test(half) && hour === 12) hour = 0
    const year = y.length === 2 ? 2000 + Number(y) : Number(y)
    return new Date(Date.UTC(year, Number(m) - 1, Number(d), hour, Number(min), Number(s))).toISOString()
  }
  const parsed = new Date(text)
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString()
}

const NOT_PAID = /refund|fail|void|cancel|declin|pending|unpaid|dispute/i

function hash(text: string): string {
  let h = 0x811c9dc5
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return (h >>> 0).toString(16).padStart(8, '0')
}

export function tagsFromLanding(landing: string | null): Partial<Record<'utm_source' | 'utm_medium' | 'utm_campaign' | 'utm_content', string>> {
  if (!landing) return {}
  const query = landing.includes('?') ? landing.slice(landing.indexOf('?') + 1).split('#')[0] : ''
  const params = new URLSearchParams(query)
  const out: Record<string, string> = {}
  for (const key of ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content']) {
    const value = params.get(key)?.trim()
    if (value) out[key] = value
  }
  return out
}

export interface ReadResult {
  sales: SaleIn[]
  skipped: number
}

export function salesFromRows(rows: Record<string, string>[], mapping: Mapping, now = new Date()): ReadResult {
  const cell = (row: Record<string, string>, field: Field) => {
    const column = mapping[field]
    const value = column ? row[column]?.trim() : ''
    return value ? value : null
  }
  const sales: SaleIn[] = []
  const repeats = new Map<string, number>()
  let skipped = 0
  for (const row of rows) {
    const amount = readAmount(cell(row, 'amount') ?? '')
    const status = cell(row, 'status')
    if (amount === null || amount <= 0 || (status && NOT_PAID.test(status))) {
      skipped++
      continue
    }
    const landing = cell(row, 'landing')
    const fromLanding = tagsFromLanding(landing)
    const id = cell(row, 'id')
    const base = id ? `order:${id}` : `row:${hash(Object.values(row).join('\u0001'))}`
    const n = (repeats.get(base) ?? 0) + 1
    repeats.set(base, n)
    sales.push({
      externalId: n > 1 ? `${base}#${n}` : base,
      amount,
      currency: (cell(row, 'currency') ?? 'usd').toLowerCase(),
      at: readDate(cell(row, 'date') ?? '') ?? now.toISOString(),
      email: cell(row, 'email')?.toLowerCase() ?? null,
      utmSource: cell(row, 'utm_source') ?? fromLanding.utm_source ?? null,
      utmMedium: cell(row, 'utm_medium') ?? fromLanding.utm_medium ?? null,
      utmCampaign: cell(row, 'utm_campaign') ?? fromLanding.utm_campaign ?? null,
      utmContent: cell(row, 'utm_content') ?? fromLanding.utm_content ?? null,
      landing,
    })
  }
  return { sales, skipped }
}
