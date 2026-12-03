import { askJson } from '../../core/ai'
import { getBrand, type Brand } from '../../core/brands'
import { addDraft, assertApproved, listDrafts, type Draft } from '../../core/drafts'
import { isRecord, readList, readString } from '../../core/read'
import { listRivals, type Rival } from '../../core/rivals'
import { platform } from '../../platform'
import { slug } from './csv'
import { askChecked, exportDir, neverSayFor, SLICE, stamp } from './emails'

export interface QA {
  q: string
  a: string
}

export interface SiteFacts {
  summary: string
  description: string
  category: string
  pages: { title: string; url: string; note: string }[]
  prices: { name: string; price: string }[]
  questions: QA[]
  rivals: { name: string; intro: string; points: { topic: string; brand: string; rival: string }[]; pick: string }[]
}

const str = { type: 'string' }

export const FACTS_SCHEMA = {
  type: 'object',
  required: ['summary', 'description', 'category', 'pages', 'prices', 'questions', 'rivals'],
  properties: {
    summary: str,
    description: str,
    category: str,
    pages: { type: 'array', items: { type: 'object', required: ['title', 'url', 'note'], properties: { title: str, url: str, note: str } } },
    prices: { type: 'array', items: { type: 'object', required: ['name', 'price'], properties: { name: str, price: str } } },
    questions: { type: 'array', minItems: 5, items: { type: 'object', required: ['q', 'a'], properties: { q: str, a: str } } },
    rivals: {
      type: 'array',
      items: {
        type: 'object',
        required: ['name', 'intro', 'points', 'pick'],
        properties: {
          name: str,
          intro: str,
          pick: str,
          points: { type: 'array', items: { type: 'object', required: ['topic', 'brand', 'rival'], properties: { topic: str, brand: str, rival: str } } },
        },
      },
    },
  },
}

const readUrl = (value: unknown) => {
  const text = readString(value, 500)
  return text && /^https?:\/\//.test(text) ? text : null
}

export function readFacts(value: unknown): SiteFacts | null {
  if (!isRecord(value)) return null
  const summary = readString(value.summary, 300)
  const description = readString(value.description, 2000)
  const category = readString(value.category, 80) ?? 'BusinessApplication'
  const questions = readList(value.questions, (q) => {
    if (!isRecord(q)) return null
    const question = readString(q.q, 300)
    const answer = readString(q.a, 1500)
    return question && answer ? { q: question, a: answer } : null
  })
  if (!summary || !description || questions.length < 3) return null
  return {
    summary,
    description,
    category,
    questions,
    pages: readList(value.pages, (p) => {
      if (!isRecord(p)) return null
      const title = readString(p.title, 100)
      const url = readUrl(p.url)
      return title && url ? { title, url, note: readString(p.note, 200) ?? '' } : null
    }),
    prices: readList(value.prices, (p) => {
      if (!isRecord(p)) return null
      const name = readString(p.name, 60)
      const price = readString(p.price, 200)
      return name && price ? { name, price } : null
    }),
    rivals: readList(value.rivals, (r) => {
      if (!isRecord(r)) return null
      const name = readString(r.name, 80)
      const intro = readString(r.intro, 1500)
      const pick = readString(r.pick, 1000)
      const points = readList(r.points, (p) => {
        if (!isRecord(p)) return null
        const topic = readString(p.topic, 80)
        const brand = readString(p.brand, 300)
        const rival = readString(p.rival, 300)
        return topic && brand && rival ? { topic, brand, rival } : null
      })
      return name && intro && pick && points.length ? { name, intro, pick, points } : null
    }),
  }
}

export const factTexts = (f: SiteFacts) => [
  f.summary,
  f.description,
  ...f.questions.flatMap((q) => [q.q, q.a]),
  ...f.rivals.flatMap((r) => [r.intro, r.pick, ...r.points.flatMap((p) => [p.brand, p.rival])]),
]

