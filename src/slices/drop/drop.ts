import { askJson } from '../../core/ai'
import { addBrand, brandSite, listBrands, type Brand } from '../../core/brands'
import { addDraft } from '../../core/drafts'
import { BROWSER_HEADERS, innerLinks } from '../../core/html'
import { ensureBrandPictures } from '../../core/pictures'
import { COPY_DIFFS_HEADING, LORE_FILES, writeLoreFile, type BrandLock, type Lore } from '../../core/lore'
import { isRecord, readList, readString } from '../../core/read'
import { addRival } from '../../core/rivals'
import { platform } from '../../platform'
import type { HttpResponse } from '../../platform/types'
import { adLibraries, detectTags, hasJsonLd, hostOf, htmlToText, isThin, looksLikeFile, pageFacts, sameSite, styleSignals, type TagName } from './site'

export const SLICE = 'drop'

export type Input = { kind: 'link'; url: string } | { kind: 'words'; text: string }

export class DropError extends Error {
  constructor(
    public reason: 'unreachable' | 'empty' | 'ai' | 'slow' | 'stopped',
    message: string,
  ) {
    super(message)
  }
}

export interface Site {
  url: string | null
  name: string | null
  headline: string | null
  description: string | null
  text: string
  pages: number
  signals: string
  html: string
  viaAi: boolean
}

export interface RivalFound {
  name: string
  url: string
  why: string
  headline: string | null
}

export interface SearchCheck {
  tags: TagName[]
  files: { robots: boolean; sitemap: boolean; llms: boolean; jsonLd: boolean }
  questions: { question: string; found: boolean; shown: string }[]
}

export interface Written {
  name: string
  story: string
  voice: string
  neverSay: string
  lock: BrandLock
  diff: { before: string; after: string; why: string }
  x: { title: string; body: string; why: string }[]
  linkedin: { title: string; body: string; why: string }
}

export type Step = (line: string) => void

const text = { type: 'string' }
const obj = (properties: Record<string, object>) => ({ type: 'object', required: Object.keys(properties), properties })

async function get(url: string, timeoutMs = 20_000): Promise<HttpResponse | null> {
  try {
    return await platform().http({ url, timeoutMs, headers: BROWSER_HEADERS })
  } catch {
    return null
  }
}

export async function existingBrand(input: Input): Promise<Brand | null> {
  if (input.kind === 'words') return null
  return (await listBrands()).find((brand) => sameSite(brandSite(brand) ?? '', input.url)) ?? null
}

export function readFetched(value: unknown): { name: string | null; headline: string | null; description: string | null; text: string } | null {
  if (!isRecord(value)) return null
  const body = readString(value.text, 30_000)
  if (!body || body.length < 80) return null
  return { name: readString(value.name, 120), headline: readString(value.headline, 300), description: readString(value.description, 600), text: body }
}

export async function readSite(url: string, step: Step, signal?: AbortSignal): Promise<Site> {
  const host = hostOf(url)
  step(`Opening ${host}`)
  const home = await get(url)
  if (!home) throw new DropError('unreachable', `${host} did not answer. Check the link and try again.`)
  if (!home.ok) throw new DropError('unreachable', `${host} answered with error ${home.status}.`)
  const html = home.text
  const facts = pageFacts(html, home.url || url)
  const homeText = htmlToText(html)
  let viaAi = false
  let body = homeText
  let found = { name: facts.siteName, headline: facts.headline, description: facts.description }
  if (isThin(homeText)) {
    step(`${host} is built with code, so Lore is reading it another way`)
    const fetched = await askJson({
      brandId: null,
      slice: SLICE,
      task: 'drop-read-site',
      tools: ['WebFetch'],
      timeoutMs: 120_000,
      signal,
      prompt: `Fetch ${url} and its about and pricing pages. Return what the site says, in its own words.
- name: the brand's name
- headline: the biggest line on the home page, word for word
- description: one sentence on what it sells
- text: the readable words of the pages, 600 to 2500 words, word for word where you can`,
      schema: obj({ name: text, headline: text, description: text, text }),
      read: readFetched,
    })
    if (!fetched.value) throw new DropError('empty', `${host} shows no words Lore can read.`)
    viaAi = true
    body = fetched.value.text
    found = { name: fetched.value.name ?? found.name, headline: fetched.value.headline ?? found.headline, description: fetched.value.description ?? found.description }
  }
  const inner = innerLinks(html, home.url || url)
  step(inner.length ? `Reading ${inner.length + 1} pages on ${host}` : `Reading the home page of ${host}`)
  const [pages, sheets] = await Promise.all([
    Promise.all(inner.map(async (link) => ({ link, page: await get(link, 15_000) }))),
    Promise.all(facts.stylesheets.slice(0, 4).map((href) => get(href, 15_000))),
  ])
  const read = pages.filter((p) => p.page?.ok && !isThin(htmlToText(p.page.text)))
  const allText = [`# ${url}\n${body}`, ...read.map((p) => `# ${p.link}\n${htmlToText(p.page!.text)}`)].join('\n\n').slice(0, 40_000)
  const style = styleSignals(html, sheets.map((s) => (s?.ok ? s.text : '')).join('\n'))
  step(`Read ${read.length + 1} pages`)
  return {
    url,
    name: found.name ?? facts.title,
    headline: found.headline,
    description: found.description,
    text: allText,
    pages: read.length + 1,
    html,
    viaAi,
    signals: [
      `Hex colours, most used first: ${style.colors.join(', ') || 'none found'}`,
      `Fonts in the CSS, most used first: ${style.fonts.join('; ') || 'none found'}`,
      `Theme colour: ${facts.themeColor ?? 'none'}`,
      `Icons: ${facts.icons.join(', ') || 'none'}`,
      `Share image: ${facts.image ?? 'none'}`,
    ].join('\n'),
  }
}

