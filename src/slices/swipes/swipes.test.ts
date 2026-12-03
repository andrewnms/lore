import { describe, expect, it } from 'vitest'
import { listDrafts } from '../../core/drafts'
import { addRival } from '../../core/rivals'
import { startTestWithBrand } from '../../core/testing'
import type { AiRequest } from '../../platform/types'
import { platform } from '../../platform'
import { checkRival, importOutliers, listIdeas, makeOneLikeIt, pictureUrl, saveDroppedPicture, saveIdea, writeAnswer, findAsking } from './ideas'
import {
  isLink,
  kindLine,
  linkSource,
  oembedUrl,
  outlierRatio,
  readAsks,
  readOembed,
  readPage,
  readRivalFinds,
  readStackPost,
  readTeardown,
  stackLibraryDir,
  timesShort,
  timesWords,
  usefulFacts,
  videoIdea,
} from './logic'

const TEARDOWN = {
  name: 'Linear',
  line: 'The system for product development',
  hook: 'A real screen shows a bug turning into a fix.',
  kind: 'demo',
  angle: 'Built for teams and agents.',
  cta: 'Sign up',
  why: 'You see it work instead of reading claims.',
  take: 'Show one real task end to end.',
  seen: true,
}

const PAGE = `<html><head>
<title>Fallback title</title>
<meta property="og:title" content="Linear &amp; friends">
<meta name="description" content='Plan &quot;products&quot; with agents.'>
<meta property="og:image" content="/og.png">
</head><body><script>var x = 1</script><h1>The product system</h1></body></html>`

describe('where a link is from', () => {
  it('names the place', () => {
    expect(linkSource('https://www.tiktok.com/@a/video/1')).toBe('tiktok')
    expect(linkSource('instagram.com/p/abc')).toBe('instagram')
    expect(linkSource('https://twitter.com/a/status/1')).toBe('x')
    expect(linkSource('https://x.com/a/status/1')).toBe('x')
    expect(linkSource('https://www.linkedin.com/posts/abc')).toBe('linkedin')
    expect(linkSource('https://www.linkedin.com/ad-library/detail/1')).toBe('ad_library')
    expect(linkSource('https://www.facebook.com/ads/library/?q=notion')).toBe('ad_library')
    expect(linkSource('https://youtu.be/abc')).toBe('youtube')
    expect(linkSource('https://m.youtube.com/watch?v=1')).toBe('youtube')
    expect(linkSource('https://www.reddit.com/r/saas/comments/1')).toBe('reddit')
    expect(linkSource('https://linear.app')).toBe('page')
    expect(linkSource('https://notx.com')).toBe('page')
  })

  it('tells a link from plain words', () => {
    expect(isLink('linear.app')).toBe(true)
    expect(isLink('https://linear.app/pricing')).toBe(true)
    expect(isLink('Docs that write themselves')).toBe(false)
    expect(isLink('hello')).toBe(false)
  })

  it('asks oEmbed where it exists', () => {
    expect(oembedUrl('https://www.tiktok.com/@a/photo/1', 'tiktok')).toContain(encodeURIComponent('/video/1'))
    expect(oembedUrl('https://youtu.be/abc', 'youtube')).toMatch(/^https:\/\/www\.youtube\.com\/oembed/)
    expect(oembedUrl('https://linear.app', 'page')).toBeNull()
  })
})

describe('reading a page', () => {
  it('takes the title, description and picture', () => {
    const facts = readPage(PAGE, 'https://linear.app/home')
    expect(facts.title).toBe('Linear & friends')
    expect(facts.description).toBe('Plan "products" with agents.')
    expect(facts.image).toBe('https://linear.app/og.png')
    expect(facts.text).toBe('The product system')
  })

  it('falls back to the title tag', () => {
    expect(readPage('<title> Just  a title </title>', 'https://a.com').title).toBe('Just a title')
  })

  it('treats a login wall as nothing read', () => {
    expect(usefulFacts({ title: 'TikTok - Make Your Day', description: null, image: null, text: '' })).toBeNull()
    expect(usefulFacts({ title: 'Instagram', description: 'A post', image: null, text: '' })?.title).toBeNull()
  })

  it('reads oEmbed answers', () => {
    expect(readOembed({ title: 'Never gonna', author_name: 'Rick', thumbnail_url: 'https://i/x.jpg', html: '<iframe></iframe>' })).toEqual({
      title: 'Rick: Never gonna',
      description: null,
      image: 'https://i/x.jpg',
      text: '',
    })
    expect(readOembed({ html: '<blockquote><p>Ship it today</p></blockquote>' })?.title).toBe('Ship it today')
    expect(readOembed({ nope: 1 })).toBeNull()
  })
})

