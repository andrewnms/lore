import { describe, expect, it } from 'vitest'
import { platform } from '../../platform'
import { addBrand } from '../../core/brands'
import { addDraft } from '../../core/drafts'
import { addEvent } from '../../core/events'
import type { LoreChange } from '../../core/lore'
import { writeLoreFile } from '../../core/lore'
import { addReceipt } from '../../core/receipts'
import { startTestWithBrand } from '../../core/testing'
import { excerpt, learnedLine, learnedNote, learnedPair, loadBriefing, moneyByChannel, moneyByDay, whatLoreLearned, nextStep, receiptChain, speakerLabel, swipesSaved, todayIndex, weekFacts, weekStart, whenLabel } from './briefing'

const thursday = new Date(2026, 11, 3, 10, 0)

async function dropSwipes() {
  const sql = platform().sql
  const tables = await sql.select<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'swipes\\_%' ESCAPE '\\'")
  for (const { name } of tables) await sql.execute(`DROP TABLE "${name}"`)
}

async function draft(brandId: number, status: string, extra: { createdAt?: string; sentAt?: string; body?: string } = {}) {
  const id = await addDraft({ brandId, slice: 'test', kind: 'post', channel: 'x', body: extra.body ?? `post ${status}` })
  await platform().sql.execute('UPDATE drafts SET status = ?, created_at = COALESCE(?, created_at), sent_at = ? WHERE id = ?', [
    status,
    extra.createdAt ?? null,
    extra.sentAt ?? null,
    id,
  ])
  return id
}

describe('nextStep', () => {
  it('asks to check waiting drafts first', () => {
    expect(nextStep({ waiting: 3, ready: 5, ideas: 0 })).toMatchObject({ headline: '3 posts are waiting for your OK', button: 'Check them', go: 'approve' })
    expect(nextStep({ waiting: 1, ready: 0, ideas: null }).headline).toBe('1 post is waiting for your OK')
  })
  it('points to the calendar when approved posts are not scheduled', () => {
    expect(nextStep({ waiting: 0, ready: 2, ideas: 0 })).toMatchObject({ headline: '2 posts are ready to go out', button: 'See the calendar', go: 'send' })
  })
  it('asks for a first idea only when the swipes tables exist and are empty', () => {
    expect(nextStep({ waiting: 0, ready: 0, ideas: 0 })).toMatchObject({ headline: 'Save an ad you like to get started', button: 'Find ideas', go: 'swipes' })
    expect(nextStep({ waiting: 0, ready: 0, ideas: null }).go).toBe('canvas')
  })
  it('otherwise plans the week', () => {
    expect(nextStep({ waiting: 0, ready: 0, ideas: 4 })).toMatchObject({ headline: 'Nothing waits. Plan your next week', button: 'Plan the week', go: 'canvas' })
  })
})

describe('local time', () => {
  it('starts the week on Monday at local midnight', () => {
    const start = weekStart(thursday)
    expect([start.getFullYear(), start.getMonth(), start.getDate(), start.getHours(), start.getMinutes()]).toEqual([2026, 10, 30, 0, 0])
    expect(weekStart(new Date(2026, 10, 30, 0, 0)).getDate()).toBe(30)
    expect(weekStart(new Date(2026, 10, 29, 23, 59)).getDate()).toBe(23)
  })
  it('labels today, yesterday and older days by the local calendar', () => {
    expect(whenLabel(new Date(2026, 11, 3, 0, 1).toISOString(), thursday)).toBe('Today 00:01')
    expect(whenLabel(new Date(2026, 11, 2, 23, 59).toISOString(), thursday)).toBe('Yesterday 23:59')
    expect(whenLabel(new Date(2026, 11, 4, 9, 0).toISOString(), thursday)).toBe('Tomorrow 09:00')
    expect(whenLabel(new Date(2026, 10, 30, 8, 30).toISOString(), thursday)).toBe('Mon 08:30')
    expect(whenLabel(new Date(2026, 10, 1, 8, 30).toISOString(), thursday)).toBe('Nov 1')
  })
})

