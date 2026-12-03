import { platform } from '../../platform'
import { readFile } from 'node:fs/promises'
import { describe, expect, it } from 'vitest'
import { decide, listDrafts } from '../../core/drafts'
import { addEvent } from '../../core/events'
import { listLinks } from '../../core/links'
import { writeLoreFile } from '../../core/lore'
import { addRival } from '../../core/rivals'
import { startTestWithBrand } from '../../core/testing'
import type { AiRequest, AiResult } from '../../platform/types'
import { adStarts, checkSearchTerms, exportAds, latestAds, LIMITS, markByRule, placeCsv, readAds, readSearchTerms, saveAds, tooLong, writeAds, type Ad, type ReadyAd } from './ads'
import { parseCsv, slug, toCsv } from './csv'
import { dnsLines, readDomain, warmUpSteps } from './dns'
import {
  exportEmails,
  fillFor,
  latestSequence,
  leadsCsv,
  normalizeTags,
  readPeople,
  readSequence,
  saveSequence,
  savePeople,
  stepsCsv,
  writeSequence,
  type ReadyStep,
} from './emails'
import { findNeverSay, neverSayPhrases } from '../../core/never'
import { buildWebFiles, exportWeb, faqLd, latestPages, llmsTxt, namedRivals, openPullRequest, productLd, readFacts, saveWebFiles, vsPage, type SiteFacts } from './web'

const NEVER = `# Never-say list

- **"Used by thousands of companies" or any customer count.** The site shows one.
- **"No per-seat fees" as a guarantee beyond "unlimited collaborators".** No answer.
- **Hype filler like "revolutionary", "game-changing", "supercharge".** Plain voice.
- **"Enterprise-grade", "secure" or "compliant" (SOC 2, GDPR).** None.
`

const answer = (json: unknown): AiResult => ({ ok: true, text: JSON.stringify(json), json, ms: 1, costUsd: 0 })

const sequence = (word = 'simple') => ({
  emails: [
    { day: 1, subject: 'client context at {{company}}', body: `Hi {{first_name}}, a ${word} question about {{company}}. {{link}}` },
    { day: 3, subject: 'built by a fund', body: 'Hi {{name}}, s16vc built it for itself.' },
    { day: 6, subject: 'one word', body: 'Hi [First name], one place or five?' },
    { day: 10, subject: 'closing the loop', body: 'Hi {{name}}, the door stays open.' },
  ],
  noAnswer: { subject: 'close your file?', body: 'Hi {{name}}, I will stop here.' },
  notNow: { subject: 'no problem', body: 'Hi {{name}}, when should I check back?' },
})

const ad = (over: Partial<Ad> = {}): Ad => ({ audience: 'agency founders', hook: 'Your AI forgets your clients.', text: 'Docs, email and relationships in one workspace.', headline: 'One team memory', button: 'Sign up', ...over })

async function brandWithLore(ai: Record<string, unknown> = {}, run?: (program: string, args: string[]) => { code?: number; stdout?: string; stderr?: string }) {
  const started = await startTestWithBrand({ ai, run: run as never })
  await writeLoreFile(started.brand.id, 'DO_NOT_SAY.md', NEVER, 'test', 'test')
  return started
}

describe('csv', () => {
  it('quotes commas, quotes and new lines and reads them back', () => {
    const rows = [['a', 'b,c', 'say "hi"'], ['line\none', '', 'x']]
    expect(parseCsv(toCsv(rows))).toEqual(rows)
    expect(toCsv([['a,b']])).toBe('"a,b"\r\n')
  })
  it('slugs plain words', () => {
    expect(slug('Superhuman Docs (formerly Coda)')).toBe('superhuman-docs-formerly-coda')
    expect(slug('!!!')).toBe('item')
  })
})

describe('Never-say check', () => {
  it('takes the quoted phrases but not the allowed one after "beyond"', () => {
    const phrases = neverSayPhrases(NEVER)
    expect(phrases).toContain('used by thousands of companies')
    expect(phrases).toContain('secure')
    expect(phrases).not.toContain('unlimited collaborators')
  })
  it('matches whole words only, in any case', () => {
    const phrases = neverSayPhrases(NEVER)
    expect(findNeverSay('It is Revolutionary.', phrases)).toEqual(['revolutionary'])
    expect(findNeverSay('We keep it insecure-free and securely built', phrases)).toEqual([])
    expect(findNeverSay('Unlimited collaborators on every plan', phrases)).toEqual([])
  })
})

