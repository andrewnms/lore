import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { platform } from '../platform'
import { normalizeUrl } from './url'

export interface Brand {
  id: number
  name: string
  url: string
  createdAt: string
  active: boolean
}

type Row = Record<string, unknown>

function toBrand(row: Row): Brand {
  return { id: Number(row.id), name: String(row.name), url: String(row.url), createdAt: String(row.created_at), active: Boolean(row.active) }
}

export async function listBrands(): Promise<Brand[]> {
  return (await platform().sql.select<Row>('SELECT * FROM brands ORDER BY name COLLATE NOCASE')).map(toBrand)
}

export async function getBrand(id: number): Promise<Brand | null> {
  const [row] = await platform().sql.select<Row>('SELECT * FROM brands WHERE id = ?', [id])
  return row ? toBrand(row) : null
}

export async function activeBrand(): Promise<Brand | null> {
  const [row] = await platform().sql.select<Row>('SELECT * FROM brands ORDER BY active DESC, id ASC LIMIT 1')
  return row ? toBrand(row) : null
}

export async function setActiveBrand(id: number): Promise<void> {
  await platform().sql.execute('UPDATE brands SET active = CASE WHEN id = ? THEN 1 ELSE 0 END', [id])
}

const NO_SITE = 'lore://no-site/'

export function brandSite(brand: Pick<Brand, 'url'>): string | null {
  return brand.url.startsWith(NO_SITE) ? null : brand.url
}

export async function addBrand(input: { name: string; url: string | null; activate?: boolean }): Promise<Brand> {
  const url = input.url === null ? `${NO_SITE}${crypto.randomUUID()}` : normalizeUrl(input.url)
  await platform().sql.execute('INSERT INTO brands (name, url) VALUES (?, ?) ON CONFLICT (url) DO NOTHING', [input.name.trim(), url])
  const [row] = await platform().sql.select<Row>('SELECT * FROM brands WHERE url = ?', [url])
  const brand = toBrand(row)
  if (input.activate === false) return brand
  await setActiveBrand(brand.id)
  return { ...brand, active: true }
}

export async function renameBrand(id: number, name: string): Promise<void> {
  await platform().sql.execute('UPDATE brands SET name = ? WHERE id = ?', [name.trim(), id])
}

interface BrandState {
  ready: boolean
  brand: Brand | null
  brands: Brand[]
  setActive(id: number): Promise<void>
  refresh(): Promise<void>
}

const BrandContext = createContext<BrandState | null>(null)

export function BrandProvider({ children }: { children: ReactNode }) {
  const [brands, setBrands] = useState<Brand[]>([])
  const [ready, setReady] = useState(false)
  const refresh = useCallback(async () => {
    setBrands(await listBrands())
    setReady(true)
  }, [])
  const setActive = useCallback(
    async (id: number) => {
      await setActiveBrand(id)
      await refresh()
    },
    [refresh],
  )
  useEffect(() => {
    void refresh()
  }, [refresh])
  const value = useMemo<BrandState>(
    () => ({ ready, brands, brand: brands.find((b) => b.active) ?? brands[0] ?? null, setActive, refresh }),
    [ready, brands, setActive, refresh],
  )
  return <BrandContext.Provider value={value}>{children}</BrandContext.Provider>
}

export function useBrand(): BrandState {
  const state = useContext(BrandContext)
  if (!state) throw new Error('useBrand needs a BrandProvider above it')
  return state
}