export function wordsSite(words: string): Site {
  return { url: null, name: null, headline: null, description: words, text: words, pages: 0, signals: 'No website: nothing to read colours or fonts from.', html: '', viaAi: false }
}

export function brief(site: Site): string {
  const about = [site.name && `Name: ${site.name}`, site.headline && `Headline: ${site.headline}`, site.description && `About: ${site.description}`].filter(Boolean).join('\n')
  return site.url ? `Website: ${site.url}\n${about}\n\n${site.text.slice(0, 4000)}` : `No website. The owner says: "${site.text}"`
}

export function readRivals(value: unknown): RivalFound[] | null {
  if (!isRecord(value)) return null
  const rivals = readList(value.rivals, (r) => {
    if (!isRecord(r)) return null
    const name = readString(r.name, 80)
    const url = readString(r.url, 300)
    const why = readString(r.why, 300)
    if (!name || !url || !why || !/^https?:\/\/[^\s/]+\.[^\s]+/i.test(url)) return null
    return { name, url, why, headline: null }
  })
  return rivals.length >= 3 ? rivals.slice(0, 3) : null
}

export async function findRivals(site: Site, step: Step, signal?: AbortSignal): Promise<RivalFound[]> {
  step('Searching the web for who you compete with')
  const answer = await askJson({
    brandId: null,
    slice: SLICE,
    task: 'drop-rivals',
    tools: ['WebSearch'],
    timeoutMs: 150_000,
    signal,
    prompt: `Find exactly three real competitors a buyer would compare this business with. Use WebSearch to check each one exists and find its home page. Prefer direct rivals of a similar size over giants.

${brief(site)}

For each rival: name, url (its home page, https), why (one plain sentence a 12-year-old understands on why a buyer would compare them).`,
    schema: obj({ rivals: { type: 'array', minItems: 3, maxItems: 3, items: obj({ name: text, url: text, why: text }) } }),
    read: readRivals,
  })
  if (!answer.value) throw new DropError('ai', answer.error ?? 'No rivals came back')
  step(`Found ${answer.value.map((r) => r.name).join(', ')}. Reading their home pages`)
  return Promise.all(
    answer.value.map(async (rival) => {
      const page = await get(rival.url, 15_000)
      return { ...rival, headline: page?.ok ? pageFacts(page.text, rival.url).headline : null }
    }),
  )
}

export function readQuestions(value: unknown): SearchCheck['questions'] | null {
  if (!isRecord(value)) return null
  const questions = readList(value.questions, (q) => {
    if (!isRecord(q) || typeof q.found !== 'boolean') return null
    const question = readString(q.question, 200)
    const shown = readString(q.shown, 200)
    return question ? { question, found: q.found, shown: shown ?? '' } : null
  })
  return questions.length >= 3 ? questions.slice(0, 3) : null
}