describe('emails', () => {
  it('reads a Sequence, names the steps and turns other tag spellings into {{name}} and {{company}}', () => {
    const read = readSequence(sequence())!
    expect(read.emails.map((e) => e.name)).toEqual(['Hello', 'Proof', 'Nudge', 'Bye'])
    expect(read.emails[0].body).toBe('Hi {{name}}, a simple question about {{company}}. {{link}}')
    expect(read.emails[2].body).toBe('Hi {{name}}, one place or five?')
    expect(readSequence({ ...sequence(), emails: sequence().emails.slice(0, 3) })).toBeNull()
    expect(normalizeTags('Hi {{job_title}}')).toBeNull()
  })

  it('asks for one rewrite when a Never-say word slips in, and gives up after the second', async () => {
    const asked: AiRequest[] = []
    const answers = [sequence('revolutionary'), sequence()]
    const { brand } = await brandWithLore({ 'outbound.sequence': (r: AiRequest) => (asked.push(r), answer(answers.shift())) })
    const ok = await writeSequence(brand.id, 'Founders of small agencies')
    expect(ok.error).toBeNull()
    expect(ok.slipped).toEqual(['revolutionary'])
    expect(asked).toHaveLength(2)
    expect(asked[1].prompt).toContain('"revolutionary"')

    const { brand: b2 } = await brandWithLore({ 'outbound.sequence': sequence('supercharge') })
    const bad = await writeSequence(b2.id, 'x')
    expect(bad.value).toBeNull()
    expect(bad.error).toContain('supercharge')
  })

  it('reads a list and names each broken row', () => {
    const list = readPeople('Email,First Name,Company,Title,Notes\nana@kite.studio,Ana Ruiz,Kite,Founder,met at SaaStr\nnot-an-email,Bo,,,\n,Cy,,,\nana@kite.studio,Ana,,,\n"dee@x.io","Dee, Jr",X,,\n')
    expect(list.people.map((p) => p.email)).toEqual(['ana@kite.studio', 'dee@x.io'])
    expect(list.people[1].name).toBe('Dee, Jr')
    expect(list.broken.map((b) => b.line)).toEqual([3, 4, 5])
    expect(readPeople('name\nAna').broken[0].why).toBe('No column called email')
  })

  const steps: ReadyStep[] = [
    { step: 1, name: 'Hello', day: 1, subject: 'hi {{name}}', body: 'Hi {{name}} at {{company}}: {{link}}', link: 'https://team-brain.com/?utm_source=cold-email' },
    { step: 3, name: 'Nudge', day: 6, subject: 'one word', body: 'Still {{company}}?', link: 'L' },
    { step: 5, name: 'No answer', day: null, subject: 'close?', body: 'Stop here, {{name}}.', link: 'L' },
  ]

  it('fills each person into the Instantly and Smartlead lead files', () => {
    const people = [{ email: 'ana@kite.studio', name: 'Ana Ruiz', company: 'Kite', role: 'Founder', notes: 'met, at SaaStr' }, { email: 'bo@x.io', name: '', company: '', role: '', notes: '' }]
    const instantly = parseCsv(leadsCsv('instantly', people, steps))
    expect(instantly[0]).toEqual(['email', 'first_name', 'last_name', 'company_name', 'job_title', 'personalization', 'subject_1', 'email_1', 'subject_3', 'email_3', 'subject_no_answer', 'email_no_answer'])
    expect(instantly[1].slice(0, 8)).toEqual(['ana@kite.studio', 'Ana', 'Ruiz', 'Kite', 'Founder', 'met, at SaaStr', 'hi Ana', 'Hi Ana at Kite: https://team-brain.com/?utm_source=cold-email'])
    expect(instantly[2][7]).toBe('Hi there at your team: https://team-brain.com/?utm_source=cold-email')
    expect(parseCsv(leadsCsv('smartlead', people, steps))[0][5]).toBe('notes')
    expect(fillFor('{{name}}', people[0], '')).toBe('Ana')
  })

  it('writes each tool its own merge tags in the steps file', () => {
    const instantly = parseCsv(stepsCsv('instantly', steps))
    expect(instantly[1]).toEqual(['1', 'Hello', '0', 'hi {{firstName}}', 'Hi {{firstName}} at {{companyName}}: https://team-brain.com/?utm_source=cold-email', '{{subject_1}} / {{email_1}}'])
    expect(instantly[2][2]).toBe('5')
    expect(parseCsv(stepsCsv('smartlead', steps))[1][4]).toBe('Hi {{first_name}} at {{company_name}}: https://team-brain.com/?utm_source=cold-email')
  })

  it('saves six waiting Drafts with Tracked links and exports only what Check said yes to', async () => {
    const { brand, fake } = await brandWithLore()
    await saveSequence(brand.id, 'Founders of small agencies', readSequence(sequence())!)
    const seq = (await latestSequence(brand.id))!
    expect(seq.steps.map((s) => [s.draft.kind, s.draft.status, s.payload.sequenceStep])).toEqual([1, 2, 3, 4, 5, 6].map((n) => ['email', 'waiting', n]))
    await expect(exportEmails(brand.id, seq)).rejects.toThrow('checked')

    await decide(seq.steps[0].draft.id, 'approved')
    await decide(seq.steps[1].draft.id, 'rejected')
    await savePeople(brand.id, readPeople('email,name,company\nana@kite.studio,Ana Ruiz,Kite\n').people)
    const out = await exportEmails(brand.id, (await latestSequence(brand.id))!)
    expect(out.files).toEqual(['instantly-steps.csv', 'instantly-leads.csv', 'smartlead-steps.csv', 'smartlead-leads.csv'])
    const leads = parseCsv(await readFile(`${out.folder}/instantly-leads.csv`, 'utf8'))
    expect(leads[0].slice(-2)).toEqual(['subject_1', 'email_1'])
    expect(leads[1].at(-1)).toContain('Hi Ana, a simple question about Kite. https://team-brain.com/?utm_source=cold-email&utm_medium=email&utm_campaign=founders-of-small-agencies&utm_content=draft-')
    expect((await listLinks(brand.id)).length).toBe(6)
    expect(out.folder.startsWith(`${await platform().files.dataDir()}/exports/`)).toBe(true)
    const picked = await platform().files.homeDir()
    const there = await exportEmails(brand.id, (await latestSequence(brand.id))!, picked)
    expect(there.folder.startsWith(`${picked}/`)).toBe(true)
    expect(await readFile(`${there.folder}/instantly-steps.csv`, 'utf8')).toContain('Hi')
    expect(fake.calls.ai).toHaveLength(0)
  })
})

