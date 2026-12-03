import { describe, expect, it } from 'vitest'
import { addDraft, decide, getDraft, reopenDraft, type Draft } from '../../core/drafts'
import { readLore, writeLoreFile } from '../../core/lore'
import { startTestWithBrand } from '../../core/testing'
import { keyIntent, startInbox, step, type Inbox, type InboxAction } from './inbox'
import { applyReviewReply, buildReviewHtml, escapeHtml, parseReviewReply, weekForReview } from './review'
import { readRewrite, rewriteDraft } from './rewrite'
import { speakerLine, whyOf } from './words'

const run = (inbox: Inbox, ...actions: InboxAction[]) => {
  const saved = []
  const reopened = []
  for (const action of actions) {
    const result = step(inbox, action)
    inbox = result.inbox
    if (result.save) saved.push(result.save)
    if (result.reopen) reopened.push(result.reopen)
  }
  return { inbox, saved, reopened }
}

describe('the inbox', () => {
  it('moves and stops at both ends of the list', () => {
    const start = startInbox([1, 2, 3])
    expect(run(start, { type: 'move', by: -1 }).inbox.at).toBe(0)
    expect(run(start, { type: 'move', by: 1 }, { type: 'move', by: 1 }, { type: 'move', by: 1 }).inbox.at).toBe(2)
    expect(run(start, { type: 'at', index: 9 }).inbox.at).toBe(2)
  })

  it('hands each yes or no over to save at once', () => {
    const first = run(startInbox([1, 2, 3]), { type: 'decide', verdict: 'approved' })
    expect(first.inbox).toEqual({ ids: [2, 3], at: 0, done: [{ id: 1, verdict: 'approved', reason: undefined, index: 0 }] })
    expect(first.saved).toEqual([{ id: 1, verdict: 'approved', reason: undefined, index: 0 }])
    const second = run(first.inbox, { type: 'decide', verdict: 'rejected', reason: '  too salesy ' })
    expect(second.saved).toEqual([{ id: 2, verdict: 'rejected', reason: 'too salesy', index: 0 }])
    expect(second.inbox.done.map((d) => d.id)).toEqual([1, 2])
  })

  it('undo reopens the last one and brings it back to the middle, as far back as the visit goes', () => {
    const { inbox } = run(startInbox([1, 2, 3]), { type: 'move', by: 1 }, { type: 'decide', verdict: 'approved' }, { type: 'decide', verdict: 'rejected' })
    expect(inbox.ids).toEqual([1])
    const once = run(inbox, { type: 'undo' })
    expect(once.reopened.map((d) => d.id)).toEqual([3])
    expect(once.inbox).toMatchObject({ ids: [1, 3], at: 1 })
    const twice = run(once.inbox, { type: 'move', by: -1 }, { type: 'undo' })
    expect(twice.reopened.map((d) => d.id)).toEqual([2])
    expect(twice.inbox).toEqual({ ids: [1, 2, 3], at: 1, done: [] })
    expect(run(twice.inbox, { type: 'undo' }).reopened).toEqual([])
    expect(twice.saved).toEqual([])
  })

  it('forgets a decision that could not be saved, so undo skips it', () => {
    const { inbox } = run(startInbox([1, 2]), { type: 'decide', verdict: 'approved' }, { type: 'decide', verdict: 'approved' }, { type: 'forget', id: 2 })
    expect(run(inbox, { type: 'undo' }).reopened.map((d) => d.id)).toEqual([1])
  })

  it('deciding the last one lands on the one before; an empty inbox ignores yes', () => {
    const end = run(startInbox([1, 2]), { type: 'move', by: 1 }, { type: 'decide', verdict: 'approved' })
    expect(end.inbox.at).toBe(0)
    const empty = run(end.inbox, { type: 'decide', verdict: 'approved' }, { type: 'decide', verdict: 'approved' })
    expect(empty.inbox.ids).toEqual([])
    expect(empty.saved.map((c) => c.id)).toEqual([1])
  })

  it('a reload keeps the one being judged', () => {
    const { inbox } = run(startInbox([1, 2, 3]), { type: 'decide', verdict: 'approved' }, { type: 'move', by: 1 })
    expect(run(inbox, { type: 'load', ids: [4, 2, 3] }).inbox).toMatchObject({ ids: [4, 2, 3], at: 2 })
  })

  it('a yes saved and then undone is waiting again in the database', async () => {
    const { brand } = await startTestWithBrand()
    const id = await addDraft({ brandId: brand.id, slice: 'drop', kind: 'post', body: 'A' })
    const { saved, reopened } = run(startInbox([id]), { type: 'decide', verdict: 'rejected', reason: 'no' }, { type: 'undo' })
    await decide(saved[0].id, saved[0].verdict, saved[0].reason)
    expect(await getDraft(id)).toMatchObject({ status: 'rejected', reason: 'no' })
    await reopenDraft(reopened[0].id)
    expect(await getDraft(id)).toMatchObject({ status: 'waiting', reason: null, decidedAt: null })
  })

  it('maps keys to moves', () => {
    expect(keyIntent({ key: 'j' })).toEqual({ type: 'move', by: 1 })
    expect(keyIntent({ key: 'K' })).toEqual({ type: 'move', by: -1 })
    expect(keyIntent({ key: 'ArrowDown' })).toEqual({ type: 'move', by: 1 })
    expect(keyIntent({ key: 'ArrowRight' })).toEqual({ type: 'move', by: 1 })
    expect(keyIntent({ key: 'ArrowLeft' })).toEqual({ type: 'move', by: -1 })
    expect(keyIntent({ key: 'Enter', metaKey: true })).toEqual({ type: 'decide', verdict: 'approved' })
    expect(keyIntent({ key: 'Enter' })).toBeNull()
    expect(keyIntent({ key: 'x' })).toEqual({ type: 'no' })
    expect(keyIntent({ key: 'e' })).toEqual({ type: 'edit' })
    expect(keyIntent({ key: 'u' })).toEqual({ type: 'undo' })
    expect(keyIntent({ key: 'x', metaKey: true })).toBeNull()
  })
})

