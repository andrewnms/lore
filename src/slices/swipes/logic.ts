import { isRecord, readEnum, readList, readNumber, readString } from '../../core/read'

export const SOURCES = ['ad_library', 'tiktok', 'instagram', 'x', 'linkedin', 'youtube', 'reddit', 'page', 'text', 'picture'] as const
export type Source = (typeof SOURCES)[number]

export const SOURCE_WORDS: Record<Source, string> = {
  ad_library: 'An ad library',
  tiktok: 'TikTok',
  instagram: 'Instagram',
  x: 'X',
  linkedin: 'LinkedIn',
  youtube: 'YouTube',
  reddit: 'Reddit',
  page: 'A web page',
  text: 'Pasted words',
  picture: 'A dropped picture',
}

export const ORIGINS = ['saved', 'rival', 'outlier', 'asking'] as const
export type Origin = (typeof ORIGINS)[number]

export const ORIGIN_WORDS: Record<Origin, string> = {
  saved: 'Saved by you',
  rival: 'New from a rival',
  outlier: 'Did great',
  asking: 'Someone is asking',
}

export const AD_KINDS = ['ugc', 'founder', 'carousel', 'static', 'demo', 'meme', 'testimonial', 'other'] as const
export type AdKind = (typeof AD_KINDS)[number]

export const AD_KIND_WORDS: Record<AdKind, string> = {
  ugc: 'A real person filming',
  founder: 'The boss talking',
  carousel: 'Slides to swipe',
  static: 'One picture',
  demo: 'Showing it work',
  meme: 'A joke',
  testimonial: 'A happy customer',
  other: 'Something else',
}

export const kindLine = (kind: AdKind, angle: string) => (kind === 'other' ? angle.trim() || 'A web page' : `${AD_KIND_WORDS[kind]}. ${angle}`)