describe('ads', () => {
  it('holds each place to its letter limits', () => {
    expect(LIMITS.google.headline?.limit).toBe(30)
    expect(LIMITS.google.hook?.limit).toBe(90)
    expect(tooLong(ad(), 'google')).toEqual([])
    expect(tooLong(ad({ headline: 'x'.repeat(31) }), 'google')).toEqual(['Headline is 31 letters, Google allows 30'])
    expect(tooLong(ad({ headline: 'x'.repeat(31) }), 'meta')).toEqual([])
    expect(tooLong(ad({ headline: 'x'.repeat(41) }), 'meta')).toHaveLength(1)
    expect(tooLong(ad({ text: 'x'.repeat(126) }), 'linkedin')).toEqual([])
    expect(tooLong(ad({ hook: 'x'.repeat(101) }), 'tiktok')).toHaveLength(1)
  })

  it('reads ten ads and drops a broken one', () => {
    expect(readAds({ ads: [...Array(9)].map(() => ad()).concat([{ ...ad(), button: 'Buy now!!' } as never]) })).toHaveLength(9)
    expect(readAds({ ads: [ad()] })).toBeNull()
  })

  it('makes one CSV per place and leaves out ads too long for it', () => {
    const ready: ReadyAd[] = [
      { ...ad(), why: '', idea: '', batch: '2026-12-03T12:00:00Z', cohort: 'cohort-1-agency-founders', links: { google: 'G', meta: 'M', linkedin: 'L', tiktok: 'T' } },
      { ...ad({ headline: 'A headline far too long for Google' }), why: '', idea: '', batch: '2026-12-03T12:00:00Z', cohort: 'cohort-2-x', links: { google: 'G2', meta: 'M2', linkedin: 'L2', tiktok: 'T2' } },
    ]
    const google = placeCsv('google', 'Team Brain', ready)
    expect(google.skipped).toBe(1)
    expect(parseCsv(google.csv)).toEqual([
      ['Campaign', 'Ad group', 'Ad type', 'Headline 1', 'Headline 2', 'Headline 3', 'Description 1', 'Description 2', 'Final URL'],
      ['Team Brain - Lore test 2026-12-03', 'cohort-1-agency-founders', 'Responsive search ad', 'One team memory', 'Team Brain', 'Sign up', 'Your AI forgets your clients.', 'Docs, email and relationships in one workspace.', 'G'],
    ])
    const meta = parseCsv(placeCsv('meta', 'Team Brain', ready).csv)
    expect(meta[0]).toEqual(['Campaign Name', 'Ad Set Name', 'Ad Name', 'Body', 'Title', 'Link', 'Call to Action'])
    expect(meta).toHaveLength(3)
    expect(meta[1][6]).toBe('SIGN_UP')
    expect(parseCsv(placeCsv('tiktok', 'Team Brain', ready).csv)[1][3]).toBe('Your AI forgets your clients.')
    expect(parseCsv(placeCsv('linkedin', 'Team Brain', ready).csv)[2][4]).toBe('L2')
  })

  it('asks again when an ad is too long, saves Cohorts with a Tracked link per place, and exports after Check', async () => {
    const asked: AiRequest[] = []
    const answers = [{ ads: [...Array(10)].map(() => ad({ hook: 'revolutionary hook' })) }, { ads: [...Array(10)].map((_, i) => ad({ audience: `group ${i}` })) }]
    const { brand } = await brandWithLore({ 'outbound.ads': (r: AiRequest) => (asked.push(r), answer(answers.shift())) })
    const result = await writeAds(brand.id, 'team memory')
    expect(result.value).toHaveLength(10)
    expect(asked[1].prompt).toContain('Never-say')
    const ids = await saveAds(brand.id, 'team memory', result.value!, 'typed')
    const links = await listLinks(brand.id)
    expect(links).toHaveLength(40)
    expect(links.filter((l) => l.draftId === ids[0]).map((l) => [l.utmSource, l.utmContent]).sort()).toEqual(
      ['google', 'linkedin', 'meta', 'tiktok'].map((p) => [p, 'cohort-1-group-0']),
    )
    const items = await latestAds(brand.id)
    expect(items[0].draft.kind).toBe('ad')
    await expect(exportAds(brand.id, items)).rejects.toThrow('checked')
    await decide(ids[0], 'approved')
    const out = await exportAds(brand.id, await latestAds(brand.id))
    const meta = parseCsv(await readFile(`${out.folder}/meta-ads.csv`, 'utf8'))
    expect(meta).toHaveLength(2)
    expect(meta[1][5]).toContain('utm_source=meta&utm_medium=paid')
    expect(meta[1][5]).toContain('utm_content=cohort-1-group-0')
  })

  it('starts from a winner and from a checked post', async () => {
    const { brand } = await brandWithLore()
    const [{ id }] = await listDrafts({ brandId: brand.id })
      .then(async (none) => (none.length ? none : [{ id: (await saveAds(brand.id, 'x', [ad()], 'y'))[0] }]))
    await addEvent(brand.id, 'winner', { draftId: id, amount: 900 })
    expect((await adStarts(brand.id)).winner?.id).toBe(id)
  })
})

