import { describe, expect, it } from 'vitest'
import { addDraft, decide, getDraft } from '../../core/drafts'
import { listEvents } from '../../core/events'
import { listLinks } from '../../core/links'
import { startTestWithBrand } from '../../core/testing'
import type { HttpRequest } from '../../platform/types'
import { BUFFER_URL, bufferRequest, createPostInput, readChannels, readCreatePost, readGraphql, readPost, type BufferChannel } from './buffer'
import { fitProblem, placeOf } from './places'
import { addSpeaker, fanOut, listSpeakers, loadPosts, movePost, openByHand, planApproved, postedByHand, readFanout, refreshPosts, sendPosts, swapLinks, whyItStays, BRAND_SPEAKER, type Speaker } from './social'
import { addDays, dayKey, moveToDay, spread, startOfWeek, weekDays } from './week'

const ok = (data: unknown) => ({ status: 200, text: JSON.stringify({ data }) })

const CHANNELS = [
  { id: 'ch_x', name: 'teambrain', displayName: 'Team Brain', service: 'twitter', type: 'profile', organizationId: 'org_1', isDisconnected: false, isLocked: false, isQueuePaused: false },
  { id: 'ch_li', name: 'dru', displayName: null, service: 'linkedin', type: 'profile', organizationId: 'org_1', isDisconnected: false, isLocked: false, isQueuePaused: false },
  { id: 'ch_tt', name: 'tb', displayName: 'tb', service: 'tiktok', type: 'business', organizationId: 'org_1', isDisconnected: true, isLocked: false, isQueuePaused: false },
]

function fakeBuffer(posts: Record<string, unknown> = {}) {
  let next = 1
  return (request: HttpRequest) => {
    const { query, variables } = JSON.parse(request.body ?? '{}') as { query: string; variables: Record<string, { [k: string]: unknown }> }
    if (request.headers?.authorization !== 'Bearer tok_test') return { status: 200, text: JSON.stringify({ data: null, errors: [{ message: 'Not authorized', extensions: { code: 'UNAUTHORIZED' } }] }) }
    if (query.includes('GetOrganizations')) return ok({ account: { organizations: [{ id: 'org_1', name: 'Team Brain' }] } })
    if (query.includes('GetChannels')) return ok({ channels: CHANNELS })
    if (query.includes('CreatePost')) {
      const input = variables.input
      if (String(input.text).includes('REJECT')) return ok({ createPost: { message: 'Text is too long for this network' } })
      return ok({ createPost: { post: { id: `post_${next++}`, dueAt: input.dueAt, status: 'scheduled' } } })
    }
    if (query.includes('GetPost')) return ok({ post: posts[String(variables.input.id)] ?? null })
    return { status: 200, text: JSON.stringify({ data: null, errors: [{ message: 'Unknown', extensions: { code: 'UNEXPECTED' } }] }) }
  }
}

describe('places', () => {
  it('knows each place and its limits', () => {
    expect(placeOf('X')).toBe('x')
    expect(placeOf('twitter')).toBe('x')
    expect(placeOf('email')).toBeNull()
    expect(fitProblem('x', { body: 'a'.repeat(280) })).toBeNull()
    expect(fitProblem('x', { body: 'a'.repeat(281) })).toMatch(/281 letters; the most is 280/)
    expect(fitProblem('threads', { body: 'a'.repeat(501) })).toMatch(/500/)
    expect(fitProblem('instagram', { body: 'a'.repeat(2197) })).toMatch(/2196/)
    expect(fitProblem('tiktok', { body: 'a'.repeat(2201) })).toMatch(/2200/)
    expect(fitProblem('linkedin', { body: 'a'.repeat(3001) })).toMatch(/3000/)
    expect(fitProblem('substack', { body: 'a'.repeat(10_001) })).toMatch(/10000/)
    expect(fitProblem('youtube', { body: 'Hi' })).toMatch(/needs a title/)
    expect(fitProblem('youtube', { title: 't'.repeat(101), body: 'Hi' })).toMatch(/title is 101/)
    expect(fitProblem('youtube', { title: 'A <b> title', body: 'Hi' })).toMatch(/< or >/)
    expect(fitProblem('reddit', { title: 'How we run ops', body: 'Long story' })).toBeNull()
    expect(fitProblem('reddit', { body: 'No title' })).toMatch(/needs a title/)
    expect(fitProblem('x', { body: '😀'.repeat(141) })).toMatch(/282 letters/)
  })
})

