import { describe, expect, it } from 'vitest'
import { addDraft, listDrafts } from '../../core/drafts'
import { addEvent } from '../../core/events'
import { startTestWithBrand } from '../../core/testing'
import { platform } from '../../platform'
import type { AiRequest } from '../../platform/types'
import { channelLabel, readPosts, readStarterIdeas, shortLabel, type Post } from './ai'
import { changes, connect, editCard, loadBoard, moveCard, place, removeCard, removeLine, saveChanges, undo, writeFromCard, type Board, type BoardCard } from './board'
import { addIdea, loadIdeas, startIdeas } from './ideas'
import { isTablePaste, parsePaste, visibleRange } from './table'
import { makeRest, week, type WeekState } from './week'

const card = (id: number, x = 0, y = 0): BoardCard => ({ id, ref: null, kind: 'note', title: `Card ${id}`, body: '', channel: null, speaker: null, status: null, x, y })
const board = (): Board => ({ cards: [card(1), card(2, 300), card(3, 600)], lines: [], undo: [] })
const post = (n: number, idea = 'What broke first'): Post => ({ idea, channel: 'x', title: `Post ${n}`, body: `Body ${n}`, why: `Because ${n}` })
const posts = (from: number, count: number) => ({ posts: Array.from({ length: count }, (_, i) => ({ ...post(from + i), channel: 'X' })) })

describe('board edits', () => {
  it('moves, connects, deletes and undoes the last step', () => {
    let b = moveCard(board(), 1, 50, 60)
    expect(b.cards[0]).toMatchObject({ x: 50, y: 60 })
    b = connect(b, 1, 2)
    b = connect(b, 2, 1)
    b = connect(b, 1, 1)
    expect(b.lines).toEqual([{ from: 1, to: 2 }])
    b = connect(b, 2, 3)
    b = removeCard(b, 2)
    expect(b.cards.map((c) => c.id)).toEqual([1, 3])
    expect(b.lines).toEqual([])
    b = undo(b)
    expect(b.cards.map((c) => c.id).sort()).toEqual([1, 2, 3])
    expect(b.lines).toHaveLength(2)
    b = undo(b)
    expect(b.lines).toEqual([{ from: 1, to: 2 }])
    b = undo(b)
    b = undo(b)
    expect(b.cards[0]).toMatchObject({ x: 0, y: 0 })
    expect(undo(b)).toBe(b)
  })

  it('removes a line and brings it back', () => {
    const b = removeLine(connect(board(), 1, 3), { from: 3, to: 1 })
    expect(b.lines).toEqual([])
    expect(undo(b).lines).toEqual([{ from: 1, to: 3 }])
  })

  it('saves positions and lines as you go, and a delete survives a reload until undone', async () => {
    const { brand } = await startTestWithBrand()
    await addIdea(brand.id, 'What broke first')
    await addIdea(brand.id, 'Share it in one line')
    await addDraft({ brandId: brand.id, slice: 'drop', kind: 'post', channel: 'x', title: 'Hello', body: 'Hello world' })
    let b = await loadBoard(brand.id)
    expect(b.cards.map((c) => c.kind)).toEqual(['idea', 'idea', 'draft'])
    const [a, c, d] = b.cards
    const step = (next: Board) => {
      const list = changes(b, next)
      b = next
      return saveChanges(brand.id, list)
    }
    await step(moveCard(b, a.id, 222, 333))
    await step(connect(b, a.id, d.id))
    await step(removeCard(b, c.id))
    let again = await loadBoard(brand.id)
    expect(again.cards.map((x) => x.id)).toEqual([a.id, d.id])
    expect(again.cards[0]).toMatchObject({ x: 222, y: 333 })
    expect(again.lines).toEqual([{ from: a.id, to: d.id }])
    await step(undo(b))
    again = await loadBoard(brand.id)
    expect(again.cards.map((x) => x.id)).toEqual([a.id, c.id, d.id])
  })

  it('edits an idea card into the idea and a waiting draft card into the Draft', async () => {
    const { brand } = await startTestWithBrand()
    await addIdea(brand.id, 'Old idea')
    await addDraft({ brandId: brand.id, slice: 'drop', kind: 'post', channel: 'x', title: 'Hi', body: 'Old body' })
    const [idea, draft] = (await loadBoard(brand.id)).cards
    await editCard(idea, 'title', 'New idea')
    await editCard(draft, 'body', 'New body')
    expect((await editCard(draft, 'title', '  New title ')).title).toBe('New title')
    expect((await editCard(idea, 'body', 'Nope')).body).toBe('')
    expect((await loadIdeas(brand.id)).map((i) => i.text)).toEqual(['New idea'])
    expect((await listDrafts({ brandId: brand.id }))[0]).toMatchObject({ body: 'New body', title: 'New title' })
    expect((await loadBoard(brand.id)).cards[1]).toMatchObject({ title: 'New title', body: 'New body' })
  })
})