describe('search terms', () => {
  const report = `Search terms report
"December 1, 2026 - December 3, 2026"
Search term,Match type,Clicks,Impr.,Cost,Conversions
team brain pricing,Phrase match,4,40,"$12.40",1
free notion template,Broad match,22,300,$30.00,0
ai workspace for agencies,Broad match,3,50,$6.00,0
notion vs team brain,Exact match,2,10,$4.00,0
team memory app,Broad match,1,9,$1.10,0
Total: Search terms,,32,409,$53.50,1
`
  it('finds the header under the report title and marks clear cases by rule', () => {
    const terms = readSearchTerms(report)!
    expect(terms.map((t) => [t.term, t.mark])).toEqual([
      ['team brain pricing', 'buy'],
      ['free notion template', 'waste'],
      ['ai workspace for agencies', 'buy'],
      ['notion vs team brain', 'buy'],
      ['team memory app', 'unsure'],
    ])
    expect(terms[1].cost).toBe(30)
    expect(readSearchTerms('a,b\n1,2')).toBeNull()
    expect(markByRule({ term: 'team brain', clicks: 20, cost: 40, conversions: 0 }).mark).toBe('waste')
  })
  it('asks the AI only about the unsure ones', async () => {
    const { brand, fake } = await brandWithLore({ 'outbound.search-terms': { terms: [{ term: 'team memory app', mark: 'buy', why: 'Looking for the product' }] } })
    const { terms } = await checkSearchTerms(brand.id, report)
    expect(fake.calls.ai[0].prompt).toContain('team memory app')
    expect(fake.calls.ai[0].prompt).not.toContain('free notion template')
    expect(terms!.at(-1)).toMatchObject({ mark: 'buy', by: 'ai' })
  })
})