describe('week maths in local time', () => {
  it('starts weeks on Monday and keeps seven local days, even across a clock change', () => {
    const wed = new Date(2026, 11, 2, 15, 30)
    expect(dayKey(startOfWeek(wed))).toBe('2026-11-30')
    expect(dayKey(startOfWeek(new Date(2026, 11, 6, 23, 59)))).toBe('2026-11-30')
    expect(dayKey(startOfWeek(new Date(2026, 11, 7, 0, 1)))).toBe('2026-12-07')
    expect(weekDays(startOfWeek(wed)).map(dayKey)).toEqual(['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06'])
    const spring = weekDays(startOfWeek(new Date(2026, 2, 25)))
    expect(spring.map((d) => d.getHours())).toEqual([0, 0, 0, 0, 0, 0, 0])
    expect(spring.map(dayKey)).toEqual(['2026-03-23', '2026-03-24', '2026-03-25', '2026-03-26', '2026-03-27', '2026-03-28', '2026-03-29'])
    expect(dayKey(addDays(new Date(2026, 9, 25), 1))).toBe('2026-10-26')
  })

  it('spreads posts at most two a day, weekdays first, in the morning, never in the past', () => {
    const wedNoon = new Date(2026, 11, 2, 12, 0)
    const times = spread(7, new Map([['2026-12-03', 1]]), wedNoon)
    expect(times.map((t) => `${dayKey(t)} ${t.getHours()}`)).toEqual(['2026-12-03 11', '2026-12-04 9', '2026-12-04 11', '2026-12-05 9', '2026-12-05 11', '2026-12-06 9', '2026-12-06 11'])
    const mondayEarly = new Date(2026, 10, 30, 7, 0)
    expect(spread(3, new Map(), mondayEarly).map((t) => `${dayKey(t)} ${t.getHours()}`)).toEqual(['2026-11-30 9', '2026-11-30 11', '2026-12-01 9'])
    const full = new Map(weekDays(startOfWeek(wedNoon)).map((d) => [dayKey(d), 2]))
    expect(dayKey(spread(1, full, wedNoon)[0])).toBe('2026-12-07')
  })

  it('moves a post to another day and keeps its time, unless that time is gone', () => {
    const now = new Date(2026, 11, 2, 12, 0)
    expect(moveToDay(new Date(2026, 11, 3, 9, 0), new Date(2026, 11, 5), now)).toEqual(new Date(2026, 11, 5, 9, 0))
    expect(moveToDay(new Date(2026, 11, 3, 9, 0), new Date(2026, 11, 2), now)).toEqual(new Date(2026, 11, 2, 12, 15))
  })
})

