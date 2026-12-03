import { beforeEach, describe, expect, it } from 'vitest'
import { addDraft } from '../../core/drafts'
import { listEvents } from '../../core/events'
import { trackedLink } from '../../core/links'
import { SECRET_NAMES } from '../../core/secrets'
import { startTestWithBrand } from '../../core/testing'
import { platform } from '../../platform'
import type { AiRequest } from '../../platform/types'
import { askMoney, guardSql } from './ask'
import { matchSale, pageKey, type LinkForMatch } from './match'
import { guessMapping, parseCsv, readAmount, readDate, readOrdersFile, salesFromRows, type SaleIn } from './orders'
import { importSales, listSales, markWinner, money, moneyByDay, moneyPerCustomer, moneyThisWeek, plusOthers, postLabel } from './sales'
import { readStripeSales, saleFromSession } from './stripe'

const sale = (over: Partial<SaleIn>): SaleIn => ({
  externalId: 'x',
  amount: 10,
  currency: 'usd',
  at: new Date().toISOString(),
  email: null,
  utmSource: null,
  utmMedium: null,
  utmCampaign: null,
  utmContent: null,
  landing: null,
  ...over,
})

describe('orders files', () => {
  it('reads quotes, doubled quotes, newlines in cells, CRLF, a BOM and blank lines', () => {
    const rows = parseCsv('﻿id,note,total\r\n1,"Hello, ""friend""\nsecond line",$12.00\r\n\r\n2,plain,3\n')
    expect(rows).toEqual([
      ['id', 'note', 'total'],
      ['1', 'Hello, "friend"\nsecond line', '$12.00'],
      ['2', 'plain', '3'],
    ])
  })

  it('finds semicolon and tab files', () => {
    expect(parseCsv('a;b\n1,5;2')).toEqual([['a', 'b'], ['1,5', '2']])
    expect(parseCsv('a\tb\n1\t2')).toEqual([['a', 'b'], ['1', '2']])
  })

  it('names blank and repeated headers and pads short rows', () => {
    const file = readOrdersFile('Total,,Total\n5')
    expect(file.headers).toEqual(['Total', 'Column 2', 'Total (2)'])
    expect(file.rows[0]).toEqual({ Total: '5', 'Column 2': '', 'Total (2)': '' })
  })

  it('reads money the way shops write it', () => {
    expect(readAmount('$1,234.50')).toBe(1234.5)
    expect(readAmount('1.234,50 €')).toBe(1234.5)
    expect(readAmount('12,5')).toBe(12.5)
    expect(readAmount('1,000')).toBe(1000)
    expect(readAmount('USD 20')).toBe(20)
    expect(readAmount('(15.00)')).toBe(-15)
    expect(readAmount('-$3')).toBe(-3)
    expect(readAmount('free')).toBeNull()
  })

  it('reads dates from Stripe, Shopify, WooCommerce and Gumroad exports', () => {
    expect(readDate('2026-12-01 14:03:00')).toBe('2026-12-01T14:03:00.000Z')
    expect(readDate('2026-12-01 09:03:00 -0500')).toBe('2026-12-01T14:03:00.000Z')
    expect(readDate('2026-12-01T14:03:00Z')).toBe('2026-12-01T14:03:00.000Z')
    expect(readDate('12/1/2026')).toBe('2026-12-01T00:00:00.000Z')
    expect(readDate('12/01/2026 2:05 pm')).toBe('2026-12-01T14:05:00.000Z')
    expect(readDate('1764597780')).toBe('2025-12-01T14:03:00.000Z')
    expect(readDate('soon')).toBeNull()
  })

  it('guesses the columns of real exports', () => {
    expect(guessMapping(['id', 'Created date (UTC)', 'Amount', 'Currency', 'Status', 'Customer Email'])).toMatchObject({
      id: 'id',
      date: 'Created date (UTC)',
      amount: 'Amount',
      currency: 'Currency',
      status: 'Status',
      email: 'Customer Email',
    })
    expect(guessMapping(['Name', 'Email', 'Financial Status', 'Created at', 'Total', 'Landing Site'])).toMatchObject({
      id: 'Name',
      email: 'Email',
      status: 'Financial Status',
      date: 'Created at',
      amount: 'Total',
      landing: 'Landing Site',
    })
    expect(guessMapping(['Purchase ID', 'Purchase Date', 'Sale Price ($)', 'Purchase Email', 'utm_campaign'])).toMatchObject({
      id: 'Purchase ID',
      date: 'Purchase Date',
      amount: 'Sale Price ($)',
      email: 'Purchase Email',
      utm_campaign: 'utm_campaign',
    })
  })

  it('skips refunds and empty amounts, reads tags out of the landing page, and keys repeats apart', () => {
    const file = readOrdersFile(
      [
        'Total,Status,Email,Landing',
        '20,paid,A@x.com,https://team-brain.com/?utm_source=x&utm_content=draft-4',
        '20,paid,A@x.com,https://team-brain.com/?utm_source=x&utm_content=draft-4',
        '5,refunded,b@x.com,',
        ',paid,c@x.com,',
      ].join('\n'),
    )
    const { sales, skipped } = salesFromRows(file.rows, { amount: 'Total', status: 'Status', email: 'Email', landing: 'Landing' })
    expect(skipped).toBe(2)
    expect(sales).toHaveLength(2)
    expect(sales[0]).toMatchObject({ amount: 20, email: 'a@x.com', utmSource: 'x', utmContent: 'draft-4' })
    expect(sales[0].externalId).not.toBe(sales[1].externalId)
    expect(salesFromRows(file.rows, { amount: 'Total', status: 'Status', email: 'Email', landing: 'Landing' }).sales.map((s) => s.externalId)).toEqual(
      sales.map((s) => s.externalId),
    )
  })
})