describe('facts', () => {
  it('sums money and the share it cannot trace', () => {
    const facts = weekFacts(4, [
      { amount: 700, currency: 'USD', draftId: 1 },
      { amount: 300, currency: 'USD', draftId: null },
    ])
    expect(facts).toEqual({ sent: 4, made: 1000, currency: 'USD', untraced: 0.3 })
    expect(weekFacts(0, []).untraced).toBeNull()
  })

  it('counts only this week, in local time, for the picked brand', async () => {
    const { brand } = await startTestWithBrand()
    const other = await addBrand({ name: 'Bakery', url: 'https://bakery.example' })
    const monday = weekStart(thursday)
    const before = new Date(monday.getTime() - 60_000).toISOString()
    const after = new Date(monday.getTime() + 60_000).toISOString()
    await draft(brand.id, 'sent', { sentAt: after })
    await draft(brand.id, 'sent', { sentAt: before })
    await draft(other.id, 'sent', { sentAt: after })
    await addEvent(brand.id, 'sale', { amount: 100, currency: 'usd', draftId: 1, source: 'csv', externalId: 'a' }, after)
    await addEvent(brand.id, 'sale', { amount: 50, currency: 'usd', draftId: null, source: 'csv', externalId: 'b' }, after)
    await addEvent(brand.id, 'sale', { amount: 999, currency: 'usd', draftId: null, source: 'csv', externalId: 'c' }, before)
    await addEvent(other.id, 'sale', { amount: 10, currency: 'usd', draftId: null, source: 'csv', externalId: 'd' }, after)
    await addEvent(brand.id, 'winner', { draftId: 1, amount: 100 }, after)

    const mine = await loadBriefing(brand.id, thursday)
    expect(mine.facts).toEqual({ sent: 1, made: 150, currency: 'USD', untraced: 50 / 150 })
    const every = await loadBriefing(undefined, thursday)
    expect(every.facts.sent).toBe(2)
    expect(every.facts.made).toBe(160)
  })
})

describe('loadBriefing', () => {
  it('shows the newest eight waiting drafts and picks the next step', async () => {
    const { brand } = await startTestWithBrand()
    await dropSwipes()
    for (let i = 0; i < 10; i++) await draft(brand.id, 'waiting', { createdAt: new Date(2026, 11, 1, 9, i).toISOString(), body: `post ${i}` })
    await draft(brand.id, 'approved')
    const today = await loadBriefing(brand.id, thursday)
    expect(today.waiting).toBe(10)
    expect(today.drafts.map((d) => d.body)).toEqual(['post 9', 'post 8', 'post 7', 'post 6', 'post 5', 'post 4', 'post 3', 'post 2'])
    expect(today.step.go).toBe('approve')
    expect(today.ready).toBe(1)
  })

  it('works when the swipes tables are missing, and asks for ideas when they are empty', async () => {
    const { brand } = await startTestWithBrand()
    await dropSwipes()
    expect(await swipesSaved()).toBeNull()
    expect((await loadBriefing(brand.id, thursday)).step.go).toBe('canvas')
    await platform().sql.execute('CREATE TABLE swipes_items (id INTEGER PRIMARY KEY, brand_id INTEGER)')
    await platform().sql.execute('CREATE TABLE swipes_follows (id INTEGER PRIMARY KEY)')
    await platform().sql.execute('INSERT INTO swipes_follows (id) VALUES (1)')
    expect((await loadBriefing(brand.id, thursday)).step.go).toBe('swipes')
    await platform().sql.execute('INSERT INTO swipes_items (id, brand_id) VALUES (1, ?)', [brand.id + 1])
    expect(await swipesSaved()).toBe(1)
    expect((await loadBriefing(brand.id, thursday)).step.go).toBe('swipes')
    expect((await loadBriefing(undefined, thursday)).step.go).toBe('canvas')
    await platform().sql.execute('INSERT INTO swipes_items (id, brand_id) VALUES (2, ?)', [brand.id])
    expect((await loadBriefing(brand.id, thursday)).step.go).toBe('canvas')
  })
})

describe('panel words', () => {
  it('trims long text and uses the subject for emails', () => {
    expect(excerpt({ kind: 'post', title: null, body: 'First line.\n\nSecond part.' })).toBe('First line.')
    expect(excerpt({ kind: 'email', title: 'Quick question', body: 'Hi [First name],' })).toBe('Quick question')
    const long = excerpt({ kind: 'post', title: null, body: 'word '.repeat(60) })
    expect(long.length).toBeLessThanOrEqual(141)
    expect(long.endsWith('word…')).toBe(true)
  })
  it('says who the post speaks as', () => {
    expect(speakerLabel(null)).toBe('As the brand')
    expect(speakerLabel('Founder')).toBe('As the founder')
    expect(speakerLabel('Mira')).toBe('As Mira')
  })
})