describe('Buffer request builder and reader', () => {
  const channel: BufferChannel = { id: 'ch_x', organizationId: 'org_1', name: 'Team Brain', service: 'twitter', type: 'profile', usable: true }

  it('builds a GraphQL POST with the bearer token and a customScheduled createPost input', () => {
    const request = bufferRequest('tok', 'query { x }', { input: { a: 1 } })
    expect(request).toMatchObject({ url: 'https://api.buffer.com', method: 'POST', headers: { authorization: 'Bearer tok', 'content-type': 'application/json' } })
    expect(JSON.parse(request.body!)).toEqual({ query: 'query { x }', variables: { input: { a: 1 } } })
    expect(createPostInput({ channel, place: 'x', text: 'Hi', dueAt: '2026-12-04T09:00:00.000Z' })).toEqual({
      channelId: 'ch_x',
      text: 'Hi',
      schedulingType: 'automatic',
      mode: 'customScheduled',
      dueAt: '2026-12-04T09:00:00.000Z',
      assets: [],
    })
    const yt = createPostInput({ channel: { ...channel, service: 'youtube' }, place: 'youtube', text: 'Desc', title: 'Title', dueAt: 'x', videoUrl: 'https://v.example/a.mp4' })
    expect(yt).toMatchObject({ assets: [{ video: { url: 'https://v.example/a.mp4' } }], metadata: { youtube: { title: 'Title', categoryId: '22' } } })
    expect(createPostInput({ channel: { ...channel, service: 'instagram', type: 'profile' }, place: 'instagram', text: 'c', dueAt: 'x' }).schedulingType).toBe('notification')
  })

  it('reads successes, typed mutation errors and the errors array', () => {
    const base = { ok: true, status: 200, url: BUFFER_URL, headers: {}, bytes: null }
    expect(readGraphql({ ...base, text: JSON.stringify({ data: null, errors: [{ message: 'Not authorized', extensions: { code: 'UNAUTHORIZED' } }] }) })).toEqual({
      ok: false,
      error: 'Buffer did not take the token. Save a new one in Settings.',
    })
    expect(readGraphql({ ...base, ok: false, status: 502, text: '<html>' })).toEqual({ ok: false, error: 'Buffer answered with error 502.' })
    const data = { createPost: { post: { id: 'p1', dueAt: '2026-12-04T09:00:00.000Z' } } }
    expect(readCreatePost(data)).toMatchObject({ ok: true, value: { id: 'p1', status: 'scheduled' } })
    expect(readCreatePost({ createPost: { message: 'Text is required' } })).toEqual({ ok: false, error: 'Text is required' })
    expect(readChannels({ channels: CHANNELS }).map((c) => [c.id, c.service, c.usable])).toEqual([
      ['ch_x', 'twitter', true],
      ['ch_li', 'linkedin', true],
      ['ch_tt', 'tiktok', false],
    ])
    expect(
      readPost({ post: { id: 'p1', status: 'sent', sentAt: 'z', error: null, metrics: [{ type: 'impressions', value: 120 }, { type: 'reactions', value: 9 }], metricsUpdatedAt: 'm' } }),
    ).toMatchObject({ status: 'sent', metrics: { impressions: 120, reactions: 9 } })
    expect(readPost({ post: { id: 'p1', status: 'error', error: { message: 'Channel disconnected' } } })?.error).toBe('Channel disconnected')
  })
})

describe('link swapping', () => {
  it('swaps every link once and leaves trailing punctuation alone', async () => {
    const out = await swapLinks('Read https://team-brain.com/a. Then https://team-brain.com/a, and (https://x.com/b)', async (url) => `${url}?t=1`)
    expect(out).toBe('Read https://team-brain.com/a?t=1. Then https://team-brain.com/a?t=1, and (https://x.com/b?t=1)')
  })
})

async function approvedPost(brandId: number, channel: string, body: string, speaker: string | null = null) {
  const id = await addDraft({ brandId, slice: 'drop', kind: 'post', channel, body, speaker })
  await decide(id, 'approved')
  return id
}