export async function checkSearch(site: Site, step: Step, signal?: AbortSignal): Promise<SearchCheck> {
  const tags = detectTags(site.html)
  let files = { robots: false, sitemap: false, llms: false, jsonLd: hasJsonLd(site.html) }
  if (site.url) {
    step(tags.length ? `Found ${tags.join(', ')}. Checking robots.txt, sitemap and llms.txt` : 'No tracking tags found. Checking robots.txt, sitemap and llms.txt')
    const origin = new URL(site.url).origin
    const [robots, sitemap, llms] = await Promise.all(['robots.txt', 'sitemap.xml', 'llms.txt'].map((file) => get(`${origin}/${file}`, 10_000)))
    files = {
      ...files,
      robots: !!robots?.ok && looksLikeFile(robots.text, 'robots'),
      sitemap: !!sitemap?.ok && looksLikeFile(sitemap.text, 'sitemap'),
      llms: !!llms?.ok && looksLikeFile(llms.text, 'llms'),
    }
  }
  step('Asking the web what a buyer would ask')
  const answer = await askJson({
    brandId: null,
    slice: SLICE,
    task: 'drop-ai-search',
    tools: ['WebSearch'],
    timeoutMs: 150_000,
    signal,
    prompt: `Write three short questions a buyer would type into a search box or ask an AI before buying what this business sells. Do not use the business's name in the questions. Then WebSearch each question and check whether this business shows up in the first results.

${brief(site)}

For each: question, found (true if this business shows up), shown (the names that show up instead, comma separated, or empty).`,
    schema: obj({ questions: { type: 'array', minItems: 3, maxItems: 3, items: obj({ question: text, found: { type: 'boolean' }, shown: text }) } }),
    read: readQuestions,
  })
  if (signal?.aborted) throw new DropError('stopped', 'Stopped')
  return { tags, files, questions: answer.value ?? [] }
}

function readPost(value: unknown): { title: string; body: string; why: string } | null {
  if (!isRecord(value)) return null
  const title = readString(value.title, 120)
  const body = readMarkdown(value.body, 3000)
  const why = readString(value.why, 300)
  return title && body && why ? { title, body, why } : null
}

export function readWritten(value: unknown): Written | null {
  if (!isRecord(value) || !isRecord(value.lock) || !isRecord(value.diff)) return null
  const name = readString(value.name, 80)
  const story = readLoreFile(value.story)
  const voice = readLoreFile(value.voice)
  const neverSay = readLoreFile(value.neverSay)
  const before = readString(value.diff.before, 400)
  const after = readString(value.diff.after, 400)
  const why = readString(value.diff.why, 400)
  const x = readList(value.x, readPost)
  const linkedin = readPost(value.linkedin)
  if (!name || !story || !voice || !neverSay || !before || !after || !why || x.length < 2 || !linkedin) return null
  const lock = value.lock
  return {
    name,
    story,
    voice,
    neverSay,
    lock: {
      logo: readString(lock.logo),
      colors: readList(lock.colors, (c) => {
        if (!isRecord(c)) return null
        const n = readString(c.name, 40)
        const hex = readString(c.hex, 9)
        return n && hex && /^#[0-9a-f]{3,8}$/i.test(hex) ? { name: n, hex: hex.toLowerCase() } : null
      }, 8),
      fonts: readList(lock.fonts, (f) => (isRecord(f) && readString(f.role) && readString(f.family) ? { role: readString(f.role, 30)!, family: readString(f.family, 80)! } : null), 6),
    },
    diff: { before, after, why },
    x: x.slice(0, 2),
    linkedin,
  }
}

const post = obj({ title: text, body: text, why: text })

