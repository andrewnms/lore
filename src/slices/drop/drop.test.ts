import { describe, expect, it } from 'vitest'
import { addBrand, brandSite, listBrands } from '../../core/brands'
import { listDrafts } from '../../core/drafts'
import { readLore } from '../../core/lore'
import { listReceipts } from '../../core/receipts'
import { listRivals } from '../../core/rivals'
import { startTest } from '../../core/testing'
import { DropError, existingBrand, readFetched, readQuestions, readRivals, readWritten, runDrop, type WorkerId } from './drop'

const WORDS = 'We bake slow sourdough loaves every morning and sell them to cafés across Leeds. '.repeat(8)

const home = `<html><head><title>Bramble</title><meta property="og:site_name" content="Bramble"><link rel="stylesheet" href="/s.css"></head>
<body><a href="/about">About</a><h1>Artisanal bread for everyone</h1><p>${WORDS}</p><script src="https://connect.facebook.net/en_US/fbevents.js"></script></body></html>`

const RIVALS = {
  rivals: [
    { name: 'Crust Co', url: 'https://crust.co', why: 'Also sells bread to cafés.' },
    { name: 'Loaf', url: 'https://loaf.example', why: 'A bakery down the road.' },
    { name: 'Rise', url: 'https://rise.example', why: 'Delivers bread at dawn.' },
  ],
}

const WRITTEN = {
  name: 'Bramble',
  story: '# Story\n\nBramble bakes slow sourdough for cafés in Leeds.',
  voice: '# Voice\n\nWarm and plain.\n\n1. **Say the time.** Example: "Baked at 4am."',
  neverSay: '# Never-say list\n\n- **Artisanal** — empty word',
  lock: { logo: null, colors: [{ name: 'Moss', hex: '#1D3B2A' }, { name: 'Bad', hex: 'green' }], fonts: [{ role: 'heading', family: 'Fraunces' }] },
  diff: { before: 'Artisanal bread for everyone', after: 'Sourdough for Leeds cafés, baked at 4am.', why: 'Says who it is for and drops a word we never say.' },
  x: [
    { title: '4am', body: 'Our ovens go on at 4am.', why: 'From your about page' },
    { title: 'Cafés', body: 'Forty cafés in Leeds pour coffee next to our bread.', why: 'From your home page' },
  ],
  linkedin: { title: 'Why slow', body: 'We could bake faster. We do not.', why: 'From your story' },
}

const SEARCH = { questions: [{ question: 'best bakery for cafés leeds', found: true, shown: '' }, { question: 'sourdough wholesale', found: false, shown: 'Crust Co' }, { question: 'bread delivery at dawn', found: false, shown: 'Rise' }] }

function fakes(overrides: Record<string, unknown> = {}) {
  return {
    ai: { 'drop-rivals': RIVALS, 'drop-ai-search': SEARCH, 'drop-write-lore': WRITTEN, ...overrides },
    http: {
      'https://bramble.co': { text: home, url: 'https://bramble.co/' },
      'https://bramble.co/about': `<h1>About</h1><p>${WORDS}</p>`,
      'https://bramble.co/s.css': 'h1{font-family:Fraunces;color:#1d3b2a}',
      'https://bramble.co/robots.txt': 'User-agent: *\nAllow: /',
      'https://bramble.co/llms.txt': '<!doctype html><html>404</html>',
      'https://crust.co': '<h1>Bread, fast</h1>',
    },
  }
}

