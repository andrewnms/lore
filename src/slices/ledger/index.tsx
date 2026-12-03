import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react'
import { CurrencyDollar, FileCsv, Lightning, Question } from '@phosphor-icons/react'
import type { ScreenProps } from '../types'
import { useBrand } from '../../core/brands'
import { listLinks } from '../../core/links'
import { platform } from '../../platform'
import { Ask, Button, Chip, Dock, Empty, ErrorNote, Meta, Note, Page, Plate, Receipt, Scene, Select, Table, Tag, Working } from '../../ui'
import { askMoney, type Answer } from './ask'
import { matchSale, type LinkForMatch, type Rule } from './match'
import { FIELDS, FIELD_LABELS, guessMapping, headerKey, readOrdersFile, salesFromRows, type Mapping, type OrdersFile } from './orders'
import {
  channelName,
  countSales,
  money,
  moneyByDay,
  postLabel,
  plusOthers,
  importSales,
  listSales,
  markWinner,
  moneyPerCustomer,
  moneyThisWeek,
  savedMapping,
  saveMapping,
  type Customer,
  type PostMoney,
  type Sale,
  type Week,
} from './sales'
import { readStripeSales, StripeError, stripeKey } from './stripe'
import './ledger.css'

type View = { page: 'main' } | { page: 'bring' } | { page: 'ask' } | { page: 'sales'; post: PostMoney }
type Status =
  | { kind: 'loading' }
  | { kind: 'ready' }
  | { kind: 'working'; text: string; startedAt: number }
  | {
      kind: 'error'
      headline: string
      detail: string
      button: string
      retry: () => void
    }

const RULES: Record<Rule, string> = {
  tag: 'Link tag',
  landing: 'Landing page',
  none: 'No tag or page',
}

const shortText = (text: string, max = 150) => (text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text)
const dayOf = (iso: string) => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
const message = (error: unknown) => (error instanceof Error ? error.message : String(error))

function headlineFor(week: Week): string {
  const traced = week.posts.filter((p) => p.draftId !== null && p.currency === week.currency)
  const made = `${money(week.total, week.currency)} this week`
  if (!traced.length) return `${made}, can't trace yet`
  if (traced[0].amount > week.total / 2) return `${made}, mostly one post`
  return `${made} from ${traced.length === 1 ? 'one post' : `${traced.length} posts`}`
}

function useEsc(onBack: () => void) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      onBack()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onBack])
}

