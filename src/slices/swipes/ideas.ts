import { askJson } from '../../core/ai'
import { addDraft } from '../../core/drafts'
import { readJson } from '../../core/read'
import type { Rival } from '../../core/rivals'
import { normalizeUrl } from '../../core/url'
import { platform } from '../../platform'
import {
  ASKING_SCHEMA,
  AD_KIND_WORDS,
  ORIGINS,
  POST_SCHEMA,
  REPLY_SCHEMA,
  RIVAL_SCHEMA,
  SOURCE_WORDS,
  TEARDOWN_SCHEMA,
  isLink,
  linkSource,
  oembedUrl,
  readAsks,
  readOembed,
  readPage,
  readRivalFinds,
  readStackPost,
  readTeardown,
  readWritten,
  usefulFacts,
  stackLibraryDir,
  PICTURE_TYPES,
  type Origin,
  type PageFacts,
  type Source,
  type Teardown,
} from './logic'

const SLICE = 'swipes'
const BROWSER = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15'

export interface Idea {
  id: number
  brandId: number
  origin: Origin
  source: Source
  url: string | null
  name: string
  line: string
  note: string | null
  picturePath: string | null
  rivalId: number | null
  rivalName: string | null
  outlier: number | null
  teardown: Teardown | null
  createdAt: string
}

type Row = Record<string, unknown>

function toIdea(row: Row): Idea {
  return {
    id: Number(row.id),
    brandId: Number(row.brand_id),
    origin: row.origin as Origin,
    source: row.source as Source,
    url: (row.url as string | null) ?? null,
    name: String(row.name),
    line: String(row.line),
    note: (row.note as string | null) ?? null,
    picturePath: (row.picture_path as string | null) ?? null,
    rivalId: row.rival_id == null ? null : Number(row.rival_id),
    rivalName: (row.rival_name as string | null) ?? null,
    outlier: row.outlier == null ? null : Number(row.outlier),
    teardown: readTeardown(readJson(row.teardown_json as string | null)),
    createdAt: String(row.created_at),
  }
}

export async function listIdeas(brandId: number): Promise<Idea[]> {
  const rows = await platform().sql.select<Row>('SELECT * FROM swipes_items WHERE brand_id = ? ORDER BY created_at DESC, id DESC', [brandId])
  const ideas = rows.map(toIdea)
  return ORIGINS.flatMap((origin) => {
    const group = ideas.filter((idea) => idea.origin === origin)
    return origin === 'outlier' ? group.sort((a, b) => (b.outlier ?? 0) - (a.outlier ?? 0)) : group
  })
}

export async function getIdea(id: number): Promise<Idea | null> {
  const [row] = await platform().sql.select<Row>('SELECT * FROM swipes_items WHERE id = ?', [id])
  return row ? toIdea(row) : null
}

async function ideaByUrl(brandId: number, url: string): Promise<Idea | null> {
  const [row] = await platform().sql.select<Row>('SELECT * FROM swipes_items WHERE brand_id = ? AND url = ?', [brandId, url])
  return row ? toIdea(row) : null
}

interface NewIdea {
  brandId: number
  origin: Origin
  source: Source
  url: string | null
  name: string
  line: string
  note?: string | null
  picturePath?: string | null
  rivalId?: number | null
  rivalName?: string | null
  outlier?: number | null
}

async function insertIdea(idea: NewIdea): Promise<{ id: number; added: boolean }> {
  const { rowsAffected, lastInsertId } = await platform().sql.execute(
    `INSERT INTO swipes_items (brand_id, origin, source, url, name, line, note, picture_path, rival_id, rival_name, outlier, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (brand_id, url) DO NOTHING`,
    [
      idea.brandId,
      idea.origin,
      idea.source,
      idea.url,
      idea.name,
      idea.line,
      idea.note ?? null,
      idea.picturePath ?? null,
      idea.rivalId ?? null,
      idea.rivalName ?? null,
      idea.outlier ?? null,
      new Date().toISOString(),
    ],
  )
  if (rowsAffected > 0) return { id: Number(lastInsertId), added: true }
  const existing = idea.url ? await ideaByUrl(idea.brandId, idea.url) : null
  return { id: existing?.id ?? 0, added: false }
}

export function linkKey(link: string): string {
  return normalizeUrl(link)
}

