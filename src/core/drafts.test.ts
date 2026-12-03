import { describe, expect, it } from 'vitest'
import { platform } from '../platform'
import { addDraft, assertApproved, countDrafts, decide, editDraft, editDraftTitle, getDraft, markSent, reopenDraft } from './drafts'
import { listLoreChanges, readLore, writeLoreFile } from './lore'
import { startTestWithBrand } from './testing'

describe('drafts', () => {
  it('assertApproved throws on waiting and rejected Drafts', async () => {
    const { brand } = await startTestWithBrand()
    const waiting = await addDraft({ brandId: brand.id, slice: 'social', kind: 'post', channel: 'x', body: 'Hello' })
    const rejected = await addDraft({ brandId: brand.id, slice: 'social', kind: 'post', channel: 'x', body: 'Nope' })
    await decide(rejected, 'rejected', 'off voice')
    await expect(assertApproved(waiting)).rejects.toThrow(/not approved/)
    await expect(assertApproved(rejected)).rejects.toThrow(/not approved/)
    await expect(markSent(waiting)).rejects.toThrow(/not approved/)
  })

  it('lets an approved Draft go out once', async () => {
    const { brand } = await startTestWithBrand()
    const id = await addDraft({ brandId: brand.id, slice: 'social', kind: 'post', channel: 'linkedin', body: 'Ship it' })
    await decide(id, 'approved')
    expect((await assertApproved(id)).status).toBe('approved')
    await markSent(id, 'buffer-123')
    expect(await getDraft(id)).toMatchObject({ status: 'sent', externalId: 'buffer-123' })
    await expect(assertApproved(id)).rejects.toThrow(/sent/)
  })

  it('records a Copy diff in VOICE.md when a body is edited before approving', async () => {
    const { brand } = await startTestWithBrand()
    await writeLoreFile(brand.id, 'VOICE.md', '# Voice\n\nShort and plain.\n', 'first Lore', 'drop')
    const id = await addDraft({ brandId: brand.id, slice: 'approve', kind: 'post', body: 'We leverage synergies.\nTry it today.' })
    const pairs = await editDraft(id, 'We help your team work together.\nTry it today.', 'no jargon')
    expect(pairs).toEqual([{ before: 'We leverage synergies.', after: 'We help your team work together.' }])
    const voice = (await readLore(brand.id))['VOICE.md']
    expect(voice).toContain('## Copy diffs')
    expect(voice).toContain('~~We leverage synergies.~~')
    expect(voice).toContain('Why: no jargon')
    const changes = await listLoreChanges(brand.id, 'VOICE.md')
    expect(changes[0]).toMatchObject({ source: 'copy-diff', reason: 'no jargon' })
    await decide(id, 'approved')
    await expect(editDraft(id, 'again')).rejects.toThrow(/only a waiting Draft/)
  })

  it('writes no made-up reason when a hand edit has none', async () => {
    const { brand } = await startTestWithBrand()
    await writeLoreFile(brand.id, 'VOICE.md', '# Voice\n', 'first Lore', 'drop')
    const id = await addDraft({ brandId: brand.id, slice: 'approve', kind: 'post', channel: 'x', body: 'Buy now!' })
    await editDraft(id, 'Have a look.')
    expect((await readLore(brand.id))['VOICE.md']).toBe(`# Voice\n\n## Copy diffs\n\n- ~~Buy now!~~\n  → Have a look.\n  (post on x, draft ${id})\n`)
    const other = await addDraft({ brandId: brand.id, slice: 'approve', kind: 'post', channel: 'x', body: 'Act fast' })
    await editDraft(other, 'Take your time', 'Sounds like an ad')
    expect((await readLore(brand.id))['VOICE.md']).toContain(`  → Take your time\n  Why: Sounds like an ad (post on x, draft ${other})\n`)
  })

  it('a No with a reason adds one line to VOICE.md, and undo takes it out', async () => {
    const { brand } = await startTestWithBrand()
    const start = '# Voice\n\nShort.\n\n## Copy diffs\n\n- ~~a~~\n  → b\n'
    await writeLoreFile(brand.id, 'VOICE.md', start, 'first Lore', 'drop')
    const id = await addDraft({ brandId: brand.id, slice: 'approve', kind: 'post', body: 'Huge sale today!\nBuy now.' })
    const silent = await addDraft({ brandId: brand.id, slice: 'approve', kind: 'post', body: 'Hi' })
    await decide(silent, 'rejected')
    expect((await readLore(brand.id))['VOICE.md']).toBe(start)

    const taught = '# Voice\n\nShort.\n\n## Do not do this again\n\n- Sounds like an ad (about "Huge sale today!")\n\n## Copy diffs\n\n- ~~a~~\n  → b\n'
    await decide(id, 'rejected', 'Sounds like an ad')
    await decide(id, 'rejected', 'Sounds like an ad')
    expect((await readLore(brand.id))['VOICE.md']).toBe(taught)
    expect((await listLoreChanges(brand.id, 'VOICE.md'))[0]).toMatchObject({ source: 'said-no', reason: 'Said no: Sounds like an ad' })

    const next = await addDraft({ brandId: brand.id, slice: 'approve', kind: 'post', body: 'We are the best.' })
    await decide(next, 'rejected', 'Not true')
    expect((await readLore(brand.id))['VOICE.md']).toContain('- Sounds like an ad (about "Huge sale today!")\n- Not true (about "We are the best.")\n\n## Copy diffs')

    await reopenDraft(next)
    expect((await readLore(brand.id))['VOICE.md']).toBe(taught)
  })

  it('reopens an approved or rejected Draft and refuses anything else', async () => {
    const { brand } = await startTestWithBrand()
    const id = await addDraft({ brandId: brand.id, slice: 'approve', kind: 'post', body: 'Hi' })
    await expect(reopenDraft(id)).rejects.toThrow(/waiting/)
    await decide(id, 'rejected', 'off voice')
    await reopenDraft(id)
    expect(await getDraft(id)).toMatchObject({ status: 'waiting', reason: null, decidedAt: null })
    await decide(id, 'approved')
    await reopenDraft(id)
    expect((await getDraft(id))?.status).toBe('waiting')
    await decide(id, 'approved')
    await markSent(id)
    await expect(reopenDraft(id)).rejects.toThrow(/sent/)
  })

  it('edits a waiting Draft title only', async () => {
    const { brand } = await startTestWithBrand()
    const id = await addDraft({ brandId: brand.id, slice: 'canvas', kind: 'post', title: 'Old', body: 'Hi' })
    await editDraftTitle(id, '  New title ')
    expect((await getDraft(id))?.title).toBe('New title')
    await editDraftTitle(id, '')
    expect((await getDraft(id))?.title).toBeNull()
    await decide(id, 'approved')
    await expect(editDraftTitle(id, 'Late')).rejects.toThrow(/only a waiting Draft/)
  })

  it('counts Drafts by Brand, status and time', async () => {
    const { brand } = await startTestWithBrand()
    const old = await addDraft({ brandId: brand.id, slice: 'social', kind: 'post', body: 'a' })
    const fresh = await addDraft({ brandId: brand.id, slice: 'social', kind: 'post', body: 'b' })
    await addDraft({ brandId: brand.id + 1, slice: 'social', kind: 'post', body: 'c' })
    for (const id of [old, fresh]) {
      await decide(id, 'approved')
      await markSent(id)
    }
    await platform().sql.execute("UPDATE drafts SET sent_at = '2020-01-01T00:00:00.000Z' WHERE id = ?", [old])
    expect(await countDrafts({ status: 'waiting' })).toBe(1)
    expect(await countDrafts({ brandId: brand.id, status: 'waiting' })).toBe(0)
    expect(await countDrafts({ brandId: brand.id, status: 'sent' })).toBe(2)
    expect(await countDrafts({ brandId: brand.id, status: 'sent', since: '2025-01-01T00:00:00.000Z' })).toBe(1)
  })
})