describe('the three samples', () => {
  const sampling: WeekState = { phase: 'sampling', ideas: ['What broke first'], rejected: [] }

  it('cannot skip to the rest', () => {
    expect(week({ phase: 'pick' }, { type: 'approve' })).toEqual({ phase: 'pick' })
    expect(week(sampling, { type: 'approve' })).toBe(sampling)
    expect(week({ phase: 'pick' }, { type: 'start', ideas: [] })).toEqual({ phase: 'pick' })
    const samples = week(sampling, { type: 'samples', samples: [post(1), post(2), post(3)] })
    expect(samples.phase).toBe('samples')
    const again = week(samples, { type: 'again' })
    expect(again).toMatchObject({ phase: 'sampling', rejected: [post(1), post(2), post(3)] })
    expect(week(samples, { type: 'approve' })).toMatchObject({ phase: 'making', made: [] })
  })

  it('makeRest refuses anything but approved samples and makes no call', async () => {
    const { brand, fake } = await startTestWithBrand({ ai: { 'canvas-more': posts(4, 2) } })
    const samples: WeekState = { phase: 'samples', ideas: ['x'], rejected: [], samples: [post(1)] }
    await expect(makeRest(brand.id, samples, { signal: new AbortController().signal, onMade: () => {} })).rejects.toThrow(/look right/)
    expect(fake.calls.ai).toHaveLength(0)
    expect(await listDrafts({ brandId: brand.id })).toHaveLength(0)
  })

  it('saves the samples, then makes the rest up to seven waiting Drafts with fromIdea and why', async () => {
    let n = 4
    const { brand, fake } = await startTestWithBrand({
      ai: {
        'canvas-more': (request: AiRequest) => {
          const count = (request.schema as { properties: { posts: { maxItems: number } } }).properties.posts.maxItems
          const json = posts(n, count)
          n += count
          return { ok: true, text: '', json, ms: 1, costUsd: 0 }
        },
      },
    })
    const state = week({ phase: 'samples', ideas: ['What broke first'], rejected: [], samples: [post(1), post(2), post(3)] }, { type: 'approve' })
    const seen: number[] = []
    const result = await makeRest(brand.id, state, { signal: new AbortController().signal, onMade: (made) => seen.push(made.length) })
    expect(result).toMatchObject({ error: null, stopped: false })
    expect(seen).toEqual([3, 5, 7])
    expect(fake.calls.ai).toHaveLength(2)
    const drafts = await listDrafts({ brandId: brand.id, slice: 'canvas', status: 'waiting' })
    expect(drafts).toHaveLength(7)
    expect(drafts[0].payload).toMatchObject({ fromIdea: 'What broke first', why: expect.any(String) })
  })

  it('Stop cancels the running AI call and saves nothing more', async () => {
    const stop = new AbortController()
    const { brand, fake } = await startTestWithBrand({
      ai: {
        'canvas-more': () => {
          setTimeout(() => stop.abort(), 5)
          return new Promise(() => {})
        },
      },
    })
    const state = week({ phase: 'samples', ideas: ['What broke first'], rejected: [], samples: [post(1), post(2), post(3)] }, { type: 'approve' })
    const result = await makeRest(brand.id, state, { signal: stop.signal, onMade: () => {} })
    expect(result).toMatchObject({ stopped: true })
    expect(fake.calls.ai[0].signal?.aborted).toBe(true)
    expect(result.made).toHaveLength(3)
    expect(await listDrafts({ brandId: brand.id })).toHaveLength(3)
    const making = { ...state, made: result.made }
    expect(week(making, { type: 'stop' }).phase).toBe('stopped')
    expect(week(week(making, { type: 'stop' }), { type: 'resume' }).phase).toBe('making')
    expect(week({ phase: 'sampling', ideas: ['a'], rejected: [] }, { type: 'stop' })).toEqual({ phase: 'pick' })
  })
})