describe('the rewrite answer', () => {
  it('reads the new text and drops wrapping', () => {
    expect(readRewrite({ body: 'Ask once.', change: 'Cut it' })).toEqual({ body: 'Ask once.', change: 'Cut it' })
    expect(readRewrite({ body: '```\nAsk once.\n```' })).toEqual({ body: 'Ask once.', change: null })
    expect(readRewrite({ body: '"Ask once."' })?.body).toBe('Ask once.')
    expect(readRewrite({ body: '   ' })).toBeNull()
    expect(readRewrite({ text: 'Ask once.' })).toBeNull()
    expect(readRewrite('Ask once.')).toBeNull()
  })

  it('rewrites with the Lore and keeps a Copy diff', async () => {
    const { fake, brand } = await startTestWithBrand({ ai: { 'rewrite-shorter': { body: 'Ask once.', change: 'Cut the second line' } } })
    await writeLoreFile(brand.id, 'VOICE.md', '# Voice\n\nShort.\n', 'test', 'test')
    const id = await addDraft({ brandId: brand.id, slice: 'drop', kind: 'post', channel: 'x', body: 'Connect your AI.\nAsk once.' })
    const { draft } = await rewriteDraft(id, 'shorter')
    expect(draft.body).toBe('Ask once.')
    expect((await getDraft(id))?.body).toBe('Ask once.')
    expect(fake.calls.ai[0].system).toContain('Short.')
    expect(fake.calls.ai[0].prompt).toContain('Connect your AI.')
    expect((await readLore(brand.id))['VOICE.md']).toContain('Why: Made it shorter')
  })

  it('leaves the Draft alone when the answer is bad', async () => {
    const { brand } = await startTestWithBrand({ ai: { 'rewrite-plain': { nope: true } } })
    const id = await addDraft({ brandId: brand.id, slice: 'drop', kind: 'post', body: 'Buy now!' })
    await expect(rewriteDraft(id, 'plain')).rejects.toThrow(/expected shape/)
    expect((await getDraft(id))?.body).toBe('Buy now!')
  })
})