export async function readLink(url: string, source: Source): Promise<PageFacts | null> {
  const embed = oembedUrl(url, source)
  if (embed) {
    const response = await platform().http({ url: embed, timeoutMs: 20_000 }).catch(() => null)
    const facts = response?.ok ? readOembed(readJson(response.text)) : null
    if (facts) return facts
  }
  const response = await platform()
    .http({ url, headers: { 'user-agent': BROWSER, accept: 'text/html,*/*' }, timeoutMs: 20_000 })
    .catch(() => null)
  if (!response?.ok) return null
  return usefulFacts(readPage(response.text, response.url || url))
}

async function keepPicture(brandId: number, ideaId: number, imageUrl: string): Promise<string | null> {
  const response = await platform()
    .http({ url: imageUrl, headers: { 'user-agent': BROWSER }, responseType: 'bytes', timeoutMs: 20_000 })
    .catch(() => null)
  const type = (response?.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase()
  const extension = PICTURE_TYPES[type]
  if (!response?.ok || !response.bytes?.length || !extension) return null
  const path = `brands/${brandId}/ideas/${ideaId}.${extension}`
  await platform().files.writeBytes(path, response.bytes)
  return path
}

async function absolute(path: string): Promise<string> {
  return path.startsWith('/') ? path : `${(await platform().files.dataDir()).replace(/\/$/, '')}/${path}`
}

function teardownPrompt(input: { source: Source; url: string | null; facts: PageFacts | null; words: string | null; picture: boolean }): string {
  const { facts } = input
  return [
    'Someone saved this ad or post to learn from it.',
    `Where it is from: ${SOURCE_WORDS[input.source]}`,
    input.url && `Link: ${input.url}`,
    facts?.title && `Title: ${facts.title}`,
    facts?.description && `Description: ${facts.description}`,
    facts?.text && `Words on the page:\n${facts.text.slice(0, 3000)}`,
    input.words && `Its words:\n${input.words}`,
    input.picture && 'Its picture is attached. Look at it.',
    !facts && input.url && 'We could not read the page. Open the link to read it.',
    '',
    'Say what makes it work: its hook, what kind of ad it is, its angle, its call to action, and why it works in one sentence.',
    "Then write one line of what our Brand could take from it, in our Brand's Voice.",
    'Use plain words a 12-year-old knows.',
  ]
    .filter((line) => line !== null && line !== undefined && line !== false)
    .join('\n')
}

async function writeTeardown(idea: { id: number; brandId: number; source: Source; url: string | null }, facts: PageFacts | null, words: string | null, picture: string | null): Promise<Teardown> {
  const answer = await askJson({
    brandId: idea.brandId,
    slice: SLICE,
    task: 'swipes.teardown',
    prompt: teardownPrompt({ source: idea.source, url: idea.url, facts, words, picture: Boolean(picture) }),
    schema: TEARDOWN_SCHEMA,
    read: readTeardown,
    images: picture ? [picture] : undefined,
    tools: !facts && idea.url ? ['WebFetch'] : undefined,
    timeoutMs: 180_000,
  })
  if (!answer.value) throw new Error(answer.error ?? 'Lore could not read it')
  if (!answer.value.seen) throw new Error('Lore could not open that post. Paste its words instead.')
  await platform().sql.execute('UPDATE swipes_items SET teardown_json = ? WHERE id = ?', [JSON.stringify(answer.value), idea.id])
  return answer.value
}

export type SaveResult = { idea: Idea; again: boolean }

export async function saveIdea(brandId: number, input: string, onStep: (words: string) => void = () => {}): Promise<SaveResult> {
  const text = input.trim()
  if (!text) throw new Error('Paste a link or some words first')
  const link = isLink(text) ? linkKey(text) : null
  if (link) {
    const existing = await ideaByUrl(brandId, link)
    if (existing) return { idea: existing, again: true }
  }
  const source = link ? linkSource(link) : 'text'
  let facts: PageFacts | null = null
  if (link) {
    onStep(`Reading ${new URL(link).hostname.replace(/^www\./, '')}`)
    facts = await readLink(link, source)
  }
  const { id } = await insertIdea({
    brandId,
    origin: 'saved',
    source,
    url: link,
    name: facts?.title?.slice(0, 80) ?? (link ? new URL(link).hostname : 'Your words'),
    line: facts?.description?.slice(0, 300) ?? (link ? link : text.slice(0, 300)),
  })
  try {
    const picture = facts?.image ? await keepPicture(brandId, id, facts.image) : null
    if (picture) await platform().sql.execute('UPDATE swipes_items SET picture_path = ? WHERE id = ?', [picture, id])
    onStep('Working out why it works')
    const teardown = await writeTeardown({ id, brandId, source, url: link }, facts, link ? null : text, picture ? await absolute(picture) : null)
    await platform().sql.execute('UPDATE swipes_items SET name = ?, line = ? WHERE id = ?', [teardown.name, teardown.line, id])
  } catch (error) {
    await platform().sql.execute('DELETE FROM swipes_items WHERE id = ?', [id])
    throw error
  }
  return { idea: (await getIdea(id))!, again: false }
}

export async function saveDroppedPicture(brandId: number, picture: { name: string; type: string; bytes: Uint8Array }, onStep: (words: string) => void = () => {}): Promise<SaveResult> {
  const extension = PICTURE_TYPES[picture.type.toLowerCase()]
  if (!extension) throw new Error('Drop a PNG, JPG, WebP or GIF picture')
  const { id } = await insertIdea({ brandId, origin: 'saved', source: 'picture', url: null, name: picture.name.replace(/\.[a-z0-9]+$/i, '').slice(0, 80) || 'A picture', line: 'A dropped picture' })
  try {
    const path = `brands/${brandId}/ideas/${id}.${extension}`
    await platform().files.writeBytes(path, picture.bytes)
    await platform().sql.execute('UPDATE swipes_items SET picture_path = ? WHERE id = ?', [path, id])
    onStep('Working out why it works')
    const teardown = await writeTeardown({ id, brandId, source: 'picture', url: null }, null, null, await absolute(path))
    await platform().sql.execute('UPDATE swipes_items SET name = ?, line = ? WHERE id = ?', [teardown.name, teardown.line, id])
  } catch (error) {
    await platform().sql.execute('DELETE FROM swipes_items WHERE id = ?', [id])
    throw error
  }
  return { idea: (await getIdea(id))!, again: false }
}

export async function pictureUrl(path: string): Promise<string | null> {
  const files = platform().files
  if (!path.startsWith('/') || path.startsWith(await files.dataDir())) return files.url(path)
  const bytes = await files.readBytes(path).catch(() => null)
  return bytes ? URL.createObjectURL(new Blob([bytes as BlobPart])) : null
}

export async function ensureTeardown(idea: Idea): Promise<Idea> {
  if (idea.teardown) return idea
  const words = [idea.rivalName && `From our rival ${idea.rivalName}.`, idea.name, idea.line, idea.note].filter(Boolean).join('\n')
  const picture = idea.picturePath ? await absolute(idea.picturePath) : null
  await writeTeardown(idea, null, words, picture)
  return (await getIdea(idea.id))!
}

export async function checkRival(brandId: number, rival: Rival): Promise<number> {
  const answer = await askJson({
    brandId,
    slice: SLICE,
    task: 'swipes.rival',
    prompt: [
      `Our rival is ${rival.name} (${rival.url}).`,
      rival.adLibraryUrl && `Their ad library page: ${rival.adLibraryUrl}`,
      '',
      `Search the web for what ${rival.name} has put out in the last 60 days: new ads, offers and claims (their site, their posts, launch pages, news).`,
      'Give up to 5 real finds, newest first, each with the public page where it shows and their own words.',
      'Only things you actually found. An empty list is fine.',
    ]
      .filter((line) => line !== null)
      .join('\n'),
    schema: RIVAL_SCHEMA,
    read: readRivalFinds,
    tools: ['WebSearch'],
    timeoutMs: 300_000,
  })
  if (!answer.value) throw new Error(answer.error ?? `Could not check ${rival.name}`)
  let added = 0
  for (const find of answer.value) {
    const result = await insertIdea({
      brandId,
      origin: 'rival',
      source: linkSource(find.url),
      url: linkKey(find.url),
      name: rival.name,
      line: find.line,
      note: [find.what === 'ad' ? 'A new ad' : find.what === 'offer' ? 'A new offer' : 'A new claim', find.when].filter(Boolean).join(', '),
      rivalId: rival.id,
      rivalName: rival.name,
    })
    if (result.added) added += 1
  }
  return added
}

export async function findAsking(brandId: number): Promise<number> {
  const answer = await askJson({
    brandId,
    slice: SLICE,
    task: 'swipes.asking',
    prompt: [
      'Find public posts from the last few months where a real person asks for what our Brand sells, or complains about the problem it solves.',
      "Look on Reddit, X, Hacker News, forums, review sites and job posts. Pick search words from our Story.",
      'Give up to 8, each with its link, where it is, what they asked close to their own words, and why it is a fit.',
      'Only real posts you found. Skip anything written by a company selling something.',
    ].join('\n'),
    schema: ASKING_SCHEMA,
    read: readAsks,
    tools: ['WebSearch'],
    timeoutMs: 300_000,
  })
  if (!answer.value) throw new Error(answer.error ?? 'Could not look for people asking')
  let added = 0
  for (const ask of answer.value) {
    const result = await insertIdea({ brandId, origin: 'asking', source: linkSource(ask.url), url: linkKey(ask.url), name: ask.where, line: ask.quote, note: ask.why })
    if (result.added) added += 1
  }
  return added
}

export async function makeOneLikeIt(idea: Idea): Promise<number> {
  const teardown = idea.teardown ?? (await ensureTeardown(idea)).teardown!
  const answer = await askJson({
    brandId: idea.brandId,
    slice: SLICE,
    task: 'swipes.make',
    prompt: [
      'Write one post for our Brand, made like this idea that works for someone else.',
      `Who made the idea: ${teardown.name}`,
      `Its line: ${teardown.line}`,
      `Its hook: ${teardown.hook}`,
      `What kind: ${AD_KIND_WORDS[teardown.kind]}`,
      `Its angle: ${teardown.angle}`,
      `Its call to action: ${teardown.cta}`,
      `Why it works: ${teardown.why}`,
      `What we could take: ${teardown.take}`,
      '',
      'Keep the same kind of hook and the same shape. Never copy their words or name them. Pick the channel it fits best.',
      "Write it in our Brand's Voice, about what our Brand sells, ready to post.",
    ].join('\n'),
    schema: POST_SCHEMA,
    read: (value) => readWritten(value),
    timeoutMs: 180_000,
  })
  if (!answer.value) throw new Error(answer.error ?? 'Lore could not write it')
  return addDraft({
    brandId: idea.brandId,
    slice: SLICE,
    kind: 'post',
    channel: answer.value.channel,
    title: `Like ${teardown.name}`,
    body: answer.value.body,
    payload: { fromSwipeId: idea.id, why: `Made like an idea from ${teardown.name}: ${teardown.why}`, receiptId: answer.receiptId },
  })
}

export async function writeAnswer(idea: Idea): Promise<number> {
  const channel = idea.source === 'page' || idea.source === 'text' || idea.source === 'ad_library' ? 'other' : idea.source
  const answer = await askJson({
    brandId: idea.brandId,
    slice: SLICE,
    task: 'swipes.answer',
    prompt: [
      `Someone asked this in public on ${idea.name}${idea.url ? ` (${idea.url})` : ''}:`,
      `"${idea.line}"`,
      '',
      'Write a short reply from our Brand. Help them first. Mention what we sell only where it truly answers them, once, with no hard sell.',
      'Under 90 words, in our Voice, the way a real person replies on that site.',
    ].join('\n'),
    schema: REPLY_SCHEMA,
    read: (value) => readWritten(value, channel),
    timeoutMs: 120_000,
  })
  if (!answer.value) throw new Error(answer.error ?? 'Lore could not write the answer')
  return addDraft({
    brandId: idea.brandId,
    slice: SLICE,
    kind: 'reply',
    channel,
    title: `Answer on ${idea.name}`,
    body: answer.value.body,
    payload: { fromSwipeId: idea.id, why: `Someone on ${idea.name} asked: "${idea.line}"`, replyTo: idea.url, receiptId: answer.receiptId },
  })
}

export async function importOutliers(brandId: number, brandName: string, minimum = 3): Promise<number> {
  const library = stackLibraryDir(await platform().files.homeDir())
  const folders = await platform().files.list(library).catch(() => [] as string[])
  let added = 0
  for (const folder of folders) {
    const dir = `${library}/${folder}`
    const post = readStackPost(readJson(await platform().files.readText(`${dir}/post.json`).catch(() => null)), dir, brandName)
    if (!post || post.outlier < minimum) continue
    const url = linkKey(post.url)
    const result = await insertIdea({
      brandId,
      origin: 'outlier',
      source: post.source,
      url,
      name: post.author,
      line: post.text || 'A post with no words',
      picturePath: post.picture,
      outlier: post.outlier,
    })
    if (result.added) added += 1
    else await platform().sql.execute('UPDATE swipes_items SET outlier = ? WHERE brand_id = ? AND url = ?', [post.outlier, brandId, url])
  }
  return added
}
