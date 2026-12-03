import { platform } from '../platform'
import { whereSql } from './db'
import { readJson } from './read'

export interface LoreEvent {
  id: number
  brandId: number | null
  kind: string
  data: unknown
  at: string
}

type Row = Record<string, unknown>

export async function addEvent(brandId: number | null, kind: string, data: unknown, at?: string): Promise<number> {
  const { lastInsertId } = at
    ? await platform().sql.execute('INSERT INTO events (brand_id, kind, data_json, at) VALUES (?, ?, ?, ?)', [brandId, kind, JSON.stringify(data ?? null), at])
    : await platform().sql.execute('INSERT INTO events (brand_id, kind, data_json) VALUES (?, ?, ?)', [brandId, kind, JSON.stringify(data ?? null)])
  return Number(lastInsertId)
}

export async function listEvents(filter: { brandId?: number; kind?: string; since?: string; limit?: number } = {}): Promise<LoreEvent[]> {
  const where = whereSql([['brand_id = ?', filter.brandId], ['kind = ?', filter.kind], ['at >= ?', filter.since]])
  const rows = await platform().sql.select<Row>(`SELECT * FROM events ${where.sql} ORDER BY at DESC, id DESC LIMIT ?`, [
    ...where.params,
    filter.limit ?? 500,
  ])
  return rows.map((row) => ({
    id: Number(row.id),
    brandId: row.brand_id == null ? null : Number(row.brand_id),
    kind: String(row.kind),
    data: readJson(row.data_json as string | null),
    at: String(row.at),
  }))
}