export default function MoneyScreen({ go }: ScreenProps) {
  const { brand } = useBrand()
  const [view, setView] = useState<View>({ page: 'main' })
  const [status, setStatus] = useState<Status>({ kind: 'loading' })
  const [week, setWeek] = useState<Week | null>(null)
  const [count, setCount] = useState(0)
  const [note, setNote] = useState<string | null>(null)
  const [days, setDays] = useState<number[]>([])
  const brandId = brand?.id ?? null

  const load = useCallback(async () => {
    if (brandId == null) return
    try {
      const [nextWeek, nextCount] = await Promise.all([moneyThisWeek(brandId), countSales(brandId)])
      const sales = await listSales(brandId, { since: nextWeek.since })
      setWeek(nextWeek)
      setCount(nextCount)
      setDays(moneyByDay(sales, nextWeek.since, nextWeek.currency))
      setStatus({ kind: 'ready' })
    } catch (error) {
      setStatus({
        kind: 'error',
        headline: "Lore couldn't add up your sales",
        detail: message(error),
        button: 'Try again',
        retry: () => void load(),
      })
    }
  }, [brandId])

  useEffect(() => {
    setStatus({ kind: 'loading' })
    void load()
  }, [load])

  const bringIn = useCallback(
    async (text: string, run: () => Promise<{ added: number; repeats: number; traced: number }>, failed: string) => {
      setView({ page: 'main' })
      setNote(null)
      setStatus({ kind: 'working', text, startedAt: Date.now() })
      try {
        const result = await run()
        setNote(`${result.added} new · ${result.traced} traced${result.repeats ? ` · ${result.repeats} already here` : ''}`)
        await load()
      } catch (error) {
        const keyRefused = error instanceof StripeError && error.keyRefused
        setStatus({
          kind: 'error',
          headline: failed,
          detail: message(error),
          button: keyRefused ? 'Open Settings' : 'Try again',
          retry: keyRefused ? () => go('settings') : () => void bringIn(text, run, failed),
        })
      }
    },
    [load, go],
  )

  const back = useCallback(() => setView({ page: 'main' }), [])

  if (brandId == null)
    return (
      <Scene>
        <Empty title="No brand" text="Add a brand first." />
      </Scene>
    )

  if (view.page === 'bring')
    return (
      <BringPage
        brandId={brandId}
        onBack={back}
        go={go}
        onFile={(name, sales) => void bringIn(`Bringing in ${sales.length} sales from ${name}`, () => importSales(brandId, 'csv', sales, name), "Lore couldn't bring in that file")}
        onStripe={(key) =>
          void bringIn(
            'Reading your sales from Stripe',
            async () => {
              const [last] = await listSales(brandId).then((all) => all.filter((s) => s.source === 'stripe'))
              return importSales(brandId, 'stripe', await readStripeSales(key, last?.at))
            },
            "Stripe didn't give Lore your sales",
          )
        }
      />
    )
  if (view.page === 'ask') return <AskPage brandId={brandId} onBack={back} />
  if (view.page === 'sales' && week) return <SalesPage brandId={brandId} since={week.since} post={view.post} onBack={back} />

  const traced = week?.posts.filter((p) => p.draftId !== null && p.currency === week.currency) ?? []
  const top = traced[0] ?? null
  const chips =
    count > 0 ? (
      <>
        <Chip icon={CurrencyDollar} title="Bring in sales" note={note ?? undefined} onClick={() => setView({ page: 'bring' })} />
        <Chip icon={Question} title="Ask about your money" onClick={() => setView({ page: 'ask' })} />
      </>
    ) : undefined

  let center: ReactNode
  let dock: ReactNode
  if (status.kind === 'loading' || (status.kind === 'working' && !week?.posts.length)) {
    center = <Empty title={status.kind === 'loading' ? 'Adding up' : 'Bringing in'} />
  } else if (week && week.posts.length) {
    center = <WeekPlate week={week} days={days} topId={top?.draftId ?? null} onPost={(post) => setView({ page: 'sales', post })} />
  } else if (count > 0) {
    center = <Empty title="No sales this week" text="Bring in your newest orders." />
  } else {
    center = (
      <Empty
        title="No money yet"
        text="Bring in orders or Stripe sales."
        action={
          status.kind === 'ready' && (
            <Button variant="primary" size="big" onClick={() => setView({ page: 'bring' })}>
              Bring in your sales
            </Button>
          )
        }
      />
    )
  }

  if (status.kind === 'working') {
    dock = (
      <Dock side={<Working text={status.text} startedAt={status.startedAt} />} headline={status.text}>
        <Button variant="primary" size="big" disabled>
          Make more like it
        </Button>
      </Dock>
    )
  } else if (status.kind === 'error') {
    dock = (
      <Dock side={<ErrorNote title="What went wrong" text={status.detail} />} headline={status.headline}>
        <Button variant="primary" size="big" onClick={status.retry}>
          {status.button}
        </Button>
      </Dock>
    )
  } else if (status.kind === 'loading') {
    dock = <Dock side={<Working text="Adding up your sales" />} headline="Adding up your sales" />
  } else if (count === 0) {
    dock = <Dock headline="Bring in your sales" />
  } else if (!top || !week) {
    dock = (
      <Dock headline={week && week.total > 0 ? headlineFor(week) : '$0 this week'}>
        <Button variant="primary" size="big" onClick={() => setView({ page: 'bring' })}>
          Bring in sales
        </Button>
      </Dock>
    )
  } else {
    dock = (
      <Dock headline={headlineFor(week)}>
        <Button
          variant="primary"
          size="big"
          onClick={async () => {
            await markWinner(brandId, top.draftId as number, top.amount)
            go('canvas')
          }}
        >
          Make more like it
        </Button>
      </Dock>
    )
  }

  return (
    <Scene dock={dock} chips={chips}>
      {center}
    </Scene>
  )
}