describe('reading AI answers', () => {
  it('says the kind of an idea without a bare "Something else"', () => {
    expect(kindLine('demo', 'A task done step by step')).toBe('Showing it work. A task done step by step')
    expect(kindLine('other', 'Linear is where people plan')).toBe('Linear is where people plan')
    expect(kindLine('other', ' ')).toBe('A web page')
  })

  it('reads a Teardown', () => {
    expect(readTeardown(TEARDOWN)).toEqual({ ...TEARDOWN, kind: 'demo' })
    expect(readTeardown({ ...TEARDOWN, kind: 'hologram' })?.kind).toBe('other')
    expect(readTeardown({ ...TEARDOWN, seen: false })?.seen).toBe(false)
    expect(readTeardown({ ...TEARDOWN, why: '' })).toBeNull()
    expect(readTeardown('nope')).toBeNull()
  })

  it('reads rival finds and drops ones without a real link', () => {
    const finds = readRivalFinds({
      finds: [
        { url: 'https://notion.com/blog/agents', line: 'Agents run for 24 hours', what: 'claim', when: '2026-11-20' },
        { url: 'not a link', line: 'x', what: 'ad' },
        { url: 'https://notion.com/x', line: 'Half off', what: 'sale' },
      ],
    })
    expect(finds).toEqual([
      { url: 'https://notion.com/blog/agents', line: 'Agents run for 24 hours', what: 'claim', when: '2026-11-20' },
      { url: 'https://notion.com/x', line: 'Half off', what: 'claim', when: null },
    ])
    expect(readRivalFinds({})).toBeNull()
  })

  it('reads people asking, once per link', () => {
    const asks = readAsks({
      asks: [
        { url: 'https://news.ycombinator.com/item?id=1', where: 'Hacker News', quote: 'How do you share AI context?', why: 'They need one place' },
        { url: 'https://news.ycombinator.com/item?id=1', where: 'Hacker News', quote: 'Same again', why: '' },
        { url: 'https://reddit.com/r/a', where: '', quote: 'Any tool for this?', why: '' },
      ],
    })
    expect(asks?.map((ask) => ask.url)).toEqual(['https://news.ycombinator.com/item?id=1', 'https://reddit.com/r/a'])
    expect(asks?.[1].where).toBe('reddit')
  })
})

describe('outliers', () => {
  it('works out the ratio', () => {
    expect(outlierRatio(78_200, 3_295)).toBe(23.7)
    expect(outlierRatio(100, 0)).toBeNull()
    expect(outlierRatio(null, 10)).toBeNull()
    expect(timesWords(23.7)).toBe('24 times its usual')
    expect(timesWords(3.4)).toBe('3.4 times its usual')
  })

  it('says a ratio as a short pill', () => {
    expect(timesShort(1727.4)).toBe('1,727x')
    expect(timesShort(24.6)).toBe('25x')
    expect(timesShort(3.4)).toBe('3.4x')
  })

  it("reads a Stack post for this Brand only", () => {
    const post = {
      url: 'https://www.tiktok.com/@audrey/photo/1',
      nickname: 'AUDREY',
      desc: 'truths I learned',
      product: 'Team Brain',
      stats: { plays: 78_200 },
      account: { by: 'plays', median: 3_295 },
      slides: ['01.jpg'],
    }
    expect(readStackPost(post, '/lib/1', 'team brain')).toEqual({
      url: 'https://www.tiktok.com/@audrey/photo/1',
      author: 'AUDREY',
      text: 'truths I learned',
      outlier: 23.7,
      source: 'tiktok',
      picture: '/lib/1/01.jpg',
    })
    expect(readStackPost({ ...post, outlier: 5 }, '/lib/1', 'Team Brain')?.outlier).toBe(5)
    expect(readStackPost(post, '/lib/1', 'Other product')).toBeNull()
    expect(readStackPost({ ...post, product: undefined }, '/lib/1', 'Team Brain')).toBeNull()
  })

  it('finds the Stack library in the home folder', () => {
    expect(stackLibraryDir('/Users/me')).toBe('/Users/me/Library/Application Support/Stack/library')
    expect(stackLibraryDir('/Users/me/')).toBe('/Users/me/Library/Application Support/Stack/library')
  })

  it('reads Outliers from the Stack library under the home folder', async () => {
    const { brand } = await startTestWithBrand()
    const home = await platform().files.homeDir()
    const dir = `${stackLibraryDir(home)}/post-1`
    await platform().files.writeText(`${dir}/post.json`, JSON.stringify({ product: brand.name, url: 'https://www.tiktok.com/@a/video/1', nickname: 'Ana', desc: 'Ask once', outlier: 6, slides: ['01.jpg'] }))
    expect(await importOutliers(brand.id, brand.name)).toBe(1)
    const [idea] = await listIdeas(brand.id)
    expect(idea).toMatchObject({ origin: 'outlier', outlier: 6, picturePath: `${dir}/01.jpg` })
  })
})