describe('runDrop', () => {
  it('reads the site, finds rivals, checks search, writes the Lore and saves the Brand, Rivals and three waiting Drafts', async () => {
    const fake = await startTest(fakes())
    const lines: [WorkerId, string, string][] = []
    const result = await runDrop({ kind: 'link', url: 'https://bramble.co' }, (id, line, state) => lines.push([id, line, state]))

    expect(result.brand).toMatchObject({ name: 'Bramble', url: 'https://bramble.co', active: false })
    expect(result.site.pages).toBe(2)
    expect(result.search).toMatchObject({ tags: ['Meta pixel'], files: { robots: true, sitemap: false, llms: false, jsonLd: false } })
    expect(result.rivals[0].headline).toBe('Bread, fast')

    const lore = await readLore(result.brand.id)
    expect(lore['LORE.md']).toBe(`${WRITTEN.story}\n`)
    expect(lore['VOICE.md']).toContain('## Copy diffs\n\n- ~~Artisanal bread for everyone~~\n  → Sourdough for Leeds cafés')
    expect(JSON.parse(lore['BRAND.lock.json']).colors).toEqual([{ name: 'Moss', hex: '#1d3b2a' }])

    const rivals = await listRivals(result.brand.id)
    expect(rivals.map((r) => r.name)).toEqual(['Crust Co', 'Loaf', 'Rise'])
    expect(rivals[0].adLibraryUrl).toContain('facebook.com/ads/library')

    const drafts = await listDrafts({ brandId: result.brand.id })
    expect(drafts).toHaveLength(3)
    expect(drafts.every((d) => d.status === 'waiting' && d.slice === 'drop' && d.kind === 'post')).toBe(true)
    expect(drafts.map((d) => d.channel).sort()).toEqual(['linkedin', 'x', 'x'])
    expect(drafts.find((d) => d.channel === 'linkedin')).toMatchObject({ speaker: 'Founder', payload: { why: 'From your story' } })

    expect(fake.calls.ai.map((c) => c.task).sort()).toEqual(['drop-ai-search', 'drop-rivals', 'drop-write-lore'])
    expect(fake.calls.ai.find((c) => c.task === 'drop-rivals')?.tools).toEqual(['WebSearch'])
    expect((await listReceipts({ slice: 'drop' })).length).toBe(3)
    expect(lines.filter(([, , state]) => state === 'done').map(([id]) => id).sort()).toEqual(['rivals', 'search', 'site', 'writer'])
  })

  it('falls back to the AI reading the site when the page is all JavaScript', async () => {
    const base = fakes({ 'drop-read-site': { name: 'Bramble', headline: 'Bread', description: 'A bakery', text: WORDS } })
    const fake = await startTest({ ...base, http: { ...base.http, 'https://bramble.co': '<html><body><div id="root"></div><script src="/app.js"></script></body></html>' } })
    const result = await runDrop({ kind: 'link', url: 'https://bramble.co' }, () => {})
    expect(result.site.viaAi).toBe(true)
    expect(result.site.headline).toBe('Bread')
    expect(result.site.text).toContain('slow sourdough')
    expect(fake.calls.ai.find((c) => c.task === 'drop-read-site')?.tools).toEqual(['WebFetch'])
  })

  it('says the link cannot be reached and saves nothing', async () => {
    await startTest({ ai: {}, http: { 'https://gone.example': { status: 503, text: 'down' } } })
    await expect(runDrop({ kind: 'link', url: 'https://gone.example' }, () => {})).rejects.toMatchObject({ reason: 'unreachable' })
    await expect(runDrop({ kind: 'link', url: 'https://nothing-here.example' }, () => {})).rejects.toBeInstanceOf(DropError)
    expect(await listBrands()).toEqual([])
  })

  it('keeps going without rivals when the rival finder fails, but stops when the writer fails', async () => {
    await startTest(fakes({ 'drop-rivals': 'not json' }))
    const result = await runDrop({ kind: 'link', url: 'https://bramble.co' }, () => {})
    expect(result.rivals).toEqual([])
    expect(await listDrafts({ brandId: result.brand.id })).toHaveLength(3)

    await startTest(fakes({ 'drop-write-lore': { name: 'Bramble' } }))
    await expect(runDrop({ kind: 'link', url: 'https://bramble.co' }, () => {})).rejects.toMatchObject({ reason: 'ai' })
    expect(await listBrands()).toEqual([])
  })

  it('works from a short description when there is no website', async () => {
    const fake = await startTest(fakes())
    const result = await runDrop({ kind: 'words', text: 'We bake sourdough for cafés in Leeds' }, () => {})
    expect(brandSite(result.brand)).toBeNull()
    expect(result.brand.active).toBe(false)
    expect(result.search?.files).toEqual({ robots: false, sitemap: false, llms: false, jsonLd: false })
    expect(fake.calls.http.map((c) => c.url).sort()).toEqual(['https://crust.co', 'https://loaf.example', 'https://rise.example'])
    expect(await existingBrand({ kind: 'words', text: 'We bake sourdough for cafés in Leeds' })).toBeNull()
    expect(fake.calls.ai.find((c) => c.task === 'drop-write-lore')?.prompt).toContain('No website. The owner says')
  })
})

const never = () => new Promise<never>(() => {})