describe('money per day', () => {
  it('adds each day of the week in one currency and leaves out sales outside it', () => {
    const since = '2026-11-26T12:00:00.000Z'
    const sales = [
      { amount: 10, currency: 'usd', at: '2026-11-26T13:00:00.000Z' },
      { amount: 5.5, currency: 'usd', at: '2026-11-27T11:59:00.000Z' },
      { amount: 20, currency: 'USD', at: '2026-12-03T11:00:00.000Z' },
      { amount: 99, currency: 'eur', at: '2026-11-28T12:00:00.000Z' },
      { amount: 7, currency: 'usd', at: '2026-11-26T11:00:00.000Z' },
      { amount: 7, currency: 'usd', at: '2026-12-03T12:00:00.000Z' },
    ]
    expect(moneyByDay(sales, since, 'usd')).toEqual([15.5, 0, 0, 0, 0, 0, 20])
    expect(moneyByDay(sales, since, 'eur')).toEqual([0, 0, 99, 0, 0, 0, 0])
  })
})

describe('matching rules', () => {
  const links: LinkForMatch[] = [
    { id: 1, draftId: 7, url: 'https://team-brain.com/pricing', utmCampaign: 'launch', utmContent: 'draft-7' },
    { id: 2, draftId: 8, url: 'https://team-brain.com/', utmCampaign: 'launch', utmContent: 'founder-thread' },
    { id: 3, draftId: 9, url: 'https://team-brain.com/', utmCampaign: 'winter', utmContent: 'draft-9' },
    { id: 4, draftId: 8, url: 'https://team-brain.com/agents', utmCampaign: 'agents', utmContent: 'draft-8b' },
  ]
  const drafts = new Set([7, 8, 9, 11])
  const tags = (over: { utmCampaign?: string; utmContent?: string; landing?: string }) => ({ utmCampaign: null, utmContent: null, landing: null, ...over })

  it('rule 1: utm_content names a Draft', () => {
    expect(matchSale(tags({ utmContent: 'draft-11' }), links, drafts)).toEqual({ draftId: 11, linkId: null, rule: 'tag' })
    expect(matchSale(tags({ utmContent: 'DRAFT-7' }), links, drafts)).toEqual({ draftId: 7, linkId: 1, rule: 'tag' })
  })

  it('rule 1: utm_content names a Tracked link', () => {
    expect(matchSale(tags({ utmContent: 'founder-thread' }), links, drafts)).toEqual({ draftId: 8, linkId: 2, rule: 'tag' })
  })

  it('rule 1: utm_campaign counts only when it points at one Post', () => {
    expect(matchSale(tags({ utmCampaign: 'agents' }), links, drafts)).toMatchObject({ draftId: 8, rule: 'tag' })
    expect(matchSale(tags({ utmCampaign: 'launch' }), links, drafts).rule).toBe('none')
  })

  it('rule 1: a draft number that is not this Brand’s does not count', () => {
    expect(matchSale(tags({ utmContent: 'draft-99' }), links, drafts).rule).toBe('none')
  })

  it('rule 2: the landing page matches one Tracked link', () => {
    expect(matchSale(tags({ landing: 'www.Team-Brain.com/pricing/?ref=x' }), links, drafts)).toEqual({ draftId: 7, linkId: 1, rule: 'landing' })
    expect(matchSale(tags({ utmContent: 'nope', landing: '/agents' }), links, drafts).rule).toBe('none')
    expect(matchSale(tags({ utmContent: 'nope', landing: 'https://team-brain.com/agents#top' }), links, drafts)).toMatchObject({ draftId: 8, rule: 'landing' })
  })

  it('rule 3: a page shared by two Posts, or nothing, is can’t trace', () => {
    expect(matchSale(tags({ landing: 'https://team-brain.com' }), links, drafts)).toEqual({ draftId: null, linkId: null, rule: 'none' })
    expect(matchSale(tags({}), links, drafts).rule).toBe('none')
  })

  it('tags win over the landing page', () => {
    expect(matchSale(tags({ utmContent: 'draft-9', landing: 'https://team-brain.com/pricing' }), links, drafts).draftId).toBe(9)
  })

  it('reads page keys loosely', () => {
    expect(pageKey('HTTP://www.x.com/A/')).toBe('x.com/a')
    expect(pageKey('')).toBeNull()
  })

  it('names a post by its title, or by its channel when it has none', () => {
    expect(postLabel({ channel: 'x', title: 'No second bill' })).toBe('No second bill')
    expect(postLabel({ channel: 'x', title: '  ' })).toBe('The X post')
    expect(postLabel({ channel: null, title: null })).toBe('The Post post')
    expect(postLabel(undefined)).toBe('The Post post')
  })
})