describe('saving an idea', () => {
  const http = {
    'https://linear.app': PAGE,
    'https://linear.app/og.png': { headers: { 'content-type': 'image/png' }, bytes: new Uint8Array([137, 80, 78, 71]) },
  }

  it('reads the page, keeps the picture and writes the Teardown', async () => {
    const { fake, brand } = await startTestWithBrand({ http, ai: { 'swipes.teardown': TEARDOWN } })
    const { idea, again } = await saveIdea(brand.id, 'linear.app')
    expect(again).toBe(false)
    expect(idea).toMatchObject({ origin: 'saved', source: 'page', url: 'https://linear.app', name: 'Linear', picturePath: `brands/${brand.id}/ideas/${idea.id}.png` })
    expect(idea.teardown?.take).toBe(TEARDOWN.take)
    const request = fake.calls.ai[0]
    expect(request.prompt).toContain('Linear & friends')
    expect(request.images?.[0]).toMatch(new RegExp(`brands/${brand.id}/ideas/${idea.id}\\.png$`))
    expect(request.tools).toBeUndefined()
  })

  it('does not save the same link twice', async () => {
    const { fake, brand } = await startTestWithBrand({ http, ai: { 'swipes.teardown': TEARDOWN } })
    const first = await saveIdea(brand.id, 'https://linear.app/')
    const second = await saveIdea(brand.id, 'linear.app')
    expect(second.again).toBe(true)
    expect(second.idea.id).toBe(first.idea.id)
    expect(fake.calls.ai).toHaveLength(1)
    expect(await listIdeas(brand.id)).toHaveLength(1)
  })

  it('saves plain words without reading anything', async () => {
    const { fake, brand } = await startTestWithBrand({ ai: { 'swipes.teardown': TEARDOWN } })
    const { idea } = await saveIdea(brand.id, 'Docs that write themselves. Try it free.')
    expect(idea.source).toBe('text')
    expect(idea.url).toBeNull()
    expect(fake.calls.http).toHaveLength(0)
    expect(fake.calls.ai[0].prompt).toContain('Docs that write themselves')
  })

  it('keeps nothing when the post cannot be seen', async () => {
    const { fake, brand } = await startTestWithBrand({ ai: { 'swipes.teardown': { ...TEARDOWN, seen: false } } })
    await expect(saveIdea(brand.id, 'https://www.instagram.com/p/abc')).rejects.toThrow('could not open that post')
    expect(fake.calls.ai[0].tools).toEqual(['WebFetch'])
    expect(await listIdeas(brand.id)).toHaveLength(0)
  })
})