export function factsPrompt(brand: Brand, rivals: Rival[]): string {
  return `Write what AI search engines need to know about ${brand.name} (${brand.url}), using only facts in the Lore.

- summary: one sentence, what it is and for whom.
- description: two or three short paragraphs.
- category: a schema.org applicationCategory such as BusinessApplication.
- pages: the main pages of ${brand.url} you know from the Lore (home, pricing and others), full URLs only.
- prices: each plan (name) and its price in a few words, such as "$100 a month". Empty if the Lore gives none.
- questions: 8 questions a buyer types into ChatGPT or Google before buying, each with a plain 2 to 4 sentence answer.
- rivals: one entry for each Rival below, in the same order, with its name exactly as written. For each: a fair intro, 4 to 6 points (topic, what ${brand.name} does, what the Rival does), and pick: who should choose which. For the Rival, use what is widely known about its product. Be factual and fair; never slam the Rival. Only for a Rival's prices, or a fact you are unsure of, write "Check their site".

${rivals.map((r) => `- ${r.name} (${r.url})${r.why ? `: ${r.why}` : ''}`).join('\n') || '(no Rivals)'}`
}

export function namedRivals(facts: SiteFacts | null, rivals: Pick<Rival, 'name'>[]): SiteFacts | null {
  if (!facts) return null
  return { ...facts, rivals: facts.rivals.slice(0, rivals.length).map((r, i) => ({ ...r, name: rivals[i].name })) }
}

export async function writeFacts(brandId: number, signal?: AbortSignal) {
  const brand = await getBrand(brandId)
  if (!brand) return { value: null, error: 'No Brand', slipped: [] }
  const rivals = await listRivals(brandId)
  const phrases = await neverSayFor(brandId)
  const read = (value: unknown) => namedRivals(readFacts(value), rivals)
  return askChecked(
    phrases,
    (fix) => askJson({ brandId, slice: SLICE, task: 'outbound.web', prompt: factsPrompt(brand, rivals) + fix, schema: FACTS_SCHEMA, read, timeoutMs: 300_000, signal }),
    factTexts,
  )
}

export function llmsTxt(brand: Pick<Brand, 'name' | 'url'>, facts: SiteFacts, extra: { title: string; path: string }[] = []): string {
  const root = brand.url.replace(/\/$/, '')
  const pages = facts.pages.map((p) => `- [${p.title}](${p.url})${p.note ? `: ${p.note}` : ''}`)
  const more = extra.map((e) => `- [${e.title}](${root}/${e.path})`)
  const prices = facts.prices.map((p) => `- ${p.name}: ${p.price}`)
  return [
    `# ${brand.name}`,
    '',
    `> ${facts.summary}`,
    '',
    facts.description,
    '',
    ...(pages.length ? ['## Pages', '', ...pages, ''] : []),
    ...(prices.length ? ['## Prices', '', ...prices, ''] : []),
    ...(more.length ? ['## Compare and questions', '', ...more, ''] : []),
  ].join('\n')
}

export function organizationLd(brand: Pick<Brand, 'name' | 'url'>, facts: SiteFacts) {
  return { '@context': 'https://schema.org', '@type': 'Organization', name: brand.name, url: brand.url, description: facts.summary }
}

const priceNumber = (price: string) => {
  const match = price.replace(/,/g, '').match(/\$?\s*(\d+(?:\.\d+)?)/)
  return match ? match[1] : null
}

export function productLd(brand: Pick<Brand, 'name' | 'url'>, facts: SiteFacts) {
  const offers = facts.prices.flatMap((p) => {
    const price = priceNumber(p.price)
    return price === null ? [] : [{ '@type': 'Offer', name: p.name, price, priceCurrency: 'USD', url: brand.url }]
  })
  return {
    '@context': 'https://schema.org',
    '@type': 'SoftwareApplication',
    name: brand.name,
    url: brand.url,
    description: facts.description.split('\n')[0],
    applicationCategory: facts.category,
    operatingSystem: 'Web',
    ...(offers.length ? { offers } : {}),
  }
}

export function faqLd(questions: QA[]) {
  return {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: questions.map((q) => ({ '@type': 'Question', name: q.q, acceptedAnswer: { '@type': 'Answer', text: q.a } })),
  }
}

const yamlString = (text: string) => JSON.stringify(text)
const cell = (text: string) => text.replace(/\|/g, '\\|').replace(/\n/g, ' ')

