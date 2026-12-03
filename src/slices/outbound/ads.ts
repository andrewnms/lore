import { askJson } from '../../core/ai'
import { getBrand } from '../../core/brands'
import { addDraft, assertApproved, getDraft, listDrafts, type Draft } from '../../core/drafts'
import { listEvents } from '../../core/events'
import { listLinks, trackedLink, withUtm } from '../../core/links'
import { isRecord, readEnum, readList, readNumber, readString } from '../../core/read'
import { platform } from '../../platform'
import { parseCsv, slug, toCsv } from './csv'
import { askChecked, exportDir, localDay, neverSayFor, SLICE } from './emails'

export const PLACES = ['google', 'meta', 'linkedin', 'tiktok'] as const
export type Place = (typeof PLACES)[number]
export const PLACE_NAMES: Record<Place, string> = { google: 'Google', meta: 'Meta', linkedin: 'LinkedIn', tiktok: 'TikTok' }
export const BUTTONS = ['Learn more', 'Sign up', 'Download', 'Subscribe'] as const
export type AdButton = (typeof BUTTONS)[number]

export interface Ad {
  audience: string
  hook: string
  text: string
  headline: string
  button: AdButton
}

type AdField = 'hook' | 'text' | 'headline'

export const LIMITS: Record<Place, Partial<Record<AdField, { limit: number; label: string }>>> = {
  google: { headline: { limit: 30, label: 'Headline' }, hook: { limit: 90, label: 'Description 1' }, text: { limit: 90, label: 'Description 2' } },
  meta: { text: { limit: 125, label: 'Primary text' }, headline: { limit: 40, label: 'Headline' } },
  linkedin: { text: { limit: 150, label: 'Introductory text' }, headline: { limit: 70, label: 'Headline' } },
  tiktok: { hook: { limit: 100, label: 'Ad text' } },
}

export function tooLong(ad: Ad, place: Place): string[] {
  return Object.entries(LIMITS[place]).flatMap(([field, rule]) => {
    const length = [...ad[field as AdField]].length
    return rule && length > rule.limit ? [`${rule.label} is ${length} letters, ${PLACE_NAMES[place]} allows ${rule.limit}`] : []
  })
}

export const fitsPlaces = (ad: Ad) => PLACES.filter((place) => !tooLong(ad, place).length)

const adSchema = {
  type: 'object',
  required: ['audience', 'hook', 'text', 'headline', 'button'],
  properties: {
    audience: { type: 'string' },
    hook: { type: 'string' },
    text: { type: 'string' },
    headline: { type: 'string' },
    button: { type: 'string', enum: [...BUTTONS] },
  },
}

export const ADS_SCHEMA = { type: 'object', required: ['ads'], properties: { ads: { type: 'array', minItems: 10, maxItems: 10, items: adSchema } } }

export function readAd(value: unknown): Ad | null {
  if (!isRecord(value)) return null
  const audience = readString(value.audience, 120)
  const hook = readString(value.hook, 400)
  const text = readString(value.text, 600)
  const headline = readString(value.headline, 200)
  const button = readEnum(value.button, BUTTONS)
  return audience && hook && text && headline && button ? { audience, hook, text, headline, button } : null
}

export function readAds(value: unknown): Ad[] | null {
  if (!isRecord(value)) return null
  const ads = readList(value.ads, readAd)
  return ads.length >= 6 ? ads : null
}

export const adTexts = (ads: Ad[]) => ads.flatMap((a) => [a.hook, a.text, a.headline])

export function adsPrompt(idea: string, brandName: string): string {
  return `Write ten paid ads for ${brandName}, each for a different group of people, to test which group answers best.

Start from this: ${idea}

Each ad:
- audience: who it is for, a few words ("founders of 10-person agencies").
- hook: the first line that stops the scroll. At most 90 letters.
- text: the main text. At most 90 letters.
- headline: at most 30 letters.
- button: one of ${BUTTONS.join(', ')}.

Count the letters. Google cuts headlines at 30 and descriptions at 90. Use only facts from the Lore. No links: Lore adds them.`
}