function WeekPlate({ week, days, topId, onPost }: { week: Week; days: number[]; topId: number | null; onPost: (post: PostMoney) => void }) {
  const share = Math.round(week.untracedShare * 100)
  const others = plusOthers(week.others)
  const start = new Date(week.since).getTime()
  const dayNames = days.map((_, i) => dayOf(new Date(start + (i + 1) * 86_400_000).toISOString()))
  return (
    <Plate className="ledger-week">
      <AreaChart values={days} labels={dayNames} />
      <dl className="ledger-figures">
        <div>
          <dd>{money(week.total, week.currency)}</dd>
          <dt>This week{others && <span>{others}</span>}</dt>
        </div>
        <div>
          <dd>{money(week.lastWeek, week.currency)}</dd>
          <dt>Last week</dt>
        </div>
        <div data-tone={share > 20 ? 'drift' : undefined}>
          <dd>{`${share}%`}</dd>
          <dt>Can't trace</dt>
        </div>
      </dl>
      <Table
        columns={[
          {
            key: 'channel',
            label: 'Channel',
            width: 110,
            render: (p) => (p.draftId === null ? 'No link' : channelName(p.channel)),
          },
          {
            key: 'post',
            label: 'Post',
            render: (p) =>
              p.draftId === null ? (
                <span className="ledger-untraced">Can't trace</span>
              ) : (
                <span className="ledger-post">
                  <span className="ledger-words">{shortText(p.text, 90)}</span>
                  {p.draftId === topId && p.currency === week.currency && <Tag tone="accent">Made the most</Tag>}
                </span>
              ),
          },
          {
            key: 'sales',
            label: 'Sales',
            align: 'right',
            width: 70,
            render: (p) => p.sales,
          },
          {
            key: 'money',
            label: 'Money',
            align: 'right',
            width: 130,
            render: (p) => (
              <button type="button" className="ledger-proof" data-tone={p.draftId === null ? 'drift' : undefined} onClick={() => onPost(p)} title="See the sales behind it">
                {money(p.amount, p.currency)}
              </button>
            ),
          },
        ]}
        rows={week.posts}
        rowKey={(p) => `${p.draftId ?? 'none'}-${p.currency}`}
      />
    </Plate>
  )
}

function AreaChart({ values, labels }: { values: number[]; labels: string[] }) {
  const wash = useId()
  const max = Math.max(...values, 1)
  const width = 100
  const height = 40
  const points = values.map((v, i) => [(i / Math.max(values.length - 1, 1)) * width, height - (v / max) * height * 0.92])
  const line = points.map((p) => p.join(',')).join(' ')
  const [lx, ly] = points[points.length - 1]
  return (
    <figure className="ledger-chart" aria-label="Money per day this week">
      <div className="ledger-chart-plot">
        <svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" aria-hidden>
          <defs>
            <linearGradient id={wash} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="var(--accent-glacial)" stopOpacity={0.5} />
              <stop offset="1" stopColor="var(--accent-glacial)" stopOpacity={0.04} />
            </linearGradient>
          </defs>
          <polygon points={`0,${height} ${line} ${width},${height}`} fill={`url(#${wash})`} />
          <polyline points={line} fill="none" stroke="var(--accent-cerulean)" strokeWidth={1.5} vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
        </svg>
        <span className="ledger-chart-dot" style={{ left: `${lx}%`, top: `${(ly / height) * 100}%` }} aria-hidden />
      </div>
      <figcaption className="ledger-chart-days">
        {labels.map((label, i) => (
          <span key={i}>{label}</span>
        ))}
      </figcaption>
    </figure>
  )
}