describe('receiptChain', () => {
  it('walks from a receipt up to what started it and stops on a loop', async () => {
    const { brand } = await startTestWithBrand()
    const root = await addReceipt({ brandId: brand.id, slice: 'drop', task: 'read-site', ok: true })
    const mid = await addReceipt({ brandId: brand.id, slice: 'drop', task: 'write-lore', ok: true, parentId: root })
    const leaf = await addReceipt({ brandId: brand.id, slice: 'drop', task: 'first-posts', ok: false, parentId: mid })
    expect((await receiptChain(leaf)).map((r) => r.task)).toEqual(['first-posts', 'write-lore', 'read-site'])
    await platform().sql.execute('UPDATE receipts SET parent_id = ? WHERE id = ?', [leaf, root])
    expect((await receiptChain(leaf)).length).toBe(3)
    expect(await receiptChain(9999)).toEqual([])
  })
})

describe('what Lore learned', () => {
  const change = (id: number, file: LoreChange['file'], at: Date): LoreChange => ({ id, brandId: 1, file, before: 'a', after: 'b', reason: `why ${id}`, source: 'approve', at: at.toISOString() })

  it('is empty when nothing changed in the Voice or Never-say list since yesterday', () => {
    expect(whatLoreLearned([], thursday)).toBeNull()
    expect(whatLoreLearned([change(1, 'VOICE.md', new Date(2026, 11, 1, 23, 59)), change(2, 'LORE.md', new Date(2026, 11, 3, 9, 0))], thursday)).toBeNull()
  })

  it('picks the newest change and counts the ones since yesterday', () => {
    const learned = whatLoreLearned(
      [
        change(1, 'VOICE.md', new Date(2026, 11, 2, 0, 0)),
        change(2, 'DO_NOT_SAY.md', new Date(2026, 11, 3, 9, 30)),
        change(3, 'VOICE.md', new Date(2026, 11, 3, 8, 0)),
        change(4, 'VOICE.md', new Date(2026, 11, 1, 12, 0)),
      ],
      thursday,
    )
    expect(learned?.newest.reason).toBe('why 2')
    expect(learned?.count).toBe(3)
  })

  it('reads Voice changes for the picked brand and none for every brand', async () => {
    const { brand } = await startTestWithBrand()
    const now = new Date()
    expect((await loadBriefing(brand.id, now)).learned).toBeNull()
    await writeLoreFile(brand.id, 'VOICE.md', 'Say hi.', 'first', 'drop')
    await writeLoreFile(brand.id, 'VOICE.md', 'Say hello.', 'Use hello, not hi', 'approve')
    await writeLoreFile(brand.id, 'LORE.md', 'Story', 'story', 'drop')
    const today = await loadBriefing(brand.id, now)
    expect(today.learned?.newest).toMatchObject({ before: 'Say hi.', after: 'Say hello.', reason: 'Use hello, not hi' })
    expect(today.learned?.count).toBe(2)
    expect((await loadBriefing(undefined, now)).learned).toBeNull()
  })
})

describe('the line Lore learned', () => {
  it('shows only the first new line, in plain words', () => {
    const before = '# Voice\n\nCalm and plain.\n'
    expect(learnedLine({ before, after: `${before}\n## Do not do this again\n\n- Too long (about "One ask, start to finish:")\n` })).toBe('Too long (about "One ask, start to finish:")')
    expect(learnedLine({ before, after: `${before}\n- ~~Old **bold** line~~\n  → New line\n` })).toBe('Old bold line')
    expect(learnedLine({ before: null, after: '# Voice\n\nCalm and plain.' })).toBe('Calm and plain.')
    expect(learnedLine({ before, after: before })).toBeNull()
    expect(learnedLine({ before: null, after: `- ${'word '.repeat(60)}` }, 40)).toBe('word word word word word word word word…')
  })
})