export async function writeAds(brandId: number, idea: string, signal?: AbortSignal) {
  const brand = await getBrand(brandId)
  const phrases = await neverSayFor(brandId)
  let last: Ad[] | null = null
  const result = await askChecked(
    phrases,
    async (fix) => {
      const longFix = last && last.some((ad) => fitsPlaces(ad).length < PLACES.length) ? `\n\nSome ads were too long last time:\n${last.flatMap((ad) => PLACES.flatMap((p) => tooLong(ad, p))).join('\n')}` : ''
      const answer = await askJson({ brandId, slice: SLICE, task: 'outbound.ads', prompt: adsPrompt(idea, brand?.name ?? 'the Brand') + fix + longFix, schema: ADS_SCHEMA, read: readAds, timeoutMs: 180_000, signal })
      last = answer.value
      return answer
    },
    adTexts,
  )
  return result
}

export interface AdPayload extends Ad {
  why: string
  idea: string
  batch: string
  cohort: string
}

export function readAdPayload(value: unknown): AdPayload | null {
  const ad = readAd(value)
  if (!ad || !isRecord(value)) return null
  const batch = readString(value.batch)
  const cohort = readString(value.cohort)
  return batch && cohort ? { ...ad, batch, cohort, why: readString(value.why) ?? '', idea: readString(value.idea) ?? '' } : null
}

export const adBody = (ad: Ad) => `${ad.hook}\n\n${ad.text}\n\n${ad.headline}\n[${ad.button}]`

export async function saveAds(brandId: number, idea: string, ads: Ad[], why: string): Promise<number[]> {
  const brand = await getBrand(brandId)
  const batch = new Date().toISOString()
  const campaign = `ads-${localDay(batch)}-${slug(idea, 24)}`
  const ids: number[] = []
  for (const [i, ad] of ads.entries()) {
    const cohort = `cohort-${i + 1}-${slug(ad.audience, 30)}`
    const payload: AdPayload = { ...ad, why, idea, batch, cohort }
    const id = await addDraft({ brandId, slice: SLICE, kind: 'ad', channel: 'ads', title: ad.headline, body: adBody(ad), payload })
    for (const place of PLACES) if (brand) await trackedLink(brandId, id, brand.url, { source: place, medium: 'paid', campaign, content: cohort })
    ids.push(id)
  }
  return ids
}

export async function latestAds(brandId: number): Promise<{ draft: Draft; ad: AdPayload }[]> {
  const read = (await listDrafts({ brandId, slice: SLICE, kind: 'ad' }))
    .map((draft) => ({ draft, ad: readAdPayload(draft.payload) }))
    .filter((d): d is { draft: Draft; ad: AdPayload } => !!d.ad)
  if (!read.length) return []
  const latest = read.reduce((a, b) => (a.ad.batch > b.ad.batch ? a : b)).ad.batch
  return read.filter((d) => d.ad.batch === latest).sort((a, b) => a.draft.id - b.draft.id)
}

export async function adStarts(brandId: number): Promise<{ winner: Draft | null; post: Draft | null }> {
  const [win] = await listEvents({ brandId, kind: 'winner', limit: 1 })
  const winnerId = isRecord(win?.data) ? readNumber(win.data.draftId) : null
  const winner = winnerId ? await getDraft(winnerId) : null
  const [post] = await listDrafts({ brandId, kind: 'post', status: 'approved', limit: 1 })
  return { winner, post: post ?? null }
}

const CTA: Record<Place, Record<AdButton, string>> = {
  google: { 'Learn more': 'Learn more', 'Sign up': 'Sign up', Download: 'Download', Subscribe: 'Subscribe' },
  meta: { 'Learn more': 'LEARN_MORE', 'Sign up': 'SIGN_UP', Download: 'DOWNLOAD', Subscribe: 'SUBSCRIBE' },
  linkedin: { 'Learn more': 'LEARN_MORE', 'Sign up': 'SIGN_UP', Download: 'DOWNLOAD', Subscribe: 'SUBSCRIBE' },
  tiktok: { 'Learn more': 'Learn more', 'Sign up': 'Sign up', Download: 'Download', Subscribe: 'Subscribe' },
}

export interface ReadyAd extends AdPayload {
  links: Partial<Record<Place, string>>
}