describe('the calendar', () => {
  it('plans approved posts, moves one, sends through Buffer with tracked links, then reads back sent and numbers', async () => {
    const buffer: Record<string, unknown> = {}
    const { fake, brand } = await startTestWithBrand({ http: { [BUFFER_URL]: fakeBuffer(buffer) } })
    const now = new Date(2026, 11, 2, 12, 0)
    const xId = await approvedPost(brand.id, 'x', 'Share a Claude project in one line: https://team-brain.com/share')
    const liId = await approvedPost(brand.id, 'linkedin', 'Five jobs we gave to an agent.', 'Founder')
    const ttId = await approvedPost(brand.id, 'tiktok', 'Your AI builds all day.')
    await addDraft({ brandId: brand.id, slice: 'drop', kind: 'post', channel: 'x', body: 'Still waiting' })

    expect(await planApproved(brand.id, now)).toBe(3)
    let posts = await loadPosts(brand.id)
    expect(posts.map((p) => p.draft.id)).toEqual([xId, liId, ttId])
    expect(posts.map((p) => `${dayKey(p.at!)} ${p.at!.getHours()}`)).toEqual(['2026-12-03 9', '2026-12-03 11', '2026-12-04 9'])

    await movePost(posts[1], new Date(2026, 11, 5), now)
    posts = await loadPosts(brand.id)
    expect(dayKey(posts.find((p) => p.draft.id === liId)!.at!)).toBe('2026-12-05')

    const steps: number[] = []
    const result = await sendPosts(posts, 'tok_test', now, (done) => steps.push(done))
    expect(result.scheduled).toBe(2)
    expect(result.failed).toEqual([{ draftId: ttId, reason: 'Your Buffer has no TikTok account. Add one in Buffer' }])
    expect(steps.at(-1)).toBe(3)
    const x = await getDraft(xId)
    expect(x).toMatchObject({ status: 'scheduled', externalId: 'post_1' })
    expect(await getDraft(liId)).toMatchObject({ status: 'scheduled', externalId: 'post_2' })
    expect(await getDraft(ttId)).toMatchObject({ status: 'failed', reason: 'Your Buffer has no TikTok account. Add one in Buffer' })

    const create = fake.calls.http.map((c) => JSON.parse(c.body!)).find((b) => b.query.includes('CreatePost') && b.variables.input.channelId === 'ch_x')
    expect(create.variables.input.text).toBe(
      'Share a Claude project in one line: https://team-brain.com/share?utm_source=x&utm_medium=social&utm_campaign=calendar&utm_content=draft-' + xId,
    )
    expect(create.variables.input.dueAt).toBe(new Date(2026, 11, 3, 9).toISOString())
    expect((await listLinks(brand.id)).map((l) => l.draftId)).toEqual([xId])
    await expect(movePost((await loadPosts(brand.id)).find((p) => p.draft.id === xId)!, new Date(2026, 11, 6), now)).rejects.toThrow(/already with Buffer/)

    buffer.post_1 = { id: 'post_1', status: 'sent', sentAt: '2026-12-03T09:00:05Z', metrics: [{ type: 'impressions', value: 340 }, { type: 'reactions', value: 12 }, { type: 'clicks', value: 4 }], metricsUpdatedAt: '2026-12-04T02:00:00Z' }
    expect(await refreshPosts(brand.id, 'tok_test')).toBe(2)
    expect(await getDraft(xId)).toMatchObject({ status: 'sent', externalId: 'post_1' })
    const stats = await listEvents({ brandId: brand.id, kind: 'post_stats' })
    expect(stats.map((e) => e.data)).toEqual([{ draftId: xId, views: 340, likes: 12, clicks: 4 }])
    expect(await refreshPosts(brand.id, 'tok_test')).toBe(0)
  })

  it('never sends a post that is not approved, and says plainly when the token is wrong', async () => {
    const { brand } = await startTestWithBrand({ http: { [BUFFER_URL]: fakeBuffer() } })
    const now = new Date(2026, 11, 2, 12, 0)
    const id = await approvedPost(brand.id, 'x', 'Hello')
    await planApproved(brand.id, now)
    const posts = await loadPosts(brand.id)
    const result = await sendPosts(posts, 'wrong', now, () => undefined)
    expect(result.failed[0].reason).toMatch(/did not take the token/)
    const waiting = await addDraft({ brandId: brand.id, slice: 'drop', kind: 'post', channel: 'x', body: 'Not yet' })
    const sneaky = { draft: { ...posts[0].draft, id: waiting, status: 'approved' as const }, at: posts[0].at }
    const second = await sendPosts([sneaky], 'tok_test', now, () => undefined)
    expect(second.failed[0].reason).toMatch(/not approved/)
    expect(await getDraft(waiting)).toMatchObject({ status: 'waiting' })
    expect((await getDraft(id))?.status).toBe('failed')
  })

  it('opens the post box by hand without marking it sent, until the person says they posted it', async () => {
    const { brand, fake } = await startTestWithBrand()
    const now = new Date(2026, 11, 2, 12, 0)
    const id = await approvedPost(brand.id, 'x', 'Read this: https://team-brain.com')
    await planApproved(brand.id, now)
    const [post] = await loadPosts(brand.id)
    await openByHand(post)
    expect(fake.calls.opened[0]).toMatch(/^https:\/\/x\.com\/intent\/post\?text=.*utm_source%3Dx/)
    expect((await getDraft(id))?.status).toBe('approved')
    await postedByHand(post)
    expect((await getDraft(id))?.status).toBe('sent')
  })

  it('says in plain words why a post in Buffer stays on its day', () => {
    const at = new Date(2026, 11, 3, 9)
    const post = (status: 'scheduled' | 'sent') => ({ draft: { status } as never, at })
    expect(whyItStays(post('scheduled'))).toBe('This post is already with Buffer, so it stays on its day. Buffer will post it at 09:00 by itself. To change the day, change it in Buffer')
    expect(whyItStays(post('sent'))).toBe('This post is already out, so it stays on its day')
  })
})