export function vsPage(brandName: string, rival: SiteFacts['rivals'][number]): string {
  return [
    '---',
    `title: ${yamlString(`${brandName} vs ${rival.name}`)}`,
    `description: ${yamlString(`A fair side-by-side of ${brandName} and ${rival.name}.`)}`,
    '---',
    '',
    `# ${brandName} vs ${rival.name}`,
    '',
    rival.intro,
    '',
    `| | ${cell(brandName)} | ${cell(rival.name)} |`,
    '| --- | --- | --- |',
    ...rival.points.map((p) => `| ${cell(p.topic)} | ${cell(p.brand)} | ${cell(p.rival)} |`),
    '',
    '## Which one to pick',
    '',
    rival.pick,
    '',
  ].join('\n')
}

export function questionsPage(brandName: string, questions: QA[]): string {
  return [
    '---',
    `title: ${yamlString(`${brandName}: questions people ask`)}`,
    '---',
    '',
    `# Questions people ask about ${brandName}`,
    '',
    ...questions.flatMap((q) => [`## ${q.q}`, '', q.a, '']),
    '<script type="application/ld+json">',
    JSON.stringify(faqLd(questions)),
    '</script>',
    '',
  ].join('\n')
}

export interface WebFile {
  path: string
  label: string
  kind: 'llms.txt' | 'JSON-LD' | 'Compare page' | 'Questions page'
  text: string
}