const facts: SiteFacts = {
  summary: 'One workspace for docs, email and agents.',
  description: 'Team Brain puts documents, email and agents in one place.\n\nBuilt by a VC fund.',
  category: 'BusinessApplication',
  pages: [{ title: 'Pricing', url: 'https://team-brain.com/pricing', note: 'Plans' }],
  prices: [{ name: 'Free', price: '$0 forever' }, { name: 'Team', price: '$100 a month' }, { name: 'Custom', price: 'Talk to us' }],
  questions: [{ q: 'What is it?', a: 'A workspace.' }, { q: 'Who is it for?', a: 'Teams | agencies.' }, { q: 'Price?', a: 'Free.' }],
  rivals: [{ name: 'Notion (https://notion.com)', intro: 'Notion is a doc tool.', points: [{ topic: 'Email', brand: 'Built in', rival: 'Check their site' }], pick: 'Pick by need.' }],
}
const brandInfo = { name: 'Team Brain', url: 'https://team-brain.com' }

describe('website files', () => {
  it('builds llms.txt in the llmstxt.org shape', () => {
    expect(llmsTxt(brandInfo, facts, [{ title: 'Team Brain vs Notion', path: 'vs/notion' }])).toBe(`# Team Brain

> One workspace for docs, email and agents.

Team Brain puts documents, email and agents in one place.

Built by a VC fund.

## Pages

- [Pricing](https://team-brain.com/pricing): Plans

## Prices

- Free: $0 forever
- Team: $100 a month
- Custom: Talk to us

## Compare and questions

- [Team Brain vs Notion](https://team-brain.com/vs/notion)
`)
  })
  it('builds JSON-LD with only priced offers and every question', () => {
    const product = productLd(brandInfo, facts)
    expect(product['@type']).toBe('SoftwareApplication')
    expect(product.offers?.map((o) => o.price)).toEqual(['0', '100'])
    const faq = faqLd(facts.questions)
    expect(faq.mainEntity[1]).toEqual({ '@type': 'Question', name: 'Who is it for?', acceptedAnswer: { '@type': 'Answer', text: 'Teams | agencies.' } })
  })
  it('writes a compare page per Rival with the names Lore already knows', () => {
    const named = namedRivals(facts, [{ name: 'Notion' }])!
    const page = vsPage('Team Brain', named.rivals[0])
    expect(page).toContain('title: "Team Brain vs Notion"')
    expect(page).toContain('| Email | Built in | Check their site |')
    const files = buildWebFiles(brandInfo, named)
    expect(files.map((f) => f.path)).toEqual(['public/llms.txt', 'public/schema/organization.json', 'public/schema/product.json', 'public/schema/faq.json', 'content/vs/notion.mdx', 'content/questions.mdx'])
    expect(JSON.parse(files[1].text).name).toBe('Team Brain')
    expect(files[5].text).toContain('"@type":"FAQPage"')
    expect(files[5].text).toContain('Teams | agencies.')
  })
  it('reads the AI answer and refuses one with too few questions', () => {
    expect(readFacts({ ...facts, pages: [{ title: 'x', url: 'not a url', note: '' }] })!.pages).toEqual([])
    expect(readFacts({ ...facts, questions: facts.questions.slice(0, 2) })).toBeNull()
  })

  it('exports checked files to a folder and makes a branch and a commit, never on main', async () => {
    const { brand, fake } = await brandWithLore({}, (program, args) => {
      if (args[0] === 'rev-parse' && args[1] === '--abbrev-ref') return { stdout: 'main\n' }
      if (args[0] === 'rev-parse' && args[1] === '--short') return { stdout: 'abc123\n' }
      if (args[0] === 'remote') return { stdout: 'origin\n' }
      if (program === 'gh') return { stdout: 'https://github.com/me/site/pull/7\n' }
      return {}
    })
    await addRival({ brandId: brand.id, name: 'Notion', url: 'https://notion.com' })
    const ids = await saveWebFiles(brand.id, buildWebFiles(brandInfo, namedRivals(facts, [{ name: 'Notion' }])!))
    const items = await latestPages(brand.id)
    await expect(exportWeb(items)).rejects.toThrow('checked')
    await expect(openPullRequest('/tmp/site', 'Team Brain', items)).rejects.toThrow('checked')
    for (const id of ids.slice(0, 2)) await decide(id, 'approved')
    const ready = await latestPages(brand.id)
    const out = await exportWeb(ready)
    expect(out.files).toEqual(['public/llms.txt', 'public/schema/organization.json'])
    expect(await readFile(`${out.folder}/public/llms.txt`, 'utf8')).toContain('# Team Brain')

    const pr = await openPullRequest(`${out.folder}/repo`, 'Team Brain', ready)
    expect(pr.url).toBe('https://github.com/me/site/pull/7')
    const calls = fake.calls.run.map((c) => `${c.program} ${c.args.join(' ')}`)
    const branch = calls.find((c) => c.startsWith('git checkout -b'))!.split(' ')[3]
    expect(branch).toMatch(/^lore\/ai-search-/)
    expect(calls).toContain(`git push -u origin ${branch}`)
    expect(calls.some((c) => c.includes('push') && / (main|master)$/.test(c))).toBe(false)
    expect(calls.at(-1)).toBe('git checkout main')
  })
})