describe('rivals, people asking and Drafts', () => {
  it('saves rival finds once, tagged with the rival', async () => {
    const answer = { finds: [{ url: 'https://notion.com/blog/agents', line: 'Agents run for 24 hours', what: 'claim' }] }
    const { brand } = await startTestWithBrand({ ai: { 'swipes.rival': answer } })
    const rival = await addRival({ brandId: brand.id, name: 'Notion', url: 'https://notion.com', adLibraryUrl: 'https://www.facebook.com/ads/library/?q=Notion' })
    expect(await checkRival(brand.id, rival)).toBe(1)
    expect(await checkRival(brand.id, rival)).toBe(0)
    const [idea] = await listIdeas(brand.id)
    expect(idea).toMatchObject({ origin: 'rival', rivalId: rival.id, rivalName: 'Notion', line: 'Agents run for 24 hours', note: 'A new claim' })
  })

  it('lists saved ideas first, then rivals, then the best outliers, then people asking', async () => {
    const { brand } = await startTestWithBrand({
      ai: {
        'swipes.teardown': TEARDOWN,
        'swipes.rival': { finds: [{ url: 'https://notion.com/a', line: 'New thing', what: 'ad' }] },
        'swipes.asking': { asks: [{ url: 'https://reddit.com/r/a/1', where: 'Reddit', quote: 'Any tool?', why: 'Fits' }] },
      },
    })
    const rival = await addRival({ brandId: brand.id, name: 'Notion', url: 'https://notion.com' })
    await findAsking(brand.id)
    await checkRival(brand.id, rival)
    await saveIdea(brand.id, 'Our words')
    expect((await listIdeas(brand.id)).map((idea) => idea.origin)).toEqual(['saved', 'rival', 'asking'])
  })

  it('makes one like it as a waiting post Draft', async () => {
    const { fake, brand } = await startTestWithBrand({ ai: { 'swipes.teardown': TEARDOWN, 'swipes.make': { channel: 'linkedin', body: 'One task, end to end.' } } })
    const { idea } = await saveIdea(brand.id, 'Some ad words')
    const draftId = await makeOneLikeIt(idea)
    const [draft] = await listDrafts({ brandId: brand.id, slice: 'swipes' })
    expect(draft).toMatchObject({ id: draftId, kind: 'post', status: 'waiting', channel: 'linkedin', body: 'One task, end to end.' })
    expect(draft.payload).toMatchObject({ fromSwipeId: idea.id, why: expect.stringContaining('Linear') })
    expect((fake.calls.ai.at(-1) as AiRequest).prompt).toContain(TEARDOWN.hook)
  })

  it('writes an answer as a waiting reply Draft, never sending it', async () => {
    const { fake, brand } = await startTestWithBrand({
      ai: {
        'swipes.asking': { asks: [{ url: 'https://www.reddit.com/r/saas/1', where: 'Reddit r/saas', quote: 'Where do I keep AI context?', why: 'Fits' }] },
        'swipes.answer': { body: 'We keep it in one place.' },
      },
    })
    expect(await findAsking(brand.id)).toBe(1)
    expect(await findAsking(brand.id)).toBe(0)
    const [idea] = await listIdeas(brand.id)
    await writeAnswer(idea)
    const [draft] = await listDrafts({ brandId: brand.id, slice: 'swipes' })
    expect(draft).toMatchObject({ kind: 'reply', status: 'waiting', channel: 'reddit', body: 'We keep it in one place.' })
    expect(draft.payload).toMatchObject({ fromSwipeId: idea.id, replyTo: 'https://www.reddit.com/r/saas/1' })
    expect(fake.calls.http).toHaveLength(0)
  })
})

describe('a dropped picture', () => {
  it('keeps the file, reads it with the picture as an image, and shows it through a file URL', async () => {
    const { fake, brand } = await startTestWithBrand({ ai: { 'swipes.teardown': TEARDOWN } })
    const { idea } = await saveDroppedPicture(brand.id, { name: 'Screenshot 2026.png', type: 'image/png', bytes: new Uint8Array([137, 80, 78, 71]) })
    expect(idea).toMatchObject({ origin: 'saved', source: 'picture', url: null, name: TEARDOWN.name, picturePath: `brands/${brand.id}/ideas/${idea.id}.png` })
    expect(await platform().files.readBytes(idea.picturePath!)).toEqual(new Uint8Array([137, 80, 78, 71]))
    expect(fake.calls.ai[0].images?.[0]).toMatch(new RegExp(`brands/${brand.id}/ideas/${idea.id}\\.png$`))
    expect(await pictureUrl(idea.picturePath!)).toBe(await platform().files.url(idea.picturePath!))
  })

  it('refuses a file that is not a picture and keeps nothing when the reading fails', async () => {
    const { brand } = await startTestWithBrand({ ai: { 'swipes.teardown': { ...TEARDOWN, seen: false } } })
    await expect(saveDroppedPicture(brand.id, { name: 'a.pdf', type: 'application/pdf', bytes: new Uint8Array([1]) })).rejects.toThrow('PNG')
    await expect(saveDroppedPicture(brand.id, { name: 'a.png', type: 'image/png', bytes: new Uint8Array([1]) })).rejects.toThrow()
    expect(await listIdeas(brand.id)).toEqual([])
  })
})

describe('a video idea from a Teardown', () => {
  const teardown = readTeardown(TEARDOWN)!

  it('uses what we could take', () => {
    expect(videoIdea(teardown)).toBe('Show one real task end to end.')
  })

  it('falls back to the hook when there is no take', () => {
    expect(videoIdea({ ...teardown, take: ' ' })).toBe('A real screen shows a bug turning into a fix.')
  })

  it('never hands over the other brand as ours', () => {
    expect(videoIdea({ ...teardown, take: 'Copy how Linear shows a fix.' })).toBe('A real screen shows a bug turning into a fix.')
    expect(videoIdea({ ...teardown, take: "Do what linear did.", hook: "Linear's screen." })).toBe('Do what the other brand did.')
  })

  it('stays under 160 letters and ends on a whole word', () => {
    const idea = videoIdea({ ...teardown, take: 'Show one real task end to end '.repeat(10) })
    expect(idea.length).toBeLessThanOrEqual(160)
    expect(idea).toBe(`${'Show one real task end to end '.repeat(5)}Show one`)
  })
})
