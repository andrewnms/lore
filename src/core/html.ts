export const BROWSER_HEADERS = {
  'user-agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15',
  accept: 'text/html,*/*',
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', mdash: '—', ndash: '–', hellip: '…', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', copy: '©', reg: '®', trade: '™' }

export function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, code: string) => {
    if (code[0] === '#') {
      const n = code[1].toLowerCase() === 'x' ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10)
      return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : whole
    }
    return ENTITIES[code.toLowerCase()] ?? whole
  })
}

function attributes(tag: string): Record<string, string> {
  const out: Record<string, string> = {}
  for (const m of tag.matchAll(/([a-zA-Z:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/g)) out[m[1].toLowerCase()] = decodeEntities(m[2] ?? m[3] ?? m[4] ?? '')
  return out
}

export function tagsNamed(html: string, name: string): Record<string, string>[] {
  return [...html.matchAll(new RegExp(`<${name}\\b[^>]*>`, 'gi'))].map((m) => attributes(m[0]))
}

export function absolute(href: string | undefined, base: string): string | null {
  if (!href) return null
  try {
    return new URL(href, base).toString()
  } catch {
    return null
  }
}

const INNER = /\/(about|company|team|pricing|plans|product|products|features|platform|solutions|customers|case-studies|stories|blog)(\/|$)/i

export function innerLinks(html: string, base: string, max = 8): string[] {
  const home = new URL(base)
  const found = new Map<string, string>()
  for (const a of tagsNamed(html, 'a')) {
    const href = absolute(a.href, base)
    if (!href) continue
    const url = new URL(href)
    if (url.host.replace(/^www\./, '') !== home.host.replace(/^www\./, '')) continue
    const page = url.pathname.replace(/\/+$/, '')
    const kind = page.match(INNER)?.[1]?.toLowerCase()
    if (!kind || page.split('/').length > 3) continue
    const key = `${url.origin}${page}`
    if (!found.has(key)) found.set(key, key)
  }
  return [...found.values()].slice(0, max)
}