describe('sending address', () => {
  it('cleans the domain and gives SPF, DKIM and DMARC lines', () => {
    expect(readDomain('https://www.TryTeamBrain.com/path')).toBe('tryteambrain.com')
    expect(readDomain('not a domain')).toBeNull()
    const google = dnsLines('tryteambrain.com', 'google')
    expect(google.map((l) => [l.what, l.type, l.host])).toEqual([
      ['SPF', 'TXT', 'tryteambrain.com'],
      ['DKIM', 'TXT', 'google._domainkey.tryteambrain.com'],
      ['DMARC', 'TXT', '_dmarc.tryteambrain.com'],
    ])
    expect(google[0].value).toBe('v=spf1 include:_spf.google.com ~all')
    expect(google[2].value).toBe('v=DMARC1; p=none; rua=mailto:dmarc@tryteambrain.com; fo=1')
    const microsoft = dnsLines('tryteambrain.com', 'microsoft')
    expect(microsoft[0].value).toContain('spf.protection.outlook.com')
    expect(microsoft[1]).toMatchObject({ type: 'CNAME', host: 'selector1._domainkey.tryteambrain.com' })
    expect(microsoft[1].value).toContain('selector1-tryteambrain-com._domainkey')
    expect(google[1].copy).toBe(false)
    expect(warmUpSteps()).toHaveLength(6)
  })
})