export function buildWebFiles(brand: Pick<Brand, 'name' | 'url'>, facts: SiteFacts): WebFile[] {
  const vs = facts.rivals.map((r) => ({ path: `content/vs/${slug(r.name.replace(/\s*\(.*\)$/, ''))}.mdx`, rival: r }))
  const json = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`
  return [
    {
      path: 'public/llms.txt',
      label: 'llms.txt',
      kind: 'llms.txt',
      text: llmsTxt(brand, facts, [...vs.map((v) => ({ title: `${brand.name} vs ${v.rival.name}`, path: v.path.replace(/^content\//, '').replace(/\.mdx$/, '') })), { title: 'Questions people ask', path: 'questions' }]),
    },
    { path: 'public/schema/organization.json', label: 'Who we are', kind: 'JSON-LD', text: json(organizationLd(brand, facts)) },
    { path: 'public/schema/product.json', label: 'What we sell', kind: 'JSON-LD', text: json(productLd(brand, facts)) },
    { path: 'public/schema/faq.json', label: 'Questions', kind: 'JSON-LD', text: json(faqLd(facts.questions)) },
    ...vs.map((v) => ({ path: v.path, label: `vs ${v.rival.name.replace(/\s*\(.*\)$/, '')}`, kind: 'Compare page' as const, text: vsPage(brand.name, v.rival) })),
    { path: 'content/questions.mdx', label: 'Questions page', kind: 'Questions page', text: questionsPage(brand.name, facts.questions) },
  ]
}

export interface PagePayload {
  why: string
  batch: string
  file: string
  label: string
  fileKind: WebFile['kind']
}

export function readPagePayload(value: unknown): PagePayload | null {
  if (!isRecord(value)) return null
  const batch = readString(value.batch)
  const file = readString(value.file)
  return batch && file && !file.includes('..') && !file.startsWith('/')
    ? { batch, file, why: readString(value.why) ?? '', label: readString(value.label) ?? file, fileKind: (readString(value.fileKind) ?? 'llms.txt') as WebFile['kind'] }
    : null
}

export async function saveWebFiles(brandId: number, files: WebFile[]): Promise<number[]> {
  const batch = new Date().toISOString()
  const ids: number[] = []
  for (const f of files) {
    const payload: PagePayload = { why: 'Files that help AI search find the Brand', batch, file: f.path, label: f.label, fileKind: f.kind }
    ids.push(await addDraft({ brandId, slice: SLICE, kind: 'page', channel: 'website', title: f.path, body: f.text, payload }))
  }
  return ids
}

export async function latestPages(brandId: number): Promise<{ draft: Draft; page: PagePayload }[]> {
  const read = (await listDrafts({ brandId, slice: SLICE, kind: 'page' }))
    .map((draft) => ({ draft, page: readPagePayload(draft.payload) }))
    .filter((d): d is { draft: Draft; page: PagePayload } => !!d.page)
  if (!read.length) return []
  const latest = read.reduce((a, b) => (a.page.batch > b.page.batch ? a : b)).page.batch
  return read.filter((d) => d.page.batch === latest).sort((a, b) => a.draft.id - b.draft.id)
}

async function approvedFiles(items: { draft: Draft; page: PagePayload }[]) {
  const approved = items.filter((i) => ['approved', 'scheduled', 'failed'].includes(i.draft.status))
  if (!approved.length) throw new Error('None of these files is checked yet. Say yes to them in Check first.')
  const out: { path: string; text: string }[] = []
  for (const item of approved) {
    const draft = await assertApproved(item.draft.id)
    out.push({ path: item.page.file, text: draft.body })
  }
  return out
}

export async function exportWeb(items: { draft: Draft; page: PagePayload }[], into = 'exports') {
  const files = await approvedFiles(items)
  const dir = await exportDir(into, 'web')
  for (const f of files) await platform().files.writeText(`${dir}/${f.path}`, f.text)
  return { folder: dir, files: files.map((f) => f.path) }
}

const PROTECTED = ['main', 'master', 'trunk', 'production', 'prod']

export interface PrResult {
  branch: string
  commit: string
  url: string | null
  stoppedAt: 'commit' | 'push' | 'pr' | null
  detail: string
}

export async function openPullRequest(repo: string, brandName: string, items: { draft: Draft; page: PagePayload }[]): Promise<PrResult> {
  if (!repo.startsWith('/')) throw new Error('Type the full path of the folder, starting with /')
  const files = await approvedFiles(items)
  const run = platform().run
  const git = async (...args: string[]) => {
    const r = await run('git', args, { cwd: repo })
    if (r.code !== 0) throw new Error(r.stderr.trim() || r.stdout.trim() || `git ${args[0]} failed`)
    return r.stdout.trim()
  }
  if ((await run('git', ['rev-parse', '--is-inside-work-tree'], { cwd: repo })).code !== 0) throw new Error(`${repo} is not a git folder`)
  if (await git('status', '--porcelain')) throw new Error('That folder has changes that are not saved in git. Commit or put them away first.')
  const start = await git('rev-parse', '--abbrev-ref', 'HEAD')
  const branch = `lore/ai-search-${stamp()}`
  if (PROTECTED.includes(branch)) throw new Error('Lore never writes to the main branch')
  await git('checkout', '-b', branch)
  let commit = ''
  try {
    for (const f of files) await platform().files.writeText(`${repo}/${f.path}`, f.text)
    await git('add', '--', ...files.map((f) => f.path))
    await git('commit', '-m', `Add AI search files from Lore for ${brandName}`, '-m', files.map((f) => `- ${f.path}`).join('\n'))
    commit = await git('rev-parse', '--short', 'HEAD')
  } catch (error) {
    await run('git', ['checkout', start], { cwd: repo })
    await run('git', ['branch', '-D', branch], { cwd: repo })
    throw error
  }
  const back = () => run('git', ['checkout', start], { cwd: repo })
  const remote = await run('git', ['remote'], { cwd: repo })
  if (!remote.stdout.trim()) {
    await back()
    return { branch, commit, url: null, stoppedAt: 'push', detail: 'The files are committed on their own branch. This folder has no GitHub remote, so there is nothing to push to.' }
  }
  const push = await run('git', ['push', '-u', 'origin', branch], { cwd: repo })
  if (push.code !== 0) {
    await back()
    return { branch, commit, url: null, stoppedAt: 'push', detail: push.stderr.trim() || 'git push failed' }
  }
  const pr = await run('gh', ['pr', 'create', '--head', branch, '--title', `AI search files for ${brandName}`, '--body', `Made by Lore after Check.\n\n${files.map((f) => `- \`${f.path}\``).join('\n')}`], { cwd: repo })
  await back()
  if (pr.code !== 0) return { branch, commit, url: null, stoppedAt: 'pr', detail: pr.stderr.trim() || 'gh pr create failed' }
  return { branch, commit, url: pr.stdout.trim().split('\n').pop() ?? null, stoppedAt: null, detail: 'Pull request opened' }
}
