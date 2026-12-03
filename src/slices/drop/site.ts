import { absolute, decodeEntities, tagsNamed } from '../../core/html'
import { normalizeUrl } from '../../core/url'

export function htmlToText(html: string): string {
  return decodeEntities(
    html
      .replace(/<!--[\s\S]*?-->/g, ' ')
      .replace(/<(script|style|noscript|svg|template|head|iframe)\b[\s\S]*?<\/\1\s*>/gi, ' ')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/?(p|div|section|article|header|footer|main|nav|aside|h[1-6]|li|ul|ol|tr|table|blockquote|figure|figcaption|form|button)\b[^>]*>/gi, '\n')
      .replace(/<[^>]+>/g, ' '),
  )
    .split('\n')
    .map((line) => line.replace(/[ \t\f\v ]+/g, ' ').trim())
    .filter(Boolean)
    .join('\n')
}

export interface PageFacts {
  title: string | null
  description: string | null
  siteName: string | null
  headline: string | null
  image: string | null
  themeColor: string | null
  icons: string[]
  stylesheets: string[]
}

const clean = (text: string | undefined | null) => {
  const value = text ? htmlToText(text).replace(/\s+/g, ' ').trim() : ''
  return value || null
}

export function pageFacts(html: string, url: string): PageFacts {
  const metas = tagsNamed(html, 'meta')
  const meta = (key: string) => clean(metas.find((m) => (m.name ?? m.property ?? '').toLowerCase() === key)?.content)
  const links = tagsNamed(html, 'link')
  const rel = (m: Record<string, string>) => (m.rel ?? '').toLowerCase().split(/\s+/)
  const h1 = html.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i)?.[1]
  return {
    title: clean(html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i)?.[1]),
    description: meta('description') ?? meta('og:description'),
    siteName: meta('og:site_name') ?? meta('application-name'),
    headline: clean(h1) ?? meta('og:title'),
    image: absolute(meta('og:image') ?? undefined, url),
    themeColor: meta('theme-color'),
    icons: links.filter((m) => rel(m).some((r) => r === 'icon' || r === 'apple-touch-icon')).flatMap((m) => absolute(m.href, url) ?? []),
    stylesheets: links.filter((m) => rel(m).includes('stylesheet')).flatMap((m) => absolute(m.href, url) ?? []),
  }
}

export const TAGS = [
  ['Meta pixel', /connect\.facebook\.net\/[^"'\s]*fbevents\.js|fbq\(\s*['"]init/i],
  ['Google Analytics', /googletagmanager\.com\/gtag\/js\?id=G-|gtag\(\s*['"]config['"]\s*,\s*['"]G-/i],
  ['Google Tag Manager', /googletagmanager\.com\/gtm\.js|['"]GTM-[A-Z0-9]{4,}['"]/i],
  ['TikTok pixel', /analytics\.tiktok\.com|ttq\.load\(/i],
  ['LinkedIn Insight', /snap\.licdn\.com|_linkedin_partner_id/i],
  ['PostHog', /posthog\.init\(|[a-z]+\.i\.posthog\.com|posthog-js/i],
  ['Segment', /cdn\.segment\.com|analytics\.load\(/i],
  ['Hotjar', /static\.hotjar\.com|hotjar\.com\/c\/hotjar/i],
] as const

export type TagName = (typeof TAGS)[number][0]

export function detectTags(html: string): TagName[] {
  return TAGS.filter(([, pattern]) => pattern.test(html)).map(([name]) => name)
}

export function hasJsonLd(html: string): boolean {
  return /<script\b[^>]*type=["']?application\/ld\+json/i.test(html)
}

export function isThin(text: string): boolean {
  return text.replace(/\s+/g, ' ').trim().length < 400
}

export function looksLikeFile(body: string, kind: 'robots' | 'sitemap' | 'llms'): boolean {
  const head = body.trimStart().slice(0, 300).toLowerCase()
  if (head.startsWith('<!doctype html') || head.startsWith('<html')) return false
  if (kind === 'robots') return /user-agent|sitemap:|disallow|allow/.test(head)
  if (kind === 'sitemap') return head.includes('<urlset') || head.includes('<sitemapindex') || head.startsWith('<?xml')
  return body.trim().length > 0
}

function ranked(values: string[], max: number): string[] {
  const counts = new Map<string, number>()
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1)
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, max)
    .map(([value, n]) => `${value} (${n})`)
}

export function styleSignals(html: string, css: string): { colors: string[]; fonts: string[] } {
  const all = `${html}\n${css}`
  return {
    colors: ranked([...all.matchAll(/#[0-9a-f]{6}\b/gi)].map((m) => m[0].toLowerCase()), 14),
    fonts: ranked([...css.matchAll(/font-family\s*:\s*([^;}]+)/gi)].map((m) => m[1].trim().replace(/\s+/g, ' ')), 10),
  }
}

export function siteKey(input: string): string {
  const url = new URL(normalizeUrl(input))
  return `${url.host.replace(/^www\./, '')}${url.pathname.replace(/\/+$/, '')}`.toLowerCase()
}

export function sameSite(a: string, b: string): boolean {
  try {
    return siteKey(a) === siteKey(b)
  } catch {
    return false
  }
}

export function readLink(input: string): string | null {
  const text = input.trim()
  if (!text || /\s/.test(text)) return null
  try {
    const url = new URL(normalizeUrl(text))
    if (!/^https?:$/.test(url.protocol) || !/^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(url.hostname)) return null
    return url.toString().replace(/\/$/, '')
  } catch {
    return null
  }
}

export function hostOf(url: string): string {
  try {
    return new URL(url).host.replace(/^www\./, '')
  } catch {
    return url
  }
}

export function adLibraries(name: string, url: string): { label: string; url: string }[] {
  const q = encodeURIComponent(name)
  return [
    { label: 'Meta', url: `https://www.facebook.com/ads/library/?active_status=active&ad_type=all&country=ALL&q=${q}` },
    { label: 'Google', url: `https://adstransparency.google.com/?region=anywhere&domain=${encodeURIComponent(hostOf(url))}` },
    { label: 'LinkedIn', url: `https://www.linkedin.com/ad-library/search?companyName=${q}` },
    { label: 'TikTok', url: `https://library.tiktok.com/ads?region=all&adv_name=${q}&query_type=1` },
  ]
}

export function firstSentence(markdown: string): string {
  const para = markdown
    .split(/\n\s*\n/)
    .map((block) => block.replace(/^#+ .*$/gm, '').trim())
    .find(Boolean)
  const text = plain(para ?? '')
  const sentence = text.match(/^.+?[.!?](?=\s|$)/)?.[0] ?? text
  return sentence.length > 180 ? `${sentence.slice(0, 177).trimEnd()}…` : sentence
}

export function listItems(markdown: string, max: number): string[] {
  return markdown
    .split('\n')
    .filter((line) => /^\s*(?:[-*]|\d+\.)\s+/.test(line))
    .map((line) => {
      const bold = line.match(/\*\*(.+?)\*\*/)?.[1]
      return plain(bold ?? line.replace(/^\s*(?:[-*]|\d+\.)\s+/, '').split(/\s[—–-]\s|:\s/)[0])
    })
    .map((item) => item.replace(/[.:]$/, ''))
    .filter(Boolean)
    .slice(0, max)
}

function plain(text: string): string {
  return text
    .replace(/\*\*|__|`/g, '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/\s+/g, ' ')
    .trim()
}