describe('money this week', () => {
  const at = (day: number, hour: number) => new Date(2026, 10, day, hour, 0).toISOString()

  it('adds each sale to its local day, Monday first, and leaves out other weeks', () => {
    const days = moneyByDay(
      [
        { amount: 40, at: at(30, 0) },
        { amount: 10, at: at(30, 23) },
        { amount: 25, at: new Date(2026, 11, 3, 9, 0).toISOString() },
        { amount: 999, at: at(29, 23) },
        { amount: 5, at: new Date(2026, 11, 7, 0, 0).toISOString() },
      ],
      thursday,
    )
    expect(days).toEqual([50, 0, 0, 25, 0, 0, 0])
    expect(moneyByDay([], thursday)).toEqual([0, 0, 0, 0, 0, 0, 0])
    expect(todayIndex(thursday)).toBe(3)
    expect(todayIndex(new Date(2026, 11, 6, 12, 0))).toBe(6)
  })

  it('sums traced sales by channel, biggest first, top four', () => {
    const drafts = new Map([
      [1, { channel: 'x', kind: 'post' as const }],
      [2, { channel: 'linkedin', kind: 'post' as const }],
      [3, { channel: null, kind: 'email' as const }],
      [4, { channel: 'reddit', kind: 'post' as const }],
      [5, { channel: 'tiktok', kind: 'post' as const }],
      [6, { channel: 'X', kind: 'post' as const }],
    ])
    const sale = (amount: number, draftId: number | null) => ({ amount, currency: 'USD', draftId })
    expect(moneyByChannel([sale(100, 1), sale(50, 6), sale(200, 2), sale(30, 3), sale(10, 4), sale(5, 5), sale(500, null), sale(70, 99)], drafts)).toEqual([
      { channel: 'LinkedIn', sales: 1, money: 200 },
      { channel: 'X', sales: 2, money: 150 },
      { channel: 'Email', sales: 1, money: 30 },
      { channel: 'Reddit', sales: 1, money: 10 },
    ])
    expect(moneyByChannel([sale(500, null)], drafts)).toEqual([])
  })

  it('loads the days, the channels and the latest receipts for the picked brand', async () => {
    const { brand } = await startTestWithBrand()
    const post = await draft(brand.id, 'sent', { sentAt: new Date(2026, 11, 1, 9, 0).toISOString() })
    await addEvent(brand.id, 'sale', { amount: 80, currency: 'usd', draftId: post, source: 'csv', externalId: 'a' }, new Date(2026, 11, 1, 10, 0).toISOString())
    await addEvent(brand.id, 'sale', { amount: 20, currency: 'usd', draftId: null, source: 'csv', externalId: 'b' }, new Date(2026, 11, 3, 8, 0).toISOString())
    for (const task of ['read-site', 'write-lore', 'first-posts', 'critic', 'plan-week', 'write-hooks']) await addReceipt({ brandId: brand.id, slice: 'drop', task, ok: true })
    const today = await loadBriefing(brand.id, thursday)
    expect(today.days).toEqual([0, 80, 0, 20, 0, 0, 0])
    expect(today.channels).toEqual([{ channel: 'X', sales: 1, money: 80 }])
    expect(today.trace.map((r) => r.task)).toEqual(['write-hooks', 'plan-week', 'critic', 'first-posts', 'write-lore'])
  })
})

describe('the copy diff Lore learned', () => {
  const before = '# Voice\n\nCalm and plain.\n'
  it('reads the struck and new line Check writes', () => {
    expect(learnedPair({ before, after: `${before}\n## Copy diffs\n\n- ~~Our **advanced** platform delivers results.~~\n  → Made for the hours after launch.\n  Why: Too stiff. Check\n` })).toEqual({
      struck: 'Our advanced platform delivers results.',
      line: 'Made for the hours after launch.',
    })
    expect(learnedPair({ before, after: `${before}\n- (new)\n  → A brand new line.\n` })).toEqual({ struck: null, line: 'A brand new line.' })
    expect(learnedPair({ before, after: `${before}\n- ~~Cut this.~~\n  → (cut)\n` })).toEqual({ struck: 'Cut this.', line: null })
  })
  it('falls back to the first removed and the first added line', () => {
    expect(learnedPair({ before: 'Say hi.', after: 'Say hello.' })).toEqual({ struck: 'Say hi.', line: 'Say hello.' })
    expect(learnedPair({ before: null, after: '# Voice\n\nCalm and plain.' })).toEqual({ struck: null, line: 'Calm and plain.' })
    expect(learnedPair({ before, after: before })).toBeNull()
  })
  it('says only why', () => {
    expect(learnedNote({ reason: 'Too long. ' })).toBe('Too long.')
    expect(learnedNote({ reason: null })).toBe('')
  })
})