describe('the ledger', () => {
  let brandId: number
  let post: number
  let other: number

  beforeEach(async () => {
    const { brand } = await startTestWithBrand({
      ai: {
        'ledger.ask': (request: AiRequest) => {
          const q = request.prompt
          if (q.includes('top post')) return ok({ sql: 'SELECT draft_id, SUM(amount) AS money FROM ledger_sales GROUP BY draft_id ORDER BY money DESC', says: 'Money per post', unit: 'dollars' })
          if (q.includes('sneaky')) return ok({ sql: 'SELECT * FROM sqlite_master', says: 'x', unit: 'other' })
          if (q.includes('weather')) return ok({ sql: null, says: 'Lore has nothing about weather', unit: 'other' })
          return ok({ sql: "SELECT SUM(amount) AS money FROM ledger_sales WHERE email = 'nobody@x.com'", says: 'Money from nobody', unit: 'dollars' })
        },
      },
    })
    brandId = brand.id
    post = await addDraft({ brandId, slice: 'drop', kind: 'post', channel: 'x', body: 'Your team already pays for Claude.' })
    other = await addDraft({ brandId, slice: 'drop', kind: 'post', channel: 'linkedin', body: 'Share the thing in one line.' })
    await trackedLink(brandId, post, 'https://team-brain.com/', { source: 'x', medium: 'social', campaign: 'launch' })
    await trackedLink(brandId, other, 'https://team-brain.com/share', { source: 'linkedin', medium: 'social', campaign: 'launch' })
  })

  const ok = (json: unknown) => ({ ok: true, text: JSON.stringify(json), json, ms: 1, costUsd: 0 })

  it('writes each sale once, as a sale event in the shared shape', async () => {
    const sales = [
      sale({ externalId: 'order:1', amount: 49, utmContent: `draft-${post}`, email: 'a@x.com' }),
      sale({ externalId: 'order:2', amount: 99, landing: 'https://team-brain.com/share?x=1', email: 'b@x.com' }),
      sale({ externalId: 'order:3', amount: 20, email: 'a@x.com' }),
    ]
    expect(await importSales(brandId, 'csv', sales)).toEqual({ added: 3, repeats: 0, traced: 2 })
    expect(await importSales(brandId, 'csv', sales)).toEqual({ added: 0, repeats: 3, traced: 0 })
    const events = await listEvents({ brandId, kind: 'sale' })
    expect(events).toHaveLength(3)
    expect(events.map((e) => e.data)).toContainEqual({ amount: 99, currency: 'usd', draftId: other, source: 'csv', externalId: 'order:2' })
    expect(events.map((e) => e.data)).toContainEqual({ amount: 20, currency: 'usd', draftId: null, source: 'csv', externalId: 'order:3' })
    expect(await listSales(brandId, { draftId: null })).toHaveLength(1)
  })

  it('keeps the same order number from Stripe and from a file apart', async () => {
    await importSales(brandId, 'csv', [sale({ externalId: 'cs_1' })])
    expect((await importSales(brandId, 'stripe', [sale({ externalId: 'cs_1' })])).added).toBe(1)
  })

  it('adds up this week, last week and the can’t-trace share, biggest Post first and can’t trace last', async () => {
    const now = new Date('2026-12-03T12:00:00Z')
    const daysAgo = (n: number) => new Date(now.getTime() - n * 86_400_000).toISOString()
    await importSales(brandId, 'csv', [
      sale({ externalId: '1', amount: 920, at: daysAgo(1), utmContent: `draft-${post}` }),
      sale({ externalId: '2', amount: 250, at: daysAgo(2), utmContent: `draft-${other}` }),
      sale({ externalId: '3', amount: 310, at: daysAgo(3) }),
      sale({ externalId: '4', amount: 1120, at: daysAgo(9), utmContent: `draft-${post}` }),
      sale({ externalId: '5', amount: 5, at: daysAgo(20) }),
    ])
    const week = await moneyThisWeek(brandId, now)
    expect(week.total).toBe(1480)
    expect(week.lastWeek).toBe(1120)
    expect(week.untraced).toBe(310)
    expect(week.untracedShare).toBeCloseTo(310 / 1480)
    expect(week.posts.map((p) => [p.draftId, p.amount, p.channel])).toEqual([
      [post, 920, 'x'],
      [other, 250, 'linkedin'],
      [null, 310, null],
    ])
    expect(week).toMatchObject({ currency: 'usd', others: [] })
  })

  it('never adds other currencies to dollars: each is totalled alone and the biggest leads', async () => {
    const now = new Date('2026-12-03T12:00:00Z')
    const daysAgo = (n: number) => new Date(now.getTime() - n * 86_400_000).toISOString()
    await importSales(brandId, 'csv', [
      sale({ externalId: '1', amount: 900, at: daysAgo(1), utmContent: `draft-${post}` }),
      sale({ externalId: '2', amount: 240, currency: 'eur', at: daysAgo(1), utmContent: `draft-${other}` }),
      sale({ externalId: '3', amount: 100, at: daysAgo(2) }),
      sale({ externalId: '4', amount: 5000, currency: 'jpy', at: daysAgo(2), utmContent: `draft-${post}` }),
      sale({ externalId: '5', amount: 60, currency: 'eur', at: daysAgo(9) }),
      sale({ externalId: '6', amount: 70, at: daysAgo(9) }),
    ])
    const week = await moneyThisWeek(brandId, now)
    expect(week).toMatchObject({ currency: 'jpy', total: 5000, lastWeek: 0, others: [{ currency: 'usd', amount: 1000 }, { currency: 'eur', amount: 240 }] })
    expect(week.posts.map((p) => [p.draftId, p.amount, p.currency])).toEqual([
      [post, 5000, 'jpy'],
      [post, 900, 'usd'],
      [other, 240, 'eur'],
      [null, 100, 'usd'],
    ])
    expect(plusOthers(week.others)).toBe('plus $1,000 and 240 EUR')
    expect(plusOthers([])).toBeNull()
    expect(money(240, 'eur')).toBe('240 EUR')
    expect(money(12.5)).toBe('$12.50')
  })

  it('adds up money per customer', async () => {
    await importSales(brandId, 'csv', [
      sale({ externalId: '1', amount: 30, email: 'a@x.com', at: '2026-11-01T00:00:00.000Z' }),
      sale({ externalId: '2', amount: 12.5, email: 'a@x.com', at: '2026-11-20T00:00:00.000Z' }),
      sale({ externalId: '3', amount: 100, email: 'b@x.com' }),
      sale({ externalId: '4', amount: 7 }),
    ])
    expect(await moneyPerCustomer(brandId)).toEqual([
      expect.objectContaining({ email: 'b@x.com', total: 100, orders: 1 }),
      { email: 'a@x.com', currency: 'usd', total: 42.5, orders: 2, first: '2026-11-01T00:00:00.000Z', last: '2026-11-20T00:00:00.000Z' },
    ])
  })

  it('writes a winner event', async () => {
    await markWinner(brandId, post, 920)
    expect((await listEvents({ brandId, kind: 'winner' }))[0].data).toEqual({ draftId: post, amount: 920 })
  })

  it('answers a question with a number and the SQL under it, only from this Brand', async () => {
    await importSales(brandId, 'csv', [sale({ externalId: '1', amount: 49, utmContent: `draft-${post}` })])
    await platform().sql.execute("INSERT INTO ledger_sales (brand_id, source, external_id, amount, at, rule) VALUES (999, 'csv', 'z', 5000, '2026-12-01', 'none')")
    const answer = await askMoney(brandId, 'which is my top post?')
    expect(answer).toMatchObject({ ok: true, unit: 'dollars', rows: [{ draft_id: post, money: 49 }] })
  })

  it('says it cannot tell when the guard says no, the AI has no query, or nothing matches', async () => {
    expect(await askMoney(brandId, 'sneaky')).toMatchObject({ ok: false, why: expect.stringContaining('would not run') })
    expect(await askMoney(brandId, 'weather')).toMatchObject({ ok: false, sql: null })
    expect(await askMoney(brandId, 'nobody')).toMatchObject({ ok: false, why: 'Nothing matched' })
  })
})

