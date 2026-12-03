import { askJson } from '../../core/ai'
import { isRecord, readEnum, readString } from '../../core/read'
import { platform } from '../../platform'

export const ASK_TABLES: Record<string, string> = {
  ledger_sales:
    'ledger_sales(id, brand_id, source "stripe"|"csv", external_id, amount REAL in its own currency, currency lowercase code like usd or eur (never add two currencies together), email, at ISO UTC time of the sale, utm_source, utm_medium, utm_campaign, utm_content, landing_page, draft_id NULL means the sale cannot be traced to a post, link_id, rule "tag"|"landing"|"none")',
  drafts:
    'drafts(id, brand_id, slice, kind post|email|page|ad|video|reply|other, channel e.g. x|linkedin|instagram|tiktok|email, speaker, title, body, status waiting|approved|rejected|scheduled|sent|failed, created_at, sent_at)',
  links: 'links(id, brand_id, draft_id, url, utm_source, utm_medium, utm_campaign, utm_content, created_at): Tracked links',
  events: 'events(id, brand_id, kind e.g. sale|winner|post_stats, data_json, at)',
  rivals: 'rivals(id, brand_id, name, url, why, created_at)',
  receipts: 'receipts(id, brand_id, slice, task, model, ok, ms, cost_usd, at): AI runs',
  brands: 'brands(id, name, url, created_at)',
}

const DENY = /\b(pragma|attach|detach|insert|update|delete|drop|alter|create|replace\s+into|vacuum|reindex|analyze|begin|commit|rollback|savepoint|release|with|recursive|load_extension|randomblob|zeroblob)\b/i
const STOP = new Set(['where', 'join', 'left', 'right', 'inner', 'outer', 'cross', 'natural', 'full', 'on', 'using', 'group', 'order', 'limit', 'having', 'union', 'except', 'intersect', 'window'])
export const MAX_ROWS = 50

export type Guarded = { ok: true; sql: string; params: unknown[]; shown: string; tables: string[] } | { ok: false; reason: string }

function maskStrings(sql: string): string | null {
  let out = ''
  for (let i = 0; i < sql.length; i++) {
    if (sql[i] !== "'") {
      out += sql[i]
      continue
    }
    let j = i + 1
    while (j < sql.length) {
      if (sql[j] === "'" && sql[j + 1] === "'") j += 2
      else if (sql[j] === "'") break
      else j++
    }
    if (j >= sql.length) return null
    out += `'${' '.repeat(j - i - 1)}'`
    i = j
  }
  return out
}

const unquote = (token: string) => (token.startsWith('"') ? token.slice(1, -1).replace(/""/g, '"') : token).toLowerCase()