export function isLink(text: string): boolean {
  const value = text.trim()
  if (/\s/.test(value)) return false
  try {
    const url = new URL(/^https?:\/\//i.test(value) ? value : `https://${value}`)
    return url.hostname.includes('.')
  } catch {
    return false
  }
}

export function linkSource(link: string): Source {
  let url: URL
  try {
    url = new URL(/^https?:\/\//i.test(link.trim()) ? link.trim() : `https://${link.trim()}`)
  } catch {
    return 'text'
  }
  const host = url.hostname.toLowerCase().replace(/^(www|m|mobile)\./, '')
  const is = (domain: string) => host === domain || host.endsWith(`.${domain}`)
  if ((is('facebook.com') && url.pathname.startsWith('/ads/library')) || is('adstransparency.google.com') || (is('linkedin.com') && url.pathname.startsWith('/ad-library')) || is('library.tiktok.com')) return 'ad_library'
  if (is('tiktok.com')) return 'tiktok'
  if (is('instagram.com')) return 'instagram'
  if (is('x.com') || is('twitter.com')) return 'x'
  if (is('linkedin.com')) return 'linkedin'
  if (is('youtube.com') || is('youtu.be')) return 'youtube'
  if (is('reddit.com')) return 'reddit'
  return 'page'
}

export function oembedUrl(link: string, source: Source): string | null {
  const url = encodeURIComponent(link)
  if (source === 'tiktok') return `https://www.tiktok.com/oembed?url=${encodeURIComponent(link.replace('/photo/', '/video/'))}`
  if (source === 'youtube') return `https://www.youtube.com/oembed?format=json&url=${url}`
  if (source === 'x') return `https://publish.twitter.com/oembed?omit_script=1&url=${url}`
  return null
}

export interface PageFacts {
  title: string | null
  description: string | null
  image: string | null
  text: string
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'", '#x27': "'" }

export function decodeEntities(text: string): string {
  return text
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCodePoint(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, code: string) => String.fromCodePoint(parseInt(code, 16)))
    .replace(/&([a-z0-9#]+);/gi, (match, name: string) => ENTITIES[name.toLowerCase()] ?? match)
}

function attr(tag: string, name: string): string | null {
  const match = tag.match(new RegExp(`\\b${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i'))
  return match ? (match[2] ?? match[3] ?? match[4] ?? null) : null
}

function clean(text: string | null | undefined): string | null {
  const value = text ? decodeEntities(text).replace(/\s+/g, ' ').trim() : ''
  return value || null
}

export function plainText(html: string, max = 4000): string {
  return (
    clean(
      html
        .replace(/<(script|style|noscript|svg|template)[\s\S]*?<\/\1>/gi, ' ')
        .replace(/<[^>]+>/g, ' '),
    ) ?? ''
  ).slice(0, max)
}

export function readPage(html: string, baseUrl: string): PageFacts {
  const meta = new Map<string, string>()
  for (const tag of html.match(/<meta\b[^>]*>/gi) ?? []) {
    const key = (attr(tag, 'property') ?? attr(tag, 'name') ?? attr(tag, 'itemprop'))?.toLowerCase()
    const content = attr(tag, 'content')
    if (key && content && !meta.has(key)) meta.set(key, content)
  }
  const titleTag = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]
  const rawImage = meta.get('og:image') ?? meta.get('og:image:url') ?? meta.get('twitter:image') ?? meta.get('twitter:image:src') ?? meta.get('image')
  let image: string | null = null
  if (rawImage) {
    try {
      image = new URL(decodeEntities(rawImage), baseUrl).toString()
    } catch {
      image = null
    }
  }
  return {
    title: clean(meta.get('og:title') ?? meta.get('twitter:title') ?? titleTag),
    description: clean(meta.get('og:description') ?? meta.get('twitter:description') ?? meta.get('description')),
    image,
    text: plainText(html.match(/<body[\s\S]*<\/body>/i)?.[0] ?? html),
  }
}

const EMPTY_TITLES = /^(tiktok( - make your day)?|instagram|x|twitter|linkedin|youtube|facebook|reddit|just a moment\.*|access denied|log in.*|sign in.*)$/i

export function usefulFacts(facts: PageFacts): PageFacts | null {
  const title = facts.title && !EMPTY_TITLES.test(facts.title) ? facts.title : null
  if (!title && !facts.description && facts.text.length < 200) return null
  return { ...facts, title }
}

export function readOembed(value: unknown): PageFacts | null {
  if (!isRecord(value)) return null
  const html = readString(value.html)
  const title = readString(value.title) ?? (html ? plainText(html, 400) : null)
  if (!title) return null
  const author = readString(value.author_name)
  return {
    title: author && !title.includes(author) ? `${author}: ${title}` : title,
    description: (html && plainText(html, 600)) || null,
    image: readString(value.thumbnail_url),
    text: '',
  }
}

export interface Teardown {
  name: string
  line: string
  hook: string
  kind: AdKind
  angle: string
  cta: string
  why: string
  take: string
  seen: boolean
}

export const TEARDOWN_SCHEMA = {
  type: 'object',
  properties: {
    name: { type: 'string', description: 'Who made it: the brand, company or creator name, 1 to 3 words' },
    line: { type: 'string', description: 'Its main line, as it says it, under 14 words' },
    hook: { type: 'string', description: 'The first thing that grabs you, in plain words, one sentence' },
    kind: { type: 'string', enum: [...AD_KINDS] },
    angle: { type: 'string', description: 'The idea it sells on, in plain words, one sentence' },
    cta: { type: 'string', description: 'What it asks you to do next' },
    why: { type: 'string', description: 'Why it works, one sentence a 12-year-old understands' },
    take: { type: 'string', description: "One line of what our Brand could take from it, written in our Brand's Voice" },
    seen: { type: 'boolean', description: 'false if you could not see the ad or post itself' },
  },
  required: ['name', 'line', 'hook', 'kind', 'angle', 'cta', 'why', 'take', 'seen'],
}

export function readTeardown(value: unknown): Teardown | null {
  if (!isRecord(value)) return null
  const name = readString(value.name, 80)
  const line = readString(value.line, 300)
  const hook = readString(value.hook, 400)
  const why = readString(value.why, 400)
  const take = readString(value.take, 400)
  if (!name || !line || !hook || !why || !take) return null
  return {
    name,
    line,
    hook,
    kind: readEnum(value.kind, AD_KINDS) ?? 'other',
    angle: readString(value.angle, 400) ?? '',
    cta: readString(value.cta, 200) ?? '',
    why,
    take,
    seen: value.seen !== false,
  }
}

export const VIDEO_IDEA_MAX = 160

export function videoIdea(teardown: Teardown): string {
  const name = teardown.name.trim()
  const theirs = name ? new RegExp(name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi') : null
  const mentions = (text: string) => theirs !== null && text.search(theirs) !== -1
  const lines = [teardown.take, teardown.hook].map((text) => text.trim()).filter(Boolean)
  const picked = lines.find((text) => !mentions(text)) ?? (lines[0] ?? '').replace(theirs ?? /$^/, 'the other brand')
  if (picked.length <= VIDEO_IDEA_MAX) return picked
  const cut = picked.slice(0, VIDEO_IDEA_MAX)
  const space = cut.lastIndexOf(' ')
  return (space > 0 ? cut.slice(0, space) : cut).replace(/[\s,;:.-]+$/, '')
}

export interface RivalFind {
  url: string
  line: string
  what: 'ad' | 'offer' | 'claim'
  when: string | null
}

export const RIVAL_SCHEMA = {
  type: 'object',
  properties: {
    finds: {
      type: 'array',
      maxItems: 5,
      items: {
        type: 'object',
        properties: {
          url: { type: 'string', description: 'The public page where you saw it' },
          line: { type: 'string', description: 'Their words: the ad line, the offer or the claim, under 14 words' },
          what: { type: 'string', enum: ['ad', 'offer', 'claim'] },
          when: { type: 'string', description: 'When it was seen or posted, like 2026-11-20, or empty' },
        },
        required: ['url', 'line', 'what'],
      },
    },
  },
  required: ['finds'],
}

function readHttpUrl(value: unknown): string | null {
  const text = readString(value, 2000)
  if (!text || !/^https?:\/\//i.test(text)) return null
  try {
    return new URL(text).toString()
  } catch {
    return null
  }
}

export function readRivalFinds(value: unknown): RivalFind[] | null {
  if (!isRecord(value) || !Array.isArray(value.finds)) return null
  return readList(value.finds, (entry) => {
    if (!isRecord(entry)) return null
    const url = readHttpUrl(entry.url)
    const line = readString(entry.line, 300)
    if (!url || !line) return null
    return { url, line, what: readEnum(entry.what, ['ad', 'offer', 'claim'] as const) ?? 'claim', when: readString(entry.when, 40) }
  }, 5)
}

export interface Ask {
  url: string
  where: string
  quote: string
  why: string
}

export const ASKING_SCHEMA = {
  type: 'object',
  properties: {
    asks: {
      type: 'array',
      maxItems: 8,
      items: {
        type: 'object',
        properties: {
          url: { type: 'string', description: 'The public post where someone asks' },
          where: { type: 'string', description: 'The site or community, like Reddit r/startups' },
          quote: { type: 'string', description: 'What they asked, close to their own words, under 25 words' },
          why: { type: 'string', description: 'Why this person might want what we sell, one short sentence' },
        },
        required: ['url', 'where', 'quote', 'why'],
      },
    },
  },
  required: ['asks'],
}

export function readAsks(value: unknown): Ask[] | null {
  if (!isRecord(value) || !Array.isArray(value.asks)) return null
  const seen = new Set<string>()
  return readList(value.asks, (entry) => {
    if (!isRecord(entry)) return null
    const url = readHttpUrl(entry.url)
    const quote = readString(entry.quote, 400)
    if (!url || !quote || seen.has(url)) return null
    seen.add(url)
    return { url, quote, where: readString(entry.where, 80) ?? linkSource(url), why: readString(entry.why, 300) ?? '' }
  }, 8)
}

export interface Written {
  channel: string
  body: string
}

export const POST_SCHEMA = {
  type: 'object',
  properties: {
    channel: { type: 'string', enum: ['x', 'linkedin', 'instagram', 'tiktok', 'youtube', 'reddit'] },
    body: { type: 'string', description: 'The whole post, ready to go out' },
  },
  required: ['channel', 'body'],
}

export const REPLY_SCHEMA = {
  type: 'object',
  properties: { body: { type: 'string', description: 'The reply, ready to post under their question' } },
  required: ['body'],
}

export function readWritten(value: unknown, fallbackChannel = 'x'): Written | null {
  if (!isRecord(value)) return null
  const body = readString(value.body, 6000)
  if (!body) return null
  return { body, channel: readString(value.channel, 30) ?? fallbackChannel }
}

export function outlierRatio(views: number | null | undefined, usual: number | null | undefined): number | null {
  if (views == null || usual == null || !(usual > 0) || !(views >= 0)) return null
  return Math.round((views / usual) * 10) / 10
}

export function timesWords(ratio: number): string {
  return `${ratio >= 10 ? Math.round(ratio) : ratio} times its usual`
}

export function timesShort(ratio: number): string {
  return `${ratio >= 10 ? Math.round(ratio).toLocaleString('en-US') : ratio}x`
}

export interface StackPost {
  url: string
  author: string
  text: string
  outlier: number
  source: Source
  picture: string | null
}

export function readStackPost(value: unknown, folder: string, product: string): StackPost | null {
  if (!isRecord(value)) return null
  if (readString(value.product)?.toLowerCase() !== product.trim().toLowerCase()) return null
  const url = readHttpUrl(value.url)
  if (!url) return null
  const account = isRecord(value.account) ? value.account : {}
  const stats = isRecord(value.stats) ? value.stats : {}
  const by = readString(account.by) ?? 'plays'
  const outlier = readNumber(value.outlier) ?? outlierRatio(readNumber(stats[by]), readNumber(account.median))
  if (outlier == null) return null
  const slides = readList(value.slides, (entry) => readString(entry, 200))
  return {
    url,
    author: readString(value.nickname, 80) ?? readString(value.author, 80) ?? 'Someone',
    text: readString(value.desc, 600) ?? readString(value.title, 600) ?? '',
    outlier,
    source: linkSource(url),
    picture: slides[0] ? `${folder}/${slides[0]}` : null,
  }
}

export function stackLibraryDir(home: string): string {
  return `${home.replace(/\/$/, '')}/Library/Application Support/Stack/library`
}

export const PICTURE_TYPES: Record<string, string> = { 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'image/jpeg': 'jpg', 'image/jpg': 'jpg' }

export function whenWords(iso: string, now = new Date()): string {
  const then = new Date(iso)
  if (Number.isNaN(then.getTime())) return ''
  const day = (date: Date) => Math.floor(new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime() / 86_400_000)
  const days = day(now) - day(then)
  if (days <= 0) return 'Today'
  if (days === 1) return 'Yesterday'
  if (days < 7) return then.toLocaleDateString('en-US', { weekday: 'long' })
  return then.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
}

export function shortHost(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return url
  }
}