describe('the SQL guard', () => {
  const bad = [
    '',
    'DELETE FROM ledger_sales',
    'UPDATE drafts SET body = 1',
    'INSERT INTO events (kind) VALUES (1)',
    'DROP TABLE drafts',
    'PRAGMA table_info(drafts)',
    "ATTACH DATABASE '/tmp/x.db' AS x",
    'SELECT 1; DELETE FROM drafts',
    'SELECT * FROM drafts; SELECT 1',
    'select * from drafts -- sneaky',
    'select * from drafts /* x */',
    'SELECT * FROM sqlite_master',
    'SELECT * FROM main.drafts',
    'SELECT * FROM temp.drafts',
    'SELECT * FROM secrets',
    'SELECT * FROM swipes_items',
    'SELECT * FROM drafts, lore_changes',
    'SELECT * FROM drafts d JOIN lore_changes l ON 1',
    'SELECT * FROM drafts WHERE id IN (SELECT id FROM lore_changes)',
    'SELECT * FROM "lore_changes"',
    'SELECT * FROM [drafts]',
    'SELECT * FROM `drafts`',
    'WITH x AS (SELECT 1) SELECT * FROM x',
    'SELECT * FROM (WITH RECURSIVE r(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM r) SELECT n FROM r)',
    "SELECT load_extension('x') FROM drafts",
    'SELECT randomblob(1000000000) FROM drafts',
    'SELECT * FROM json_each(\'[1]\')',
    'SELECT 1',
    "SELECT * FROM drafts WHERE body = 'unfinished",
    'EXPLAIN SELECT * FROM drafts',
    'VACUUM',
    'REPLACE INTO drafts VALUES (1)',
  ]

  it.each(bad)('says no to %s', (sql) => {
    expect(guardSql(sql, 1).ok).toBe(false)
  })

  it('lets through a plain SELECT with joins, aliases, strings with odd words and a trailing semicolon, and adds a LIMIT and the Brand', () => {
    const guarded = guardSql(
      "SELECT d.channel, SUM(s.amount) AS money FROM ledger_sales AS s LEFT JOIN drafts d ON d.id = s.draft_id WHERE s.email != 'drop; delete --' GROUP BY d.channel ORDER BY money DESC;",
      3,
    )
    expect(guarded.ok).toBe(true)
    if (!guarded.ok) return
    expect(guarded.tables.sort()).toEqual(['drafts', 'ledger_sales'])
    expect(guarded.params).toEqual([3, 3])
    expect(guarded.sql).toMatch(/LIMIT 50$/)
    expect(guarded.sql).toContain('WHERE brand_id = ?')
  })

  it('runs only over the asked Brand', async () => {
    const { brand } = await startTestWithBrand()
    await platform().sql.execute("INSERT INTO ledger_sales (brand_id, source, external_id, amount, at, rule) VALUES (?, 'csv', 'a', 10, '2026-12-01', 'none'), (?, 'csv', 'b', 90, '2026-12-01', 'none')", [
      brand.id,
      brand.id + 1,
    ])
    const guarded = guardSql('SELECT SUM(amount) AS money FROM ledger_sales', brand.id)
    if (!guarded.ok) throw new Error(guarded.reason)
    expect(await platform().sql.select(guarded.sql, guarded.params)).toEqual([{ money: 10 }])
  })
})

