import { platform } from '../platform'
import { normalizeUrl } from './url'

export interface Rival {
  id: number
  brandId: number
  name: string
  url: string
  why: string | null
  adLibraryUrl: string | null
  createdAt: string
}

type Row = Record<string, unknown>

function toRival(row: Row): Rival {
  return {
    id: Number(row.id),
    brandId: Number(row.brand_id),
    name: String(row.name),
    url: String(row.url),
    why: (row.why as string | null) ?? null,
    adLibraryUrl: (row.ad_library_url as string | null) ?? null,
    createdAt: String(row.created_at),
  }
}

export async function addRival(input: { brandId: number; name: string; url: string; why?: string | null; adLibraryUrl?: string | null }): Promise<Rival> {
  const url = normalizeUrl(input.url)
  await platform().sql.execute(
    `INSERT INTO rivals (brand_id, name, url, why, ad_library_url) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT (brand_id, url) DO UPDATE SET
       name = excluded.name,
       why = COALESCE(excluded.why, rivals.why),
       ad_library_url = COALESCE(excluded.ad_library_url, rivals.ad_library_url)`,
    [input.brandId, input.name.trim(), url, input.why ?? null, input.adLibraryUrl ?? null],
  )
  const [row] = await platform().sql.select<Row>('SELECT * FROM rivals WHERE brand_id = ? AND url = ?', [input.brandId, url])
  return toRival(row)
}

export async function listRivals(brandId: number): Promise<Rival[]> {
  return (await platform().sql.select<Row>('SELECT * FROM rivals WHERE brand_id = ? ORDER BY id', [brandId])).map(toRival)
}

export async function removeRival(id: number): Promise<void> {
  await platform().sql.execute('DELETE FROM rivals WHERE id = ?', [id])
}