describe('a run that does not end', () => {
  it('marks a worker that runs out of time as could not finish and goes on without it', async () => {
    await startTest(fakes({ 'drop-rivals': never }))
    const lines: [WorkerId, string, string][] = []
    const result = await runDrop({ kind: 'link', url: 'https://bramble.co' }, (id, line, state) => lines.push([id, line, state]), { limitMs: 30 })
    expect(result.rivals).toEqual([])
    expect(lines).toContainEqual(['rivals', 'Could not finish in time', 'failed'])
    expect(await listRivals(result.brand.id)).toEqual([])
    expect(await listDrafts({ brandId: result.brand.id })).toHaveLength(3)
  })

  it('stops with an error when the writer runs out of time, and saves nothing', async () => {
    await startTest(fakes({ 'drop-write-lore': never }))
    await expect(runDrop({ kind: 'link', url: 'https://bramble.co' }, () => {}, { limitMs: 30 })).rejects.toMatchObject({ reason: 'slow' })
    expect(await listBrands()).toEqual([])
  })

  it('Stop ends every worker and leaves no Brand, Rivals or Drafts', async () => {
    const fake = await startTest(fakes({ 'drop-write-lore': never, 'drop-rivals': never, 'drop-ai-search': never }))
    const stop = new AbortController()
    const run = runDrop({ kind: 'link', url: 'https://bramble.co' }, () => {}, { signal: stop.signal })
    await new Promise((resolve) => setTimeout(resolve, 20))
    stop.abort()
    await expect(run).rejects.toMatchObject({ reason: 'stopped' })
    expect(fake.calls.ai.map((c) => c.task).sort()).toEqual(['drop-ai-search', 'drop-rivals', 'drop-write-lore'])
    expect(fake.calls.ai.every((c) => c.signal?.aborted)).toBe(true)
    expect(await listBrands()).toEqual([])
    expect(await listDrafts({})).toEqual([])
    expect((await listReceipts({ slice: 'drop' })).every((r) => !r.ok)).toBe(true)
  })
})

describe('the same link twice', () => {
  it('finds the Brand that already has this site', async () => {
    await startTest()
    const brand = await addBrand({ name: 'Team Brain', url: 'https://team-brain.com' })
    expect(await existingBrand({ kind: 'link', url: 'https://www.team-brain.com/' })).toMatchObject({ id: brand.id })
    expect(await existingBrand({ kind: 'link', url: 'https://notion.com' })).toBeNull()
  })

  it('does not switch the active Brand while adding another one', async () => {
    await startTest(fakes())
    const first = await addBrand({ name: 'Team Brain', url: 'https://team-brain.com' })
    const result = await runDrop({ kind: 'link', url: 'https://bramble.co' }, () => {})
    const brands = await listBrands()
    expect(brands.find((b) => b.active)?.id).toBe(first.id)
    expect(brands.map((b) => b.id)).toContain(result.brand.id)
  })
})

describe('read() for every AI answer', () => {
  it('reads the site the AI fetched', () => {
    expect(readFetched({ name: 'B', headline: 'H', description: 'D', text: WORDS })).toMatchObject({ name: 'B', text: WORDS.trim() })
    expect(readFetched({ name: 'B', text: 'too short' })).toBeNull()
    expect(readFetched('junk')).toBeNull()
  })

  it('reads three rivals', () => {
    expect(readRivals(RIVALS)).toHaveLength(3)
    expect(readRivals({ rivals: [...RIVALS.rivals.slice(0, 2), { name: 'No link', why: 'x' }] })).toBeNull()
    expect(readRivals({ rivals: [...RIVALS.rivals.slice(0, 2), { name: 'Bad', url: 'not a url', why: 'x' }] })).toBeNull()
    expect(readRivals({ rivals: [...RIVALS.rivals, RIVALS.rivals[0]] })).toHaveLength(3)
    expect(readRivals([1, 2, 3])).toBeNull()
  })

  it('reads the buyer questions', () => {
    expect(readQuestions(SEARCH)).toEqual(SEARCH.questions)
    expect(readQuestions({ questions: SEARCH.questions.map((q) => ({ ...q, found: 'yes' })) })).toBeNull()
    expect(readQuestions({ questions: SEARCH.questions.slice(0, 2) })).toBeNull()
    expect(readQuestions(null)).toBeNull()
  })

  it('reads the written Lore', () => {
    const written = readWritten(WRITTEN)
    expect(written?.lock.colors).toEqual([{ name: 'Moss', hex: '#1d3b2a' }])
    expect(written?.x).toHaveLength(2)
    expect(readWritten({ ...WRITTEN, diff: { before: 'a', after: 'b' } })).toBeNull()
    expect(readWritten({ ...WRITTEN, x: [WRITTEN.x[0]] })).toBeNull()
    expect(readWritten({ ...WRITTEN, linkedin: { title: 'x' } })).toBeNull()
    expect(readWritten({ ...WRITTEN, story: '   ' })).toBeNull()
    expect(readWritten('{"name": "junk"')).toBeNull()
    expect(readWritten({ ...WRITTEN, story: JSON.stringify(WRITTEN.story) })?.story).toBe(WRITTEN.story)
    const quoted = '# Story\n\n"Quoted" on purpose, and long enough to be a real file.'
    expect(readWritten({ ...WRITTEN, story: quoted })?.story).toBe(quoted)
    expect(readWritten({ ...WRITTEN, story: 'backed' })).toBeNull()
    expect(readWritten({ ...WRITTEN, voice: 'backed' })).toBeNull()
    expect(readWritten({ ...WRITTEN, neverSay: `re${WRITTEN.neverSay}` })?.neverSay).toBe(WRITTEN.neverSay)
  })
})