const fromHeading = (text: string | null) => text?.replace(/^[^\n#]{1,12}(?=# )/, '') ?? null

// Claude's structured answers sometimes come back garbled (a whole file as one stray word), so a Lore file must look like one.
export function readLoreFile(value: unknown): string | null {
  const text = fromHeading(readMarkdown(value))
  return text && text.startsWith('#') && text.length >= 40 ? text : null
}

export function readMarkdown(value: unknown, max = 20_000): string | null {
  const text = readString(value, max)
  if (!text || !/^".*"$/s.test(text)) return text
  try {
    const inner: unknown = JSON.parse(text)
    return typeof inner === 'string' ? readString(inner, max) : text
  } catch {
    return text
  }
}

export async function writeLore(site: Site, step: Step, signal?: AbortSignal): Promise<Written> {
  step('Writing who you are, how you talk and what you never say')
  const link = site.url
  const answer = await askJson({
    brandId: null,
    slice: SLICE,
    task: 'drop-write-lore',
    timeoutMs: 180_000,
    signal,
    prompt: `Write this Brand's first Lore from ${site.pages ? 'its website' : 'what the owner says'}. Use only facts given below; never invent customers, numbers or prizes.

${site.pages ? `Website: ${site.url}\nHeadline on the home page: ${site.headline ?? '(none)'}\nShort description: ${site.description ?? '(none)'}` : `No website. The owner says: "${site.text}"`}

Brand signals from the site's code:
${site.signals}

${site.pages ? `The site's words (${site.pages} pages):\n${site.text}` : ''}

Fill every field:
- name: the Brand's name as it writes it.
- story: Markdown for LORE.md. Start with "# Story". First paragraph: one plain sentence on who they are and what they sell, to whom. Then why they exist and what it costs, if stated. 120 to 250 words.
- voice: Markdown for VOICE.md. Start with "# Voice". Then one plain sentence that sums up how they talk. Then 5 to 7 numbered rules, each starting with a short bold rule, with an example from their own words.
- neverSay: Markdown for DO_NOT_SAY.md. Start with "# Never-say list". A bullet list; each bullet starts with the bold word or claim, then " — " and a short reason. Include claims the site does not back up and words that do not fit the Voice.
- lock: logo is an absolute URL of the logo or icon (or null). colors are 3 to 6 brand colours with plain names and hex. fonts are the faces with their role (heading, body, mono).
- diff: the first Copy diff. before is ${site.pages ? 'the home page headline, word for word' : "the owner's own first sentence"}. after is a better line in the Voice: plainer, more specific, says who it is for. why is one plain sentence on what changed.
- x: two X posts in the Voice, each under 260 characters${link ? `, one may link to ${link}` : ''}. title is a short name for the post. why is one plain sentence on where the idea came from (for example: "From your pricing page").
- linkedin: one LinkedIn post in the Voice written as the founder, 80 to 160 words, with title and why the same way.
Write for a 12-year-old: short words, no buzzwords.`,
    schema: obj({
      name: text,
      story: text,
      voice: text,
      neverSay: text,
      lock: obj({
        logo: { type: ['string', 'null'] },
        colors: { type: 'array', items: obj({ name: text, hex: text }) },
        fonts: { type: 'array', items: obj({ role: text, family: text }) },
      }),
      diff: obj({ before: text, after: text, why: text }),
      x: { type: 'array', minItems: 2, maxItems: 2, items: post },
      linkedin: post,
    }),
    read: readWritten,
  })
  if (!answer.value) throw new DropError('ai', answer.error ?? 'The Lore did not come back')
  step('Your Lore is written')
  return answer.value
}

export type WorkerId = 'site' | 'rivals' | 'search' | 'writer'
export type WorkerState = 'working' | 'done' | 'failed'
export type Report = (id: WorkerId, line: string, state: WorkerState) => void

export interface Result {
  brand: Brand
  site: Site
  written: Written
  rivals: RivalFound[]
  search: SearchCheck | null
}

export const WORKER_LIMIT_MS = 90_000

const WORKER_NAMES: Record<WorkerId, string> = { site: 'The site reader', rivals: 'The rival finder', search: 'The search check', writer: 'The writer' }

export async function withLimit<T>(id: WorkerId, job: (signal: AbortSignal) => Promise<T>, outer: AbortSignal, ms: number): Promise<T> {
  if (outer.aborted) throw new DropError('stopped', 'Stopped')
  const stop = new AbortController()
  const timer = setTimeout(() => stop.abort(new DropError('slow', `${WORKER_NAMES[id]} took longer than ${Math.round(ms / 1000)} seconds`)), ms)
  const end = () => stop.abort(new DropError('stopped', 'Stopped'))
  outer.addEventListener('abort', end, { once: true })
  try {
    return await Promise.race([job(stop.signal), new Promise<never>((_, reject) => stop.signal.addEventListener('abort', () => reject(stop.signal.reason), { once: true }))])
  } finally {
    clearTimeout(timer)
    outer.removeEventListener('abort', end)
  }
}

const isSlow = (error: unknown) => error instanceof DropError && error.reason === 'slow'
const LATE = 'Could not finish in time'

export async function runDrop(input: Input, report: Report, options: { signal?: AbortSignal; limitMs?: number } = {}): Promise<Result> {
  const run = new AbortController()
  const stopRun = () => run.abort()
  if (options.signal?.aborted) throw new DropError('stopped', 'Stopped')
  options.signal?.addEventListener('abort', stopRun, { once: true })
  const limit = <T>(id: WorkerId, job: (signal: AbortSignal) => Promise<T>) => withLimit(id, job, run.signal, options.limitMs ?? WORKER_LIMIT_MS)
  const stopped = () => options.signal?.aborted ?? false
  const say = (id: WorkerId) => (line: string) => !run.signal.aborted && report(id, line, 'working')
  const fail = (id: WorkerId) => (error: unknown) => {
    if (stopped()) throw new DropError('stopped', 'Stopped')
    report(id, isSlow(error) ? LATE : error instanceof Error ? error.message : String(error), 'failed')
    throw error
  }
  try {
    for (const id of ['rivals', 'search', 'writer'] as const) report(id, 'Waiting for the site to be read', 'working')
    const site = input.kind === 'link' ? await limit('site', (signal) => readSite(input.url, say('site'), signal)).catch(fail('site')) : wordsSite(input.text)
    report('site', site.pages ? `Read ${site.pages} page${site.pages > 1 ? 's' : ''}${site.viaAi ? ' with the AI' : ''}` : 'No website. Lore uses what you told it', 'done')
    const rivalsJob = limit('rivals', (signal) => findRivals(site, say('rivals'), signal)).then(
      (rivals) => (report('rivals', `Found ${rivals.map((r) => r.name).join(', ')}`, 'done'), rivals),
      (error: unknown) => (!run.signal.aborted && report('rivals', isSlow(error) ? LATE : 'Could not find rivals this time', 'failed'), [] as RivalFound[]),
    )
    const searchJob = limit('search', (signal) => checkSearch(site, say('search'), signal)).then(
      (search) => (report('search', searchLine(search), 'done'), search),
      (error: unknown) => (!run.signal.aborted && report('search', isSlow(error) ? LATE : 'Could not check search this time', 'failed'), null),
    )
    const written = await limit('writer', (signal) => writeLore(site, say('writer'), signal)).catch(fail('writer'))
    report('writer', 'Your Lore is written', 'done')
    const [rivals, search] = await Promise.all([rivalsJob, searchJob])
    if (stopped()) throw new DropError('stopped', 'Stopped')
    const brand = await saveDrop(site, written, rivals)
    return { brand, site, written, rivals, search }
  } finally {
    options.signal?.removeEventListener('abort', stopRun)
    run.abort()
  }
}

export function searchLine(search: SearchCheck): string {
  const shown = search.questions.filter((q) => q.found).length
  return search.questions.length ? `You show up for ${shown} of ${search.questions.length} buyer questions` : 'Checked your site'
}

const REASON = 'First Lore, written from the Drop'

export function loreFiles(written: Written): Lore {
  return {
    'LORE.md': `${written.story.trim()}\n`,
    'VOICE.md': `${written.voice.trim()}\n\n${COPY_DIFFS_HEADING}\n\n- ~~${written.diff.before}~~\n  → ${written.diff.after}\n  Why: ${written.diff.why} (the Drop)\n`,
    'DO_NOT_SAY.md': `${written.neverSay.trim()}\n`,
    'BRAND.lock.json': `${JSON.stringify(written.lock, null, 2)}\n`,
  }
}

export async function saveDrop(site: Site, written: Written, rivals: RivalFound[]): Promise<Brand> {
  const brand = await addBrand({ name: written.name, url: site.url, activate: false })
  void ensureBrandPictures(brand)
  const lore = loreFiles(written)
  for (const file of LORE_FILES) await writeLoreFile(brand.id, file, lore[file], REASON, SLICE)
  for (const rival of rivals) await addRival({ brandId: brand.id, name: rival.name, url: rival.url, why: rival.why, adLibraryUrl: adLibraries(rival.name, rival.url)[0].url })
  for (const x of written.x) await addDraft({ brandId: brand.id, slice: SLICE, kind: 'post', channel: 'x', title: x.title, body: x.body, payload: { why: x.why } })
  await addDraft({ brandId: brand.id, slice: SLICE, kind: 'post', channel: 'linkedin', speaker: 'Founder', title: written.linkedin.title, body: written.linkedin.body, payload: { why: written.linkedin.why } })
  return brand
}
