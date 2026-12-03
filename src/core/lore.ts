import { platform } from '../platform'
import { brandSite, getBrand } from './brands'
import { whereSql } from './db'
import { isRecord, readJson, readList, readString } from './read'

export const LORE_FILES = ['LORE.md', 'VOICE.md', 'DO_NOT_SAY.md', 'BRAND.lock.json'] as const
export type LoreFile = (typeof LORE_FILES)[number]
export type Lore = Record<LoreFile, string>

export const LORE_PART_NAMES: Record<LoreFile, string> = {
  'LORE.md': 'Story',
  'VOICE.md': 'Voice',
  'DO_NOT_SAY.md': 'Never-say list',
  'BRAND.lock.json': 'Brand lock',
}

export interface BrandLock {
  logo: string | null
  colors: { name: string; hex: string }[]
  fonts: { role: string; family: string }[]
}

export const COPY_DIFFS_HEADING = '## Copy diffs'

export function loreDir(brandId: number): string {
  return `brands/${brandId}`
}

export async function readLore(brandId: number): Promise<Lore> {
  const files = platform().files
  const texts = await Promise.all(LORE_FILES.map((file) => files.readText(`${loreDir(brandId)}/${file}`)))
  return Object.fromEntries(LORE_FILES.map((file, i) => [file, texts[i] ?? ''])) as Lore
}

export async function writeLoreFile(brandId: number, file: LoreFile, text: string, reason: string, source: string): Promise<number | null> {
  const path = `${loreDir(brandId)}/${file}`
  const before = await platform().files.readText(path)
  if (before === text) return null
  await platform().files.writeText(path, text)
  const { lastInsertId } = await platform().sql.execute(
    'INSERT INTO lore_changes (brand_id, file, before, after, reason, source) VALUES (?, ?, ?, ?, ?, ?)',
    [brandId, file, before, text, reason, source],
  )
  return Number(lastInsertId)
}

export interface LoreChange {
  id: number
  brandId: number
  file: LoreFile
  before: string | null
  after: string
  reason: string | null
  source: string
  at: string
}

export async function listLoreChanges(brandId: number, file?: LoreFile, filter: { since?: string; limit?: number } = {}): Promise<LoreChange[]> {
  const where = whereSql([['brand_id = ?', brandId], ['file = ?', file], ['at >= ?', filter.since]])
  const rows = await platform().sql.select<Record<string, unknown>>(`SELECT * FROM lore_changes ${where.sql} ORDER BY id DESC LIMIT ?`, [
    ...where.params,
    filter.limit ?? -1,
  ])
  return rows.map((row) => ({
    id: Number(row.id),
    brandId: Number(row.brand_id),
    file: row.file as LoreFile,
    before: (row.before as string | null) ?? null,
    after: String(row.after),
    reason: (row.reason as string | null) ?? null,
    source: String(row.source),
    at: String(row.at),
  }))
}

export function readBrandLock(text: string): BrandLock | null {
  const value = readJson(text)
  if (!isRecord(value)) return null
  return {
    logo: readString(value.logo),
    colors: readList(value.colors, (c) => {
      if (!isRecord(c)) return null
      const name = readString(c.name)
      const hex = readString(c.hex)
      return name && hex && /^#[0-9a-f]{3,8}$/i.test(hex) ? { name, hex } : null
    }),
    fonts: readList(value.fonts, (f) => {
      if (!isRecord(f)) return null
      const role = readString(f.role)
      const family = readString(f.family)
      return role && family ? { role, family } : null
    }),
  }
}

export async function loreForPrompt(brandId: number): Promise<string> {
  const [brand, lore] = await Promise.all([getBrand(brandId), readLore(brandId)])
  const part = (title: string, text: string) => `## ${title}\n${text.trim() || '(not written yet)'}`
  return [
    `<lore brand="${brand?.name ?? brandId}" site="${(brand && brandSite(brand)) ?? ''}">`,
    ...LORE_FILES.map((file) => part(LORE_PART_NAMES[file], lore[file])),
    '</lore>',
  ].join('\n\n')
}
