import { platform } from '../platform'

export interface UtmTags {
  source: string
  medium: string
  campaign: string
  content?: string
}

export interface TrackedLink {
  id: number
  brandId: number
  draftId: number | null
  url: string
  utmSource: string | null
  utmMedium: string | null
  utmCampaign: string | null
  utmContent: string | null
  createdAt: string
}

export function withUtm(url: string, tags: Required<UtmTags>): string {
  const tagged = new URL(url)
  tagged.searchParams.set('utm_source', tags.source)
  tagged.searchParams.set('utm_medium', tags.medium)
  tagged.searchParams.set('utm_campaign', tags.campaign)
  if (tags.content) tagged.searchParams.set('utm_content', tags.content)
  return tagged.toString()
}

export async function trackedLink(brandId: number, draftId: number | null, url: string, tags: UtmTags): Promise<string> {
  const content = tags.content ?? (draftId != null ? `draft-${draftId}` : '')
  const tagged = withUtm(url, { ...tags, content })
  await platform().sql.execute(
    'INSERT INTO links (brand_id, draft_id, url, utm_source, utm_medium, utm_campaign, utm_content) VALUES (?, ?, ?, ?, ?, ?, ?)',
    [brandId, draftId, url, tags.source, tags.medium, tags.campaign, content || null],
  )
  return tagged
}

export async function listLinks(brandId: number): Promise<TrackedLink[]> {
  const rows = await platform().sql.select<Record<string, unknown>>('SELECT * FROM links WHERE brand_id = ? ORDER BY id DESC', [brandId])
  return rows.map((row) => ({
    id: Number(row.id),
    brandId: Number(row.brand_id),
    draftId: row.draft_id == null ? null : Number(row.draft_id),
    url: String(row.url),
    utmSource: (row.utm_source as string | null) ?? null,
    utmMedium: (row.utm_medium as string | null) ?? null,
    utmCampaign: (row.utm_campaign as string | null) ?? null,
    utmContent: (row.utm_content as string | null) ?? null,
    createdAt: String(row.created_at),
  }))
}