function BringPage({
  brandId,
  onBack,
  go,
  onFile,
  onStripe,
}: {
  brandId: number
  onBack: () => void
  go: ScreenProps['go']
  onFile: (name: string, sales: ReturnType<typeof salesFromRows>['sales']) => void
  onStripe: (key: string) => void
}) {
  useEsc(onBack)
  const input = useRef<HTMLInputElement>(null)
  const [file, setFile] = useState<{ name: string; data: OrdersFile } | null>(null)
  const [mapping, setMapping] = useState<Mapping>({})
  const [problem, setProblem] = useState<string | null>(null)
  const [key, setKey] = useState<string | null | undefined>(undefined)
  const [links, setLinks] = useState<LinkForMatch[]>([])
  const [posts, setPosts] = useState<Map<number, { channel: string | null; title: string | null }>>(new Map())

  useEffect(() => {
    void stripeKey().then(setKey)
    void listLinks(brandId).then(setLinks)
    void platform()
      .sql.select<{ id: number; channel: string | null; title: string | null }>('SELECT id, channel, title FROM drafts WHERE brand_id = ?', [brandId])
      .then((rows) => setPosts(new Map(rows.map((r) => [Number(r.id), r]))))
  }, [brandId])

  const pick = async (picked: File) => {
    setProblem(null)
    const data = readOrdersFile(await picked.text())
    if (!data.headers.length || !data.rows.length) {
      setFile(null)
      setProblem(`No rows in ${picked.name}. Save it as a CSV with headers.`)
      return
    }
    const saved = await savedMapping(brandId, headerKey(data.headers))
    setMapping(saved ?? guessMapping(data.headers))
    setFile({ name: picked.name, data })
  }

  const read = useMemo(() => (file && mapping.amount ? salesFromRows(file.data.rows, mapping) : null), [file, mapping])
  const preview = useMemo(
    () =>
      (read?.sales ?? []).slice(0, 6).map((sale) => ({
        sale,
        match: matchSale(sale, links, new Set(posts.keys())),
      })),
    [read, links, posts],
  )
  const options = [{ value: '', label: 'Not in this file' }, ...(file?.data.headers ?? []).map((h) => ({ value: h, label: h }))]

  const seal = file && read && (
    <Button
      variant="primary"
      size="big"
      disabled={!read.sales.length}
      onClick={async () => {
        await saveMapping(brandId, headerKey(file.data.headers), mapping)
        onFile(file.name, read.sales)
      }}
    >
      {`Bring in ${read.sales.length} sales`}
    </Button>
  )

  return (
    <Page
      title="Bring in sales"
      actions={
        <>
          <Button onClick={onBack} kbd="Esc">
            Back
          </Button>
          {seal}
        </>
      }
    >
      <div className="ledger-page">
        <Plate icon={FileCsv} code="Orders file" right={file && `${file.name} · ${file.data.rows.length} rows`}>
          <input
            ref={input}
            type="file"
            accept=".csv,.tsv,.txt,text/csv"
            hidden
            data-testid="orders-file"
            onChange={(event) => {
              const picked = event.target.files?.[0]
              if (picked) void pick(picked)
              event.target.value = ''
            }}
          />
          <div className="ledger-row">
            <Button variant={file ? 'quiet' : 'primary'} onClick={() => input.current?.click()}>
              {file ? 'Pick another file' : 'Pick a file'}
            </Button>
          </div>
          {problem && <ErrorNote title="Lore can't read that file" text={problem} />}
          {file && (
            <>
              <div className="ledger-map">
                {FIELDS.map((field) => (
                  <Select key={field} label={FIELD_LABELS[field]} value={mapping[field] ?? ''} options={options} onChange={(value) => setMapping((m) => ({ ...m, [field]: value || undefined }))} />
                ))}
              </div>
              {!mapping.amount && <ErrorNote title="Pick the amount" text="Which column is the money paid?" />}
              {read && (
                <>
                  <Table
                    columns={[
                      {
                        key: 'day',
                        label: 'Date',
                        width: 120,
                        render: (r) => dayOf(r.sale.at),
                      },
                      {
                        key: 'email',
                        label: 'Email',
                        render: (r) => r.sale.email ?? '',
                      },
                      {
                        key: 'post',
                        label: 'Goes to',
                        render: (r) => (r.match.draftId === null ? <span className="ledger-untraced">Can't trace</span> : postLabel(posts.get(r.match.draftId))),
                      },
                      {
                        key: 'amount',
                        label: 'Amount',
                        align: 'right',
                        width: 140,
                        render: (r) => money(r.sale.amount, r.sale.currency),
                      },
                    ]}
                    rows={preview}
                    rowKey={(r) => r.sale.externalId}
                  />
                  {read.skipped > 0 && <Note>{`${read.skipped} ${read.skipped === 1 ? 'row' : 'rows'} left out (refunded, unpaid or no amount)`}</Note>}
                </>
              )}
            </>
          )}
        </Plate>
        <Plate icon={Lightning} code="Stripe" right={key ? `Key ending ${key.slice(-4)}` : 'No key'}>
          {key ? (
            <>
              <Note>To tie a sale to a post, add ?client_reference_id=draft-12 to its Payment Link.</Note>
              <div className="ledger-row">
                <Button onClick={() => onStripe(key)}>Bring in from Stripe</Button>
              </div>
            </>
          ) : (
            <>
              <div className="ledger-row">
                <Button onClick={() => go('settings')}>Open Settings</Button>
              </div>
            </>
          )}
        </Plate>
      </div>
    </Page>
  )
}

function AskPage({ brandId, onBack }: { brandId: number; onBack: () => void }) {
  useEsc(onBack)
  const [question, setQuestion] = useState('')
  const [asking, setAsking] = useState<number | null>(null)
  const [answer, setAnswer] = useState<Answer | null>(null)
  const [customers, setCustomers] = useState<Customer[]>([])
  useEffect(() => {
    void moneyPerCustomer(brandId, 10).then(setCustomers)
  }, [brandId])

  const ask = async () => {
    setAsking(Date.now())
    setAnswer(null)
    try {
      setAnswer(await askMoney(brandId, question.trim()))
    } catch (error) {
      setAnswer({ ok: false, why: message(error), sql: null, receiptId: null })
    }
    setAsking(null)
  }

  return (
    <Page
      title="Ask about your money"
      actions={
        <Button onClick={onBack} kbd="Esc">
          Back
        </Button>
      }
    >
      <div className="ledger-page">
        <Ask value={question} onChange={setQuestion} onSubmit={() => void ask()} placeholder="Which channel made the most this month?" button="Ask" disabled={asking !== null} autoFocus />
        {asking !== null && <Working text="Asking" startedAt={asking} />}
        {answer && <AnswerView answer={answer} />}
        {!answer && asking === null && customers.length > 0 && (
          <Plate>
            <Table
              columns={[
                { key: 'email', label: 'Customer', render: (c) => c.email },
                {
                  key: 'last',
                  label: 'Last bought',
                  width: 160,
                  render: (c) => dayOf(c.last),
                },
                {
                  key: 'orders',
                  label: 'Orders',
                  align: 'right',
                  width: 100,
                  render: (c) => c.orders,
                },
                {
                  key: 'total',
                  label: 'Paid in all',
                  align: 'right',
                  width: 160,
                  render: (c) => money(c.total, c.currency),
                },
              ]}
              rows={customers}
              rowKey={(c) => `${c.email}-${c.currency}`}
            />
          </Plate>
        )}
      </div>
    </Page>
  )
}

function cellText(column: string, value: unknown, isMoney: boolean, currency = 'usd'): string {
  if (value === null || value === undefined) return '–'
  if (typeof value === 'number') return isMoney ? money(Math.round(value * 100) / 100, currency) : value.toLocaleString('en-US')
  if (column === 'channel') return channelName(String(value))
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(value)) return dayOf(value)
  return String(value)
}