export function placeCsv(place: Place, brandName: string, ads: ReadyAd[]): { csv: string; skipped: number } {
  const fit = ads.filter((ad) => !tooLong(ad, place).length && ad.links[place])
  const campaign = `${brandName} - Lore test ${ads[0] ? localDay(ads[0].batch) : ''}`
  const rows: (string | number)[][] =
    place === 'google'
      ? [
          ['Campaign', 'Ad group', 'Ad type', 'Headline 1', 'Headline 2', 'Headline 3', 'Description 1', 'Description 2', 'Final URL'],
          ...fit.map((ad) => [campaign, ad.cohort, 'Responsive search ad', ad.headline, brandName.slice(0, 30), CTA.google[ad.button], ad.hook, ad.text, ad.links.google ?? '']),
        ]
      : place === 'meta'
        ? [
            ['Campaign Name', 'Ad Set Name', 'Ad Name', 'Body', 'Title', 'Link', 'Call to Action'],
            ...fit.map((ad) => [campaign, ad.cohort, ad.cohort, ad.text, ad.headline, ad.links.meta ?? '', CTA.meta[ad.button]]),
          ]
        : place === 'linkedin'
          ? [
              ['Campaign Name', 'Ad Name', 'Introductory Text', 'Headline', 'Destination URL', 'Call to Action'],
              ...fit.map((ad) => [campaign, ad.cohort, ad.text, ad.headline, ad.links.linkedin ?? '', CTA.linkedin[ad.button]]),
            ]
          : [
              ['Campaign name', 'Ad group name', 'Ad name', 'Ad text', 'Call to action', 'URL'],
              ...fit.map((ad) => [campaign, ad.cohort, ad.cohort, ad.hook, CTA.tiktok[ad.button], ad.links.tiktok ?? '']),
            ]
  return { csv: toCsv(rows), skipped: ads.length - fit.length }
}

export async function exportAds(brandId: number, items: { draft: Draft; ad: AdPayload }[], into = 'exports') {
  const approved = items.filter((i) => ['approved', 'scheduled', 'failed'].includes(i.draft.status))
  if (!approved.length) throw new Error('None of these ads is checked yet. Say yes to them in Check first.')
  const brand = await getBrand(brandId)
  const links = await listLinks(brandId)
  const ready: ReadyAd[] = []
  for (const item of approved) {
    await assertApproved(item.draft.id)
    const mine = links.filter((l) => l.draftId === item.draft.id)
    const tagged = Object.fromEntries(
      mine.flatMap((l) =>
        l.utmSource && l.utmMedium && l.utmCampaign ? [[l.utmSource, withUtm(l.url, { source: l.utmSource, medium: l.utmMedium, campaign: l.utmCampaign, content: l.utmContent ?? '' })]] : [],
      ),
    )
    ready.push({ ...item.ad, links: tagged })
  }
  const dir = await exportDir(into, 'ads')
  const skipped: Partial<Record<Place, number>> = {}
  const files: string[] = []
  for (const place of PLACES) {
    const { csv, skipped: n } = placeCsv(place, brand?.name ?? 'Brand', ready)
    skipped[place] = n
    await platform().files.writeText(`${dir}/${place}-ads.csv`, csv)
    files.push(`${place}-ads.csv`)
  }
  return { folder: dir, files, skipped }
}

export type TermMark = 'buy' | 'waste' | 'unsure'

export interface SearchTerm {
  term: string
  clicks: number
  cost: number
  conversions: number
  mark: TermMark
  why: string
  by: 'rule' | 'ai'
}

const WASTE_WORDS = ['free', 'job', 'jobs', 'salary', 'career', 'careers', 'login', 'log in', 'sign in', 'what is', 'meaning', 'definition', 'pdf', 'course', 'tutorial', 'internship', 'reddit', 'download crack']
const BUY_WORDS = ['price', 'pricing', 'cost', 'buy', 'vs', 'alternative', 'alternatives', 'demo', 'trial', 'best', 'software', 'tool', 'for teams', 'for agencies', 'subscription', 'plan', 'plans']

const has = (term: string, words: string[]) => words.find((w) => new RegExp(`(^|\\s)${w}(\\s|$)`).test(term))
const num = (text: string | undefined) => {
  const n = Number((text ?? '').replace(/[^0-9.-]/g, ''))
  return Number.isFinite(n) ? n : 0
}

