import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { askJson } from '../src/core/ai'
import { migrate } from '../src/core/db'
import { isRecord, readEnum, readList, readString } from '../src/core/read'
import { platform, setPlatform } from '../src/platform'
import { devPlatform } from '../src/platform/dev'

const SITE = 'https://team-brain.com'
const port = process.argv[process.argv.indexOf('--port') + 1] ?? '1430'
const out = join(import.meta.dirname, 'seed', 'team-brain')

async function brandSignals(url: string): Promise<string> {
  const page = await platform().http({ url })
  const sheets = [...page.text.matchAll(/<link[^>]+rel="stylesheet"[^>]+href="([^"]+)"/g)].map((m) => new URL(m[1], url).toString()).slice(0, 3)
  const css = (await Promise.all(sheets.map((href) => platform().http({ url: href }).then((r) => r.text)))).join('\n')
  const count = (values: string[]) =>
    Object.entries(values.reduce<Record<string, number>>((acc, v) => ({ ...acc, [v]: (acc[v] ?? 0) + 1 }), {}))
      .sort((a, b) => b[1] - a[1])
      .slice(0, 14)
      .map(([v, n]) => `${v} (${n})`)
  const fonts = count([...css.matchAll(/font-family:\s*([^;}]+)/g)].map((m) => m[1].trim()))
  const colors = count([...(page.text + css).matchAll(/#[0-9a-fA-F]{6}\b/g)].map((m) => m[0].toLowerCase()))
  const icons = [...page.text.matchAll(/<link[^>]+rel="(?:icon|apple-touch-icon)"[^>]+href="([^"]+)"/g)].map((m) => new URL(m[1], url).toString())
  return `Fonts used in the CSS, most used first: ${fonts.join('; ')}\nHex colours, most used first: ${colors.join(', ')}\nIcons: ${icons.join(', ')}`
}

interface SeedLore {
  story: string
  voice: string
  neverSay: string
  lock: { logo: string | null; colors: { name: string; hex: string }[]; fonts: { role: string; family: string }[] }
  rivals: { name: string; url: string; why: string }[]
  drafts: { kind: 'post' | 'email'; channel: 'x' | 'linkedin' | 'email'; title: string; body: string }[]
}

function readSeed(value: unknown): SeedLore | null {
  if (!isRecord(value) || !isRecord(value.lock)) return null
  const story = readString(value.story)
  const voice = readString(value.voice)
  const neverSay = readString(value.neverSay)
  const lock = value.lock
  const rivals = readList(value.rivals, (r) => {
    if (!isRecord(r)) return null
    const name = readString(r.name)
    const url = readString(r.url)
    const why = readString(r.why)
    return name && url && why ? { name, url, why } : null
  })
  const drafts = readList(value.drafts, (d) => {
    if (!isRecord(d)) return null
    const kind = readEnum(d.kind, ['post', 'email'] as const)
    const channel = readEnum(d.channel, ['x', 'linkedin', 'email'] as const)
    const title = readString(d.title)
    const body = readString(d.body)
    return kind && channel && title && body ? { kind, channel, title, body } : null
  })
  if (!story || !voice || !neverSay || rivals.length < 3 || drafts.length < 3) return null
  return {
    story,
    voice,
    neverSay,
    lock: {
      logo: readString(lock.logo),
      colors: readList(lock.colors, (c) => (isRecord(c) && readString(c.name) && readString(c.hex) ? { name: readString(c.name)!, hex: readString(c.hex)! } : null)),
      fonts: readList(lock.fonts, (f) => (isRecord(f) && readString(f.role) && readString(f.family) ? { role: readString(f.role)!, family: readString(f.family)! } : null)),
    },
    rivals: rivals.slice(0, 3),
    drafts: drafts.slice(0, 3),
  }
}

const text = { type: 'string' }
const schema = {
  type: 'object',
  required: ['story', 'voice', 'neverSay', 'lock', 'rivals', 'drafts'],
  properties: {
    story: text,
    voice: text,
    neverSay: text,
    lock: {
      type: 'object',
      required: ['logo', 'colors', 'fonts'],
      properties: {
        logo: { type: ['string', 'null'] },
        colors: { type: 'array', items: { type: 'object', required: ['name', 'hex'], properties: { name: text, hex: text } } },
        fonts: { type: 'array', items: { type: 'object', required: ['role', 'family'], properties: { role: text, family: text } } },
      },
    },
    rivals: { type: 'array', minItems: 3, maxItems: 3, items: { type: 'object', required: ['name', 'url', 'why'], properties: { name: text, url: text, why: text } } },
    drafts: {
      type: 'array',
      minItems: 3,
      maxItems: 3,
      items: {
        type: 'object',
        required: ['kind', 'channel', 'title', 'body'],
        properties: { kind: { enum: ['post', 'email'] }, channel: { enum: ['x', 'linkedin', 'email'] }, title: text, body: text },
      },
    },
  },
}

setPlatform(devPlatform(`http://localhost:${port}`))
await migrate()
const signals = await brandSignals(SITE)
const prompt = `Read ${SITE} (fetch the home page and the pricing page) and write this Brand's first Lore.

Brand signals read from the site's HTML and CSS:
${signals}

Fill every field:
- story: Markdown for LORE.md. Start with "# Story". Who the Brand is, what it sells, to whom, at what price, and why it exists. 150 to 300 words. Only facts the site states.
- voice: Markdown for VOICE.md. Start with "# Voice". Six to eight rules for how the Brand writes, each with a short example taken from the site's own copy. Then a line of words the Brand likes to use.
- neverSay: Markdown for DO_NOT_SAY.md. Start with "# Never-say list". Words, claims and topics this Brand must never use, each with a short reason. Include claims the site does not back up.
- lock: the Brand lock. logo is the absolute URL of the logo or app icon. colors are the 3 to 6 brand colours with plain names. fonts are the faces with their role (heading, body, mono).
- rivals: exactly three real competitors a buyer would compare this Brand with. Use WebSearch to check each one. url is the rival's home page; why is one line on why a buyer compares them.
- drafts: exactly three first Drafts in the Brand's Voice. One X post (channel x, kind post, under 270 characters). One LinkedIn post (channel linkedin, kind post, 80 to 160 words, written as the founder). One cold email (channel email, kind email, title is the subject line, body under 120 words, to a founder of a 10 to 50 person company). Link to ${SITE} where a link helps. Titles are short names for the Draft.`

const started = Date.now()
const result = await askJson({ brandId: null, slice: 'drop', task: 'seed-lore', prompt, schema, read: readSeed, tools: ['WebFetch', 'WebSearch'], timeoutMs: 360_000 })
console.log(`askJson took ${((Date.now() - started) / 1000).toFixed(1)} s, receipt ${result.receiptId}, cost ${result.costUsd}`)
if (!result.value) throw new Error(result.error ?? 'no value')
const seed = result.value
await mkdir(out, { recursive: true })
await writeFile(join(out, 'LORE.md'), `${seed.story.trim()}\n`)
await writeFile(join(out, 'VOICE.md'), `${seed.voice.trim()}\n`)
await writeFile(join(out, 'DO_NOT_SAY.md'), `${seed.neverSay.trim()}\n`)
await writeFile(join(out, 'BRAND.lock.json'), `${JSON.stringify(seed.lock, null, 2)}\n`)
await writeFile(join(out, 'rivals.json'), `${JSON.stringify(seed.rivals, null, 2)}\n`)
await writeFile(join(out, 'drafts.json'), `${JSON.stringify(seed.drafts, null, 2)}\n`)
console.log(`Wrote ${out}`)