describe('Stripe', () => {
  const session = (over: Record<string, unknown>) => ({
    id: 'cs_test_1',
    object: 'checkout.session',
    amount_total: 4900,
    currency: 'usd',
    created: 1764597780,
    status: 'complete',
    payment_status: 'paid',
    client_reference_id: null,
    customer_details: { email: 'Ada@x.com' },
    metadata: {},
    payment_link: 'plink_1',
    ...over,
  })

  it('reads a paid Checkout Session, with tags from client_reference_id or metadata', () => {
    expect(saleFromSession(session({ client_reference_id: 'draft-4' }))).toMatchObject({
      externalId: 'cs_test_1',
      amount: 49,
      email: 'ada@x.com',
      utmContent: 'draft-4',
      at: '2025-12-01T14:03:00.000Z',
    })
    expect(saleFromSession(session({ metadata: { utm_campaign: 'launch', utm_content: 'x-1' } }))).toMatchObject({ utmCampaign: 'launch', utmContent: 'x-1' })
    expect(saleFromSession(session({ currency: 'jpy', amount_total: 500 }))?.amount).toBe(500)
    expect(saleFromSession(session({ payment_status: 'unpaid' }))).toBeNull()
    expect(saleFromSession(session({ amount_total: 0 }))).toBeNull()
  })

  it('pages through Checkout Sessions with the saved key and imports them once', async () => {
    const base = 'https://api.stripe.com/v1/checkout/sessions?limit=100&status=complete'
    const { fake, brand } = await startTestWithBrand({
      secrets: { [SECRET_NAMES.stripe]: 'rk_test_x' },
      http: {
        [base]: JSON.stringify({ object: 'list', has_more: true, data: [session({ id: 'cs_1' }), session({ id: 'cs_2', payment_status: 'unpaid' })] }),
        [`${base}&starting_after=cs_2`]: JSON.stringify({ object: 'list', has_more: false, data: [session({ id: 'cs_3', amount_total: 1000 })] }),
      },
    })
    const sales = await readStripeSales('rk_test_x')
    expect(sales.map((s) => [s.externalId, s.amount])).toEqual([
      ['cs_1', 49],
      ['cs_3', 10],
    ])
    expect(fake.calls.http[0].headers).toEqual({ Authorization: 'Bearer rk_test_x' })
    await importSales(brand.id, 'stripe', sales)
    expect((await importSales(brand.id, 'stripe', sales)).added).toBe(0)
  })

  it('says plainly when the key is refused', async () => {
    await startTestWithBrand({
      http: { 'https://api.stripe.com/v1/checkout/sessions?limit=100&status=complete': { status: 401, text: JSON.stringify({ error: { message: 'Invalid API Key provided' } }) } },
    })
    await expect(readStripeSales('rk_bad')).rejects.toThrow('did not accept the key')
  })
})