describe('write from this', () => {
  it('writes from a card and the cards joined to it, and adds a waiting Draft card joined to it', async () => {
    const { brand, fake } = await startTestWithBrand({ ai: { 'canvas-write-from': posts(1, 1) } })
    await addIdea(brand.id, 'What broke first')
    await addIdea(brand.id, 'Share it in one line')
    let b = await loadBoard(brand.id)
    const [a, c] = b.cards
    const joined = connect(b, a.id, c.id)
    await saveChanges(brand.id, changes(b, joined))
    b = joined
    const made = await writeFromCard(brand.id, b, a.id)
    if ('error' in made) throw new Error(made.error)
    const call = fake.calls.ai[0]
    expect(call.task).toBe('canvas-write-from')
    expect(call.prompt).toContain('What broke first')
    expect(call.prompt).toContain('Share it in one line')
    expect(call.system).toContain("The Brand's Lore follows")
    expect(made.line).toEqual({ from: a.id, to: made.card.id })
    expect(made.card).toMatchObject({ kind: 'draft', status: 'waiting', title: 'Post 1', ...place('draft', 0) })
    const [draft] = await listDrafts({ brandId: brand.id, slice: 'canvas' })
    expect(draft).toMatchObject({ status: 'waiting', body: 'Body 1', payload: { fromIdea: 'What broke first' } })
    const again = await loadBoard(brand.id)
    expect(again.cards.filter((x) => x.kind === 'draft')).toHaveLength(1)
    expect(again.lines).toContainEqual({ from: a.id, to: made.card.id })
  })

  it('makes no Draft when stopped', async () => {
    const stop = new AbortController()
    const { brand } = await startTestWithBrand({ ai: { 'canvas-write-from': () => (setTimeout(() => stop.abort(), 5), new Promise(() => {})) } })
    await addIdea(brand.id, 'What broke first')
    const b = await loadBoard(brand.id)
    expect(await writeFromCard(brand.id, b, b.cards[0].id, stop.signal)).toEqual({ error: 'stopped' })
    expect(await listDrafts({ brandId: brand.id })).toEqual([])
  })
})

describe('rows on screen', () => {
  it('draws only the rows in view, plus a few around them', () => {
    expect(visibleRange(0, 440, 44, 5000, 0)).toEqual({ start: 0, end: 11 })
    expect(visibleRange(4400, 440, 44, 5000, 5)).toEqual({ start: 95, end: 116 })
    expect(visibleRange(10_000_000, 440, 44, 5000, 2).end).toBe(5000)
    expect(visibleRange(-50, 440, 44, 3, 6)).toEqual({ start: 0, end: 3 })
    expect(visibleRange(0, 440, 44, 0)).toEqual({ start: 0, end: 0 })
  })
})

describe('paste', () => {
  it('reads spreadsheet rows by position', () => {
    expect(parsePaste('Launch day\tWe shipped it\tX\tFounder\nSecond\tMore')).toEqual([
      { title: 'Launch day', body: 'We shipped it', channel: 'x', speaker: 'Founder' },
      { title: 'Second', body: 'More' },
    ])
  })

  it('reads a header row, quoted cells with new lines, and Windows line ends', () => {
    expect(parsePaste('Text\tTitle\r\n"Line one\nline ""two"""\tHi\r\n\r\n')).toEqual([{ body: 'Line one\nline "two"', title: 'Hi' }])
  })

  it('treats one plain line as a cell edit, not a paste of rows', () => {
    expect(isTablePaste('just words')).toBe(false)
    expect(isTablePaste('a\tb')).toBe(true)
  })
})

