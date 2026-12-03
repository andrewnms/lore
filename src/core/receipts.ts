import { platform } from '../platform'
import { whereSql } from './db'

export interface Receipt {
  id: number
  brandId: number | null
  slice: string
  task: string
  model: string | null
  inputSummary: string | null
  outputSummary: string | null
  ok: boolean
  ms: number | null
  costUsd: number | null
  parentId: number | null
  at: string
}

export interface NewReceipt {
  brandId?: number | null
  slice: string
  task: string
  model?: string | null
  inputSummary?: string | null
  outputSummary?: string | null
  ok: boolean
  ms?: number | null
  costUsd?: number | null
  parentId?: number | null
}

type Row = Record<string, unknown>

function toReceipt(row: Row): Receipt {
  return {
    id: Number(row.id),
    brandId: row.brand_id == null ? null : Number(row.brand_id),
    slice: String(row.slice),
    task: String(row.task),
    model: (row.model as string | null) ?? null,
    inputSummary: (row.input_summary as string | null) ?? null,
    outputSummary: (row.output_summary as string | null) ?? null,
    ok: Boolean(row.ok),
    ms: row.ms == null ? null : Number(row.ms),
    costUsd: row.cost_usd == null ? null : Number(row.cost_usd),
    parentId: row.parent_id == null ? null : Number(row.parent_id),
    at: String(row.at),
  }
}

export async function addReceipt(receipt: NewReceipt): Promise<number> {
  const { lastInsertId } = await platform().sql.execute(
    `INSERT INTO receipts (brand_id, slice, task, model, input_summary, output_summary, ok, ms, cost_usd, parent_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      receipt.brandId ?? null,
      receipt.slice,
      receipt.task,
      receipt.model ?? null,
      receipt.inputSummary ?? null,
      receipt.outputSummary ?? null,
      receipt.ok ? 1 : 0,
      receipt.ms ?? null,
      receipt.costUsd ?? null,
      receipt.parentId ?? null,
    ],
  )
  return Number(lastInsertId)
}

export async function getReceipt(id: number): Promise<Receipt | null> {
  const [row] = await platform().sql.select<Row>('SELECT * FROM receipts WHERE id = ?', [id])
  return row ? toReceipt(row) : null
}

export async function listReceipts(filter: { brandId?: number; slice?: string; limit?: number } = {}): Promise<Receipt[]> {
  const where = whereSql([['brand_id = ?', filter.brandId], ['slice = ?', filter.slice]])
  const rows = await platform().sql.select<Row>(`SELECT * FROM receipts ${where.sql} ORDER BY id DESC LIMIT ?`, [
    ...where.params,
    filter.limit ?? 100,
  ])
  return rows.map(toReceipt)
}