describe('turn one post into many', () => {
  const mira: Speaker = { id: 1, name: 'Mira', role: 'designer', notes: 'warm, short', places: ['x', 'reddit'] }

  it('keeps only the asked speaker and place pairs that fit their limits', () => {
    const value = {
      posts: [
        { speaker: 'Mira', place: 'x', body: 'Short and good' },
        { speaker: 'Mira', place: 'x', body: 'A duplicate' },
        { speaker: 'Mira', place: 'reddit', body: 'No title here' },
        { speaker: 'Mira', place: 'linkedin', body: 'Not asked' },
        { speaker: 'Ghost', place: 'x', body: 'Who?' },
        { speaker: 'The brand', place: 'threads', body: 't'.repeat(501) },
        { speaker: 'The brand', place: 'x', body: 'Brand line' },
      ],
    }
    expect(readFanout(value, [mira, BRAND_SPEAKER])).toEqual([
      { speaker: 'Mira', place: 'x', title: null, body: 'Short and good' },
      { speaker: 'The brand', place: 'x', title: null, body: 'Brand line' },
    ])
    expect(readFanout({ posts: [] }, [mira])).toBeNull()
    expect(readFanout('nope', [mira])).toBeNull()
  })

  it('makes every result a new waiting Draft with its speaker', async () => {
    const { fake, brand } = await startTestWithBrand({
      ai: {
        'social.fanout': {
          posts: [
            { speaker: 'Mira', place: 'x', body: 'We shipped it.' },
            { speaker: 'Mira', place: 'reddit', title: 'We shipped a thing', body: 'Here is how.' },
          ],
        },
      },
    })
    await addSpeaker(brand.id, { name: 'Mira', role: 'designer', notes: 'warm', places: ['x', 'reddit'] })
    const speakers = await listSpeakers(brand.id)
    const result = await fanOut(brand.id, { text: 'Launch: sharing is live', fromDraftId: null }, speakers)
    expect(result).toMatchObject({ asked: 2, error: null })
    const drafts = await Promise.all(result.ids.map(getDraft))
    expect(drafts.map((d) => [d?.status, d?.slice, d?.channel, d?.speaker, d?.title])).toEqual([
      ['waiting', 'social', 'x', 'Mira', null],
      ['waiting', 'social', 'reddit', 'Mira', 'We shipped a thing'],
    ])
    expect(fake.calls.ai[0].prompt).toContain('Launch: sharing is live')
    expect(fake.calls.ai[0].prompt).toContain('280 letters')
  })

  it('allows at most five speakers', async () => {
    const { brand } = await startTestWithBrand()
    for (const name of ['A', 'B', 'C', 'D', 'E']) await addSpeaker(brand.id, { name, role: '', notes: '', places: ['x'] })
    await expect(addSpeaker(brand.id, { name: 'F', role: '', notes: '', places: ['x'] })).rejects.toThrow(/Five speakers/)
  })
})
