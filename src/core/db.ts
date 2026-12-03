import { platform } from '../platform'
import { SLICE_SCHEMAS } from '../slices/schemas'

const NOW = "(strftime('%Y-%m-%dT%H:%M:%fZ','now'))"

export const DRAFT_KINDS = ['post', 'email', 'page', 'ad', 'video', 'reply', 'other'] as const
export const DRAFT_STATUSES = ['waiting', 'approved', 'rejected', 'scheduled', 'sent', 'failed'] as const

const list = (values: readonly string[]) => values.map((v) => `'${v}'`).join(', ')

export const CORE_SCHEMA: string[] = [
  `CREATE TABLE IF NOT EXISTS brands (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    url TEXT NOT NULL UNIQUE,
    created_at TEXT NOT NULL DEFAULT ${NOW},
    active INTEGER NOT NULL DEFAULT 0
  )`,
  `CREATE TABLE IF NOT EXISTS lore_changes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    brand_id INTEGER NOT NULL,
    file TEXT NOT NULL,
    before TEXT,
    after TEXT NOT NULL,
    reason TEXT,
    source TEXT NOT NULL,
    at TEXT NOT NULL DEFAULT ${NOW}
  )`,
  `CREATE TABLE IF NOT EXISTS drafts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    brand_id INTEGER NOT NULL,
    slice TEXT NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN (${list(DRAFT_KINDS)})),
    channel TEXT,
    speaker TEXT,
    title TEXT,
    body TEXT NOT NULL DEFAULT '',
    payload_json TEXT,
    status TEXT NOT NULL DEFAULT 'waiting' CHECK (status IN (${list(DRAFT_STATUSES)})),
    reason TEXT,
    critic_score REAL,
    created_at TEXT NOT NULL DEFAULT ${NOW},
    decided_at TEXT,
    scheduled_for TEXT,
    sent_at TEXT,
    external_id TEXT
  )`,
  'CREATE INDEX IF NOT EXISTS drafts_by_status ON drafts (status, brand_id)',
  `CREATE TABLE IF NOT EXISTS receipts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    brand_id INTEGER,
    slice TEXT NOT NULL,
    task TEXT NOT NULL,
    model TEXT,
    input_summary TEXT,
    output_summary TEXT,
    ok INTEGER NOT NULL,
    ms INTEGER,
    cost_usd REAL,
    parent_id INTEGER,
    at TEXT NOT NULL DEFAULT ${NOW}
  )`,
  `CREATE TABLE IF NOT EXISTS links (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    brand_id INTEGER NOT NULL,
    draft_id INTEGER,
    url TEXT NOT NULL,
    utm_source TEXT,
    utm_medium TEXT,
    utm_campaign TEXT,
    utm_content TEXT,
    created_at TEXT NOT NULL DEFAULT ${NOW}
  )`,
  `CREATE TABLE IF NOT EXISTS events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    brand_id INTEGER,
    kind TEXT NOT NULL,
    data_json TEXT,
    at TEXT NOT NULL DEFAULT ${NOW}
  )`,
  `CREATE TABLE IF NOT EXISTS rivals (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    brand_id INTEGER NOT NULL,
    name TEXT NOT NULL,
    url TEXT NOT NULL,
    why TEXT,
    ad_library_url TEXT,
    created_at TEXT NOT NULL DEFAULT ${NOW},
    UNIQUE (brand_id, url)
  )`,
]

export async function migrate(): Promise<void> {
  const sql = platform().sql
  for (const statement of CORE_SCHEMA) await sql.execute(statement)
  for (const [slice, statements] of Object.entries(SLICE_SCHEMAS)) {
    for (const statement of statements) {
      try {
        await sql.execute(statement)
      } catch (error) {
        // SQLite has no ADD COLUMN IF NOT EXISTS, so a column a live database already has is the only failure skipped.
        if (/duplicate column name/i.test(String(error))) continue
        throw new Error(`The ${slice} slice schema failed: ${error instanceof Error ? error.message : String(error)}`)
      }
    }
  }
}
export function whereSql(filters: [clause: string, value: unknown][]): { sql: string; params: unknown[] } {
  const used = filters.filter(([, value]) => value !== undefined && value !== null && value !== '')
  return { sql: used.length ? `WHERE ${used.map(([clause]) => clause).join(' AND ')}` : '', params: used.map(([, value]) => value) }
}