const columnName = (column: string) => column.replace(/_/g, ' ')

function HowLoreGotIt({ sql }: { sql: string }) {
  return (
    <details className="ledger-how">
      <summary>How Lore got it</summary>
      <pre className="ledger-sql">{sql}</pre>
    </details>
  )
}

function AnswerView({ answer }: { answer: Answer }) {
  if (!answer.ok)
    return (
      <Plate>
        <p className="ledger-sentence ledger-untraced">Can't trace</p>
        <Note>{answer.why}</Note>
        {answer.sql && <HowLoreGotIt sql={answer.sql} />}
      </Plate>
    )
  const isMoney = answer.unit === 'dollars'
  const [main, ...rest] = answer.columns
  const single = answer.rows.length === 1
  const row = answer.rows[0]
  return (
    <Plate>
      <p className="ledger-sentence">{answer.says}</p>
      {single ? (
        <>
          <span className="ledger-figure">{cellText(main, row[main], isMoney, typeof row.currency === 'string' ? row.currency : 'usd')}</span>
          {rest.length > 0 && <Meta items={rest.map((column) => [columnName(column), cellText(column, row[column], false)] as [string, string])} />}
        </>
      ) : (
        <>
          <Table
            columns={answer.columns.map((column, i) => ({
              key: column,
              label: columnName(column),
              render: (r: Record<string, unknown>) => cellText(column, r[column], isMoney && i === 0, typeof r.currency === 'string' ? r.currency : 'usd'),
            }))}
            rows={answer.rows}
            rowKey={(r) => answer.rows.indexOf(r)}
          />
        </>
      )}
      <div className="ledger-row">
        <Receipt>{`Receipt ${answer.receiptId}`}</Receipt>
      </div>
      <HowLoreGotIt sql={answer.sql} />
    </Plate>
  )
}