describe('reading the answers', () => {
  it('reads starter ideas', () => {
    expect(readStarterIdeas({ ideas: ['What broke first.', '  ', 'What broke first', 7] })).toEqual(['What broke first'])
    expect(readStarterIdeas({ ideas: [] })).toBeNull()
    expect(readStarterIdeas('nope')).toBeNull()
  })

  it('reads posts and ties each to a picked idea', () => {
    const ideas = ['What broke first', 'Share it in one line']
    const read = readPosts(
      { posts: [{ idea: 'share it in one line', channel: 'LinkedIn', title: 'A very long title that keeps going on and on', body: 'Hello', why: 'It is short.' }, { channel: 'fax', body: 'x' }, { idea: '?', channel: 'x', body: 'Hi' }] },
      ideas,
      3,
    )
    expect(read).toEqual([
      { idea: 'Share it in one line', channel: 'linkedin', title: 'A very long title that keeps…', body: 'Hello', why: 'It is short.' },
      { idea: 'What broke first', channel: 'x', title: 'Hi', body: 'Hi', why: 'Written from the idea "What broke first".' },
    ])
    expect(readPosts({ posts: [] }, ideas, 3)).toBeNull()
  })

  it('names the channel on a sample card', () => {
    expect(channelLabel('x')).toBe('X')
    expect(channelLabel('LinkedIn')).toBe('LinkedIn')
    expect(channelLabel('')).toBe('Any channel')
    expect(channelLabel(null)).toBe('Any channel')
  })

  it('keeps labels short', () => {
    expect(shortLabel('one two three four five six seven')).toBe('one two three four five six…')
    expect(shortLabel('  Short one. ')).toBe('Short one')
  })
})

describe('ideas', () => {
  it('starts five ideas once when there are none, and reads winners and saved ads', async () => {
    const { brand, fake } = await startTestWithBrand({ ai: { 'canvas-starter-ideas': { ideas: ['One', 'Two', 'Three', 'Four', 'Five'] } } })
    await Promise.all([startIdeas(brand.id), startIdeas(brand.id)])
    expect(fake.calls.ai).toHaveLength(1)
    const swipe = 'INSERT INTO swipes_items (brand_id, origin, source, url, name, line, rival_name, teardown_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
    await platform().sql.execute(swipe, [brand.id, 'saved', 'x', 'https://x.com/1', 'Someone', 'Their own line', null, null, '2026-12-01T00:00:00Z'])
    await platform().sql.execute(swipe, [brand.id, 'rival', 'ad_library', 'https://fb.com/2', 'Attio', 'CRM ad', 'Attio', JSON.stringify({ take: 'Your CRM is a folder of chats' }), '2026-12-02T00:00:00Z'])
    const draftId = await addDraft({ brandId: brand.id, slice: 'drop', kind: 'post', channel: 'x', title: 'Five jobs we gave an agent', body: 'b' })
    await addEvent(brand.id, 'winner', { draftId, amount: 1480 })
    const ideas = await loadIdeas(brand.id)
    expect(ideas[0]).toMatchObject({ label: 'Five jobs we gave an agent', code: 'Best post' })
    expect(ideas.at(-2)).toMatchObject({ label: 'Your CRM is a folder of…', text: 'Your CRM is a folder of chats', code: 'Attio' })
    expect(ideas.at(-1)).toMatchObject({ text: 'Their own line', code: 'Saved ad' })
    expect(ideas.filter((i) => i.code === 'Lore')).toHaveLength(5)
  })

  it('says what went wrong when Lore gives no ideas', async () => {
    const { brand } = await startTestWithBrand({ ai: { 'canvas-starter-ideas': { ideas: [] } } })
    expect(await startIdeas(brand.id)).toMatch(/shape/)
  })
})