export function readSearchTerms(text: string): SearchTerm[] | null {
  const rows = parseCsv(text)
  const headAt = rows.findIndex((r) => r.some((c) => /^search term$/i.test(c.trim())))
  if (headAt < 0) return null
  const head = rows[headAt].map((h) => h.trim().toLowerCase())
  const at = (names: string[]) => head.findIndex((h) => names.includes(h))
  const col = { term: at(['search term']), clicks: at(['clicks']), cost: at(['cost']), conv: at(['conversions', 'conv.', 'all conv.']) }
  return rows
    .slice(headAt + 1)
    .filter((r) => r[col.term]?.trim() && !/^total/i.test(r[0] ?? '') && !/^total/i.test(r[col.term] ?? ''))
    .map((r) => markByRule({ term: r[col.term].trim().toLowerCase(), clicks: num(r[col.clicks]), cost: num(r[col.cost]), conversions: num(r[col.conv]) }))
}

export function markByRule(t: { term: string; clicks: number; cost: number; conversions: number }): SearchTerm {
  if (t.conversions > 0) return { ...t, mark: 'buy', why: `It brought ${t.conversions} sign-up${t.conversions === 1 ? '' : 's'} or sale${t.conversions === 1 ? '' : 's'}`, by: 'rule' }
  const waste = has(t.term, WASTE_WORDS)
  if (waste) return { ...t, mark: 'waste', why: `"${waste}" means they are not looking to buy`, by: 'rule' }
  if (t.clicks >= 15) return { ...t, mark: 'waste', why: `${t.clicks} clicks and nobody signed up`, by: 'rule' }
  const buy = has(t.term, BUY_WORDS)
  if (buy) return { ...t, mark: 'buy', why: `"${buy}" means they are comparing or ready to pay`, by: 'rule' }
  return { ...t, mark: 'unsure', why: '', by: 'rule' }
}

export const TERMS_SCHEMA = {
  type: 'object',
  required: ['terms'],
  properties: {
    terms: {
      type: 'array',
      items: { type: 'object', required: ['term', 'mark', 'why'], properties: { term: { type: 'string' }, mark: { type: 'string', enum: ['buy', 'waste'] }, why: { type: 'string' } } },
    },
  },
}

export function readTermMarks(value: unknown): { term: string; mark: 'buy' | 'waste'; why: string }[] | null {
  if (!isRecord(value)) return null
  const marks = readList(value.terms, (t) => {
    if (!isRecord(t)) return null
    const term = readString(t.term)
    const mark = readEnum(t.mark, ['buy', 'waste'] as const)
    const why = readString(t.why, 200)
    return term && mark && why ? { term: term.toLowerCase(), mark, why } : null
  }, 500)
  return Array.isArray(value.terms) ? marks : null
}

export async function checkSearchTerms(brandId: number, text: string): Promise<{ terms: SearchTerm[] | null; error: string | null }> {
  const terms = readSearchTerms(text)
  if (!terms) return { terms: null, error: 'Lore could not find a "Search term" column. Paste the search terms report from Google Ads.' }
  const unsure = terms.filter((t) => t.mark === 'unsure')
  if (!unsure.length) return { terms, error: null }
  const answer = await askJson({
    brandId,
    slice: SLICE,
    task: 'outbound.search-terms',
    prompt: `These Google Ads searches led to clicks on the Brand's ads. For each, say "buy" if the person searching could pay for what the Brand sells soon, or "waste" if not. Give one short plain reason.\n\n${unsure.map((t) => `- ${t.term} (${t.clicks} clicks, $${t.cost})`).join('\n')}`,
    schema: TERMS_SCHEMA,
    read: readTermMarks,
    model: 'haiku',
  })
  const marks = new Map((answer.value ?? []).map((m) => [m.term, m]))
  return {
    terms: terms.map((t) => {
      const m = t.mark === 'unsure' ? marks.get(t.term) : undefined
      return m ? { ...t, mark: m.mark, why: m.why, by: 'ai' } : t
    }),
    error: answer.error,
  }
}