function SalesPage({ brandId, since, post, onBack }: { brandId: number; since: string; post: PostMoney; onBack: () => void }) {
  useEsc(onBack)
  const [sales, setSales] = useState<Sale[] | null>(null)
  useEffect(() => {
    void listSales(brandId, { since, draftId: post.draftId }).then((all) => setSales(all.filter((s) => s.currency === post.currency)))
  }, [brandId, since, post.draftId])
  const untraced = post.draftId === null
  const title = untraced ? `${money(post.amount, post.currency)} we can't trace` : `${money(post.amount, post.currency)} from this post`
  return (
    <Page
      title={title}
      actions={
        <Button onClick={onBack} kbd="Esc">
          Back
        </Button>
      }
    >
      <div className="ledger-page">
        <Plate>
          {untraced ? (
            <Note>Add a Tracked link to each post to trace these.</Note>
          ) : (
            <>
              <p className="ledger-quote">{shortText(post.text, 240)}</p>
              <Note>{`${channelName(post.channel)}${post.speaker ? ` · ${post.speaker}` : ''}`}</Note>
            </>
          )}
          {sales === null ? (
            <Working text="Finding the sales" />
          ) : (
            <Table
              columns={[
                {
                  key: 'day',
                  label: 'Date',
                  width: 120,
                  render: (s) => dayOf(s.at),
                },
                {
                  key: 'id',
                  label: 'Order',
                  width: 120,
                  render: (s) => s.externalId.replace(/^order:/, '').replace(/^row:.*/, ''),
                },
                { key: 'email', label: 'Email', render: (s) => s.email ?? '' },
                {
                  key: 'why',
                  label: 'How Lore knows',
                  render: (s) => RULES[s.rule],
                },
                {
                  key: 'from',
                  label: 'From',
                  width: 100,
                  render: (s) => (s.source === 'stripe' ? 'Stripe' : 'File'),
                },
                {
                  key: 'amount',
                  label: 'Amount',
                  align: 'right',
                  width: 140,
                  render: (s) => money(s.amount, s.currency),
                },
              ]}
              rows={sales}
              rowKey={(s) => s.id}
            />
          )}
        </Plate>
      </div>
    </Page>
  )
}
