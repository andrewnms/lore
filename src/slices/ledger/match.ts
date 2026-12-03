export interface LinkForMatch {
  id: number
  draftId: number | null
  url: string
  utmCampaign: string | null
  utmContent: string | null
}

export interface SaleTags {
  utmCampaign: string | null
  utmContent: string | null
  landing: string | null
}

export type Rule = 'tag' | 'landing' | 'none'

export interface Match {
  draftId: number | null
  linkId: number | null
  rule: Rule
}

const NONE: Match = { draftId: null, linkId: null, rule: 'none' }

export function pageKey(url: string): string | null {
  const text = url.trim()
  if (!text) return null
  try {
    const parsed = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `https://${text.replace(/^\/+/, '')}`)
    const host = parsed.hostname.toLowerCase().replace(/^www\./, '')
    const path = decodeURIComponent(parsed.pathname).replace(/\/+$/, '').toLowerCase()
    return `${host}${path}`
  } catch {
    return null
  }
}

function onePost(links: LinkForMatch[]): Match | null {
  const drafts = new Set(links.map((l) => l.draftId))
  if (links.length === 0 || drafts.size !== 1) return null
  const [draftId] = drafts
  return draftId == null ? null : { draftId, linkId: links[0].id, rule: 'tag' }
}

function byTag(value: string | null, field: 'utmCampaign' | 'utmContent', links: LinkForMatch[], draftIds: Set<number>): Match | null {
  const tag = value?.trim().toLowerCase()
  if (!tag) return null
  const named = tag.match(/^draft-(\d+)$/)
  if (named && draftIds.has(Number(named[1]))) {
    const draftId = Number(named[1])
    return { draftId, linkId: links.find((l) => l.draftId === draftId)?.id ?? null, rule: 'tag' }
  }
  return onePost(links.filter((l) => l[field]?.toLowerCase() === tag))
}

export function matchSale(sale: SaleTags, links: LinkForMatch[], draftIds: Set<number>): Match {
  const tagged = byTag(sale.utmContent, 'utmContent', links, draftIds) ?? byTag(sale.utmCampaign, 'utmCampaign', links, draftIds)
  if (tagged) return tagged
  const page = sale.landing ? pageKey(sale.landing) : null
  if (page) {
    const landed = onePost(links.filter((l) => pageKey(l.url) === page))
    if (landed) return { ...landed, rule: 'landing' }
  }
  return NONE
}