export function guardSql(input: string, brandId: number): Guarded {
  const shown = input.trim().replace(/;+\s*$/, '').trim()
  const masked = maskStrings(shown)
  if (!shown || masked === null) return { ok: false, reason: 'not one finished query' }
  if (/--|\/\*|#/.test(masked)) return { ok: false, reason: 'comments are not allowed' }
  if (masked.includes(';')) return { ok: false, reason: 'only one query is allowed' }
  if (!/^select\b/i.test(masked)) return { ok: false, reason: 'only SELECT is allowed' }
  if (/[`[\]]/.test(masked)) return { ok: false, reason: 'odd quoting is not allowed' }
  const denied = masked.match(DENY)
  if (denied) return { ok: false, reason: `${denied[1].toUpperCase()} is not allowed` }
  if (/sqlite_|\btemp\.|\bmain\./i.test(masked)) return { ok: false, reason: 'system tables are not allowed' }
  const tokens = masked.match(/"(?:[^"]|"")*"|[A-Za-z_][A-Za-z0-9_$]*|'[^']*'|\d+(?:\.\d+)?|\S/g) ?? []
  const tables = new Set<string>()
  for (let i = 0; i < tokens.length; i++) {
    const word = tokens[i].toLowerCase()
    if (word !== 'from' && word !== 'join') continue
    let j = i + 1
    for (;;) {
      if (tokens[j] === '(') break
      const name = tokens[j]
      if (!name || !/^("|[A-Za-z_])/.test(name)) return { ok: false, reason: 'a table name is missing' }
      if (tokens[j + 1] === '.' || tokens[j + 1] === '(') return { ok: false, reason: `${name} is not a table Lore lets you read` }
      const table = unquote(name)
      if (!(table in ASK_TABLES)) return { ok: false, reason: `${table} is not a table Lore lets you read` }
      tables.add(table)
      j++
      if (tokens[j]?.toLowerCase() === 'as') j += 2
      else if (tokens[j] && /^("|[A-Za-z_])/.test(tokens[j]) && !STOP.has(tokens[j].toLowerCase())) j++
      if (word === 'from' && tokens[j] === ',') {
        j++
        continue
      }
      break
    }
  }
  if (tables.size === 0) return { ok: false, reason: 'the query reads no table' }
  const used = [...tables]
  const ctes = used.map((t) => `${t} AS (SELECT * FROM main.${t} WHERE ${t === 'brands' ? 'id' : 'brand_id'} = ?)`)
  return {
    ok: true,
    sql: `WITH ${ctes.join(', ')} SELECT * FROM (${shown}) LIMIT ${MAX_ROWS}`,
    params: used.map(() => brandId),
    shown,
    tables: used,
  }
}

export type Unit = 'dollars' | 'count' | 'other'

export interface Question {
  sql: string | null
  says: string
  unit: Unit
}

export function readQuestion(value: unknown): Question | null {
  if (!isRecord(value)) return null
  const says = readString(value.says, 300)
  if (!says) return null
  return { sql: readString(value.sql, 4000), says, unit: readEnum(value.unit, ['dollars', 'count', 'other'] as const) ?? 'other' }
}

export const QUESTION_SCHEMA = {
  type: 'object',
  properties: {
    sql: { type: ['string', 'null'], description: 'One SQLite SELECT that answers the question, or null if these tables cannot answer it' },
    says: { type: 'string', description: 'A short plain sentence naming what the answer is, e.g. "Money from LinkedIn posts in the last 30 days"' },
    unit: { type: 'string', enum: ['dollars', 'count', 'other'] },
  },
  required: ['sql', 'says', 'unit'],
  additionalProperties: false,
}

export function questionPrompt(question: string, now = new Date()): string {
  return [
    `Write one SQLite SELECT that answers this question about the Brand's money: "${question}"`,
    '',
    `Now is ${now.toISOString()}. Times are ISO strings in UTC; compare them as text (at >= '2026-11-26T00:00:00Z').`,
    'You may read only these tables. They already hold only this Brand, so never filter by brand_id:',
    ...Object.values(ASK_TABLES).map((t) => `- ${t}`),
    '',
    'Rules: start with SELECT. No WITH, no comments, no semicolons, no PRAGMA, no schema prefixes. Join ledger_sales.draft_id to drafts.id for anything about posts, channels or speakers.',
    'Give columns short plain names. Put the main number first. If the tables cannot answer it, set sql to null.',
    'Write "says" in plain words a 12-year-old knows. Never mention tables, columns, rows or SQL in it.',
  ].join('\n')
}

export type Answer =
  | { ok: true; says: string; unit: Unit; sql: string; columns: string[]; rows: Record<string, unknown>[]; receiptId: number }
  | { ok: false; why: string; sql: string | null; receiptId: number | null }

export async function askMoney(brandId: number, question: string): Promise<Answer> {
  const result = await askJson({
    brandId,
    slice: 'ledger',
    task: 'ledger.ask',
    prompt: questionPrompt(question),
    schema: QUESTION_SCHEMA,
    read: readQuestion,
    system: 'You turn a question about money into one safe SQLite SELECT for Lore, a Mac app. Answer only in the JSON shape given.',
  })
  if (!result.value) return { ok: false, why: result.error ?? 'No answer came back', sql: null, receiptId: result.receiptId }
  if (!result.value.sql) return { ok: false, why: result.value.says, sql: null, receiptId: result.receiptId }
  const guarded = guardSql(result.value.sql, brandId)
  if (!guarded.ok) return { ok: false, why: `Lore would not run it: ${guarded.reason}`, sql: result.value.sql, receiptId: result.receiptId }
  let rows: Record<string, unknown>[]
  try {
    rows = await platform().sql.select<Record<string, unknown>>(guarded.sql, guarded.params)
  } catch (error) {
    return { ok: false, why: error instanceof Error ? error.message : String(error), sql: guarded.shown, receiptId: result.receiptId }
  }
  const columns = rows.length ? Object.keys(rows[0]) : []
  if (!rows.length || rows.every((row) => Object.values(row).every((v) => v === null))) {
    return { ok: false, why: 'Nothing matched', sql: guarded.shown, receiptId: result.receiptId }
  }
  return { ok: true, says: result.value.says, unit: result.value.unit, sql: guarded.shown, columns, rows, receiptId: result.receiptId }
}