describe('the reply code', () => {
  it('reads yes and change lines, with notes, from a quoted reply', () => {
    const reply = `Looks good mostly!\n\n> My answers:\n>\n> LORE-12-YES\n> lore-13-change: drop the price, it's old\nLORE-14-CHANGE\nLORE-12-CHANGE: ignored, 12 came first`
    expect(parseReviewReply(reply)).toEqual([
      { id: 12, answer: 'yes', note: null },
      { id: 13, answer: 'change', note: "drop the price, it's old" },
      { id: 14, answer: 'change', note: null },
    ])
  })

  it('splits two codes on one line and ignores look-alikes', () => {
    expect(parseReviewReply('LORE-1-YES LORE-2-CHANGE: shorter')).toEqual([
      { id: 1, answer: 'yes', note: null },
      { id: 2, answer: 'change', note: 'shorter' },
    ])
    expect(parseReviewReply('LORE-x-YES LORE-3-MAYBE LORE-4-YESS')).toEqual([])
  })

  it("applies the client's answers only to this Brand's waiting Drafts", async () => {
    const { brand } = await startTestWithBrand()
    const a = await addDraft({ brandId: brand.id, slice: 'drop', kind: 'post', body: 'A' })
    const b = await addDraft({ brandId: brand.id, slice: 'drop', kind: 'post', body: 'B' })
    const other = await addDraft({ brandId: brand.id + 1, slice: 'drop', kind: 'post', body: 'C' })
    const result = await applyReviewReply(brand.id, `LORE-${a}-YES\nLORE-${b}-CHANGE: warmer\nLORE-${other}-YES\nLORE-999-YES`)
    expect(result).toEqual({ approved: [a], changed: [b], skipped: [other, 999] })
    expect(await getDraft(a)).toMatchObject({ status: 'approved' })
    expect(await getDraft(b)).toMatchObject({ status: 'rejected', reason: 'The client asked for a change: warmer' })
    expect(await getDraft(other)).toMatchObject({ status: 'waiting' })
    expect((await applyReviewReply(brand.id, `LORE-${a}-YES`)).skipped).toEqual([a])
  })
})

describe('the client page', () => {
  const draft = (over: Partial<Draft>): Draft => ({
    id: 7,
    brandId: 1,
    slice: 'drop',
    kind: 'post',
    channel: 'x',
    speaker: null,
    title: null,
    body: 'Hi',
    payload: null,
    status: 'waiting',
    reason: null,
    criticScore: null,
    createdAt: new Date().toISOString(),
    decidedAt: null,
    scheduledFor: null,
    sentAt: null,
    externalId: null,
    ...over,
  })

  it('escapes every text and needs no outside files', () => {
    const html = buildReviewHtml({
      brand: { name: 'Tom & <Jerry>', url: 'https://x.test' },
      drafts: [draft({ body: '<script>alert(1)</script> "quoted"', title: "<img src=x onerror='1'>", kind: 'ad' })],
      replyTo: 'me@team-brain.com',
      client: '</script><b>',
    })
    expect(html).toContain('Tom &amp; &lt;Jerry&gt;')
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt; &quot;quoted&quot;')
    expect(html).toContain('&lt;img src=x onerror=&#39;1&#39;&gt;')
    expect(html).not.toContain('<script>alert')
    expect(html).not.toContain('<img')
    expect(html.match(/<\/script>/g)).toHaveLength(2)
    expect(html).not.toMatch(/\b(src|href)=["'](https?:)?\/\//)
    expect(html).not.toMatch(/<link\b|@import|url\(/)
    expect(html).toContain('Made with Lore')
    expect(html).toContain('LORE-7-YES')
  })

  it('keeps the reply address inside its JSON', () => {
    const html = buildReviewHtml({ brand: { name: 'B', url: '' }, drafts: [draft({})], replyTo: 'a</script>@b.c' })
    expect(html).toContain('a\\u003c/script\\u003e@b.c')
  })

  it("takes only this week's waiting Drafts, oldest first", async () => {
    const { brand } = await startTestWithBrand()
    const first = await addDraft({ brandId: brand.id, slice: 'drop', kind: 'post', body: 'one' })
    const second = await addDraft({ brandId: brand.id, slice: 'drop', kind: 'post', body: 'two' })
    const old = await addDraft({ brandId: brand.id, slice: 'drop', kind: 'post', body: 'old' })
    const { platform } = await import('../../platform')
    await platform().sql.execute('UPDATE drafts SET created_at = ? WHERE id = ?', ['2020-01-01T00:00:00.000Z', old])
    expect((await weekForReview(brand.id)).map((d) => d.id)).toEqual([first, second])
  })
})

describe('plain words', () => {
  it('names the Speaker and why a Draft exists', () => {
    expect(speakerLine('Founder', 'Team Brain')).toBe('As the founder')
    expect(speakerLine(null, 'Team Brain')).toBe('As Team Brain')
    expect(speakerLine('Mira', 'Team Brain')).toBe('As Mira')
    expect(escapeHtml(`<a href="x">'`)).toBe('&lt;a href=&quot;x&quot;&gt;&#39;')
    const base = { slice: 'drop', payload: null } as unknown as Draft
    expect(whyOf(base)).toBe('Made from your website')
    expect(whyOf({ ...base, payload: { why: "Made from Notion's ad" } })).toBe("Made from Notion's ad")
  })
})
