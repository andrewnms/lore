import { useCallback, useEffect, useId, useMemo, useState } from 'react'
import { FileText, ListChecks } from '@phosphor-icons/react'
import type { ScreenProps } from '../types'
import { SLICES } from '../index'
import { useBrand } from '../../core/brands'
import { listReceipts, type Receipt } from '../../core/receipts'
import { Button, Dock, Empty, ErrorNote, Helper, Helpers, Meta, Page, Plate, Scene, Table, Working } from '../../ui'
import {
  channelLabel,
  cost,
  duration,
  excerpt,
  learnedNote,
  learnedPair,
  loadBriefing,
  money,
  receiptChain,
  share,
  todayIndex,
  whenLabel,
  ALERT_SHARE,
  type Briefing, plainTask } from './briefing'
import './briefing.css'

const REFRESH_MS = 20_000
const STRIP = 4
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const taskName = (task: string) => plainTask(task)
const screenName = (slice: string) => SLICES.find((s) => s.id === slice)?.title ?? slice

function useEsc(onEsc: () => void) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      onEsc()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onEsc])
}

export default function TodayScreen({ go }: ScreenProps) {
  const { brand, brands } = useBrand()
  const [all, setAll] = useState(false)
  const [data, setData] = useState<Briefing | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(true)
  const [view, setView] = useState<'today' | 'receipts'>('today')
  const brandId = all ? undefined : brand?.id
  const names = useMemo(() => new Map(brands.map((b) => [b.id, b.name])), [brands])

  const load = useCallback(
    async (quiet = false) => {
      if (!quiet) setBusy(true)
      try {
        setData(await loadBriefing(brandId, new Date()))
        setError(null)
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err))
      } finally {
        setBusy(false)
      }
    },
    [brandId],
  )

  useEffect(() => {
    void load()
    const quietly = () => document.visibilityState === 'visible' && void load(true)
    const timer = setInterval(quietly, REFRESH_MS)
    window.addEventListener('focus', quietly)
    document.addEventListener('visibilitychange', quietly)
    return () => {
      clearInterval(timer)
      window.removeEventListener('focus', quietly)
      document.removeEventListener('visibilitychange', quietly)
    }
  }, [load])

  if (view === 'receipts') return <ReceiptsPage brandId={brandId} onBack={() => setView('today')} />

  const now = new Date()
  const step = data?.step
  const helpers = [
    brands.length > 1 && (
      <Helper key="all" onClick={() => setAll((v) => !v)}>
        {all ? `Only ${brand?.name ?? 'this brand'}` : 'All brands'}
      </Helper>
    ),
    data?.learned && (
      <Helper key="voice" onClick={() => go('lore', 'VOICE.md')}>
        Open the Voice
      </Helper>
    ),
  ].filter(Boolean)

  let side
  let headline
  let button
  if (error) {
    side = <ErrorNote title="Could not read today's list" text={error} />
    headline = 'Lore could not read your posts'
    button = (
      <Button variant="primary" size="big" onClick={() => void load()} disabled={busy}>
        Try again
      </Button>
    )
  } else if (!data || !step) {
    side = <Working text="Looking at today" />
    headline = 'Getting your day ready'
    button = (
      <Button variant="primary" size="big" disabled>
        Check them
      </Button>
    )
  } else {
    side = helpers.length > 0 && <Helpers>{helpers}</Helpers>
    headline = step.headline
    button = (
      <Button variant="primary" size="big" kbd={step.kbd} onClick={() => go(step.go)}>
        {step.button}
      </Button>
    )
  }

  return (
    <Scene
      dock={
        <Dock side={side} headline={headline}>
          {button}
        </Dock>
      }
    >
      {data && (
        <div className="today-plates">
          <LearnedPlate data={data} all={all} names={names} onCheck={() => go('approve')} />
          <MoneyPlate data={data} now={now} onLedger={() => go('ledger')} />
          <TracePlate trace={data.trace} now={now} onAll={() => setView('receipts')} />
        </div>
      )}
    </Scene>
  )
}

function LearnedPlate({ data, all, names, onCheck }: { data: Briefing; all: boolean; names: Map<number, string>; onCheck: () => void }) {
  const learned = all ? null : data.learned
  const pair = learned && learnedPair(learned.newest)
  const shown = data.drafts.slice(0, STRIP)
  const more = data.waiting - shown.length
  const note = learned ? learnedNote(learned.newest) : ''
  return (
    <Plate className="today-plate" icon={FileText} code="Learned">
      {all ? (
        <p className="today-quiet">Pick one brand to see it.</p>
      ) : learned && pair ? (
        <div className="today-diff">
          {pair.struck && (
            <p className="today-diff-row today-diff-struck">
              <span className="today-diff-mark" aria-hidden>
                −
              </span>
              <s>{pair.struck}</s>
            </p>
          )}
          {pair.line && (
            <p className="today-diff-row today-diff-new">
              <span className="today-diff-mark" aria-hidden>
                +
              </span>
              <span>{pair.line}</span>
            </p>
          )}
          {note && <p className="today-diff-note">{note}</p>}
        </div>
      ) : (
        <p className="today-quiet">Nothing learned yet.</p>
      )}
      {shown.length > 0 ? (
        <div className="today-strip">
          <ol className="today-frames">
            {shown.map((draft) => (
              <li key={draft.id}>
                <button type="button" className="today-frame" onClick={onCheck}>
                  <span className="today-frame-text">
                  <span className="today-frame-clip">{excerpt(draft)}</span>
                </span>
                  <span className="today-frame-code">
                    {channelLabel(draft)}
                    {all && names.has(draft.brandId) ? ` · ${names.get(draft.brandId)}` : ''}
                  </span>
                </button>
              </li>
            ))}
          </ol>
          {more > 0 && <Helper onClick={onCheck}>+ {more} more</Helper>}
        </div>
      ) : (
        <p className="today-quiet">{data.step.empty}</p>
      )}
    </Plate>
  )
}

function MoneyPlate({ data, now, onLedger }: { data: Briefing; now: Date; onLedger: () => void }) {
  const { facts, days, channels } = data
  const untraced = facts.untraced
  return (
    <Plate className="today-plate">
      <MoneyChart days={days} today={todayIndex(now)} currency={facts.currency} />
      {facts.made === 0 && (
        <div className="today-nosales">
          <span>No sales yet</span>
          <Helper onClick={onLedger}>Bring in sales</Helper>
        </div>
      )}
      <Meta
        items={[
          ['Posts sent', String(facts.sent)],
          ['Money made', money(facts.made, facts.currency)],
          ["Can't trace", share(untraced), untraced !== null && untraced > ALERT_SHARE ? 'alert' : undefined],
        ]}
      />
      {channels.length > 0 && (
        <Table
          rows={channels}
          rowKey={(row) => row.channel}
          columns={[
            { key: 'channel', label: 'Channel', render: (row) => row.channel },
            { key: 'sales', label: 'Sales', align: 'right', render: (row) => String(row.sales) },
            { key: 'money', label: 'Money', align: 'right', render: (row) => money(row.money, facts.currency) },
          ]}
        />
      )}
    </Plate>
  )
}

const W = 600
const H = 132
const PAD = 8

function MoneyChart({ days, today, currency }: { days: number[]; today: number; currency: string }) {
  const wash = useId()
  const top = Math.max(...days)
  const x = (i: number) => (i / (days.length - 1)) * W
  const y = (v: number) => (top > 0 ? H - PAD - (v / top) * (H - PAD * 2) : H - 1)
  const upTo = days.slice(0, today + 1)
  const line = upTo.map((v, i) => `${x(i)},${y(v)}`).join(' ')
  const last = upTo.length - 1
  return (
    <figure className="today-chart" aria-label={`Money per day this week, up to ${money(top, currency)} on the best day`}>
      {top > 0 && <span className="today-chart-top">{money(top, currency)}</span>}
      <div className="today-chart-area">
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden>
          <defs>
            <linearGradient id={wash} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="var(--accent-glacial)" stopOpacity={0.5} />
              <stop offset="1" stopColor="var(--accent-glacial)" stopOpacity={0.04} />
            </linearGradient>
          </defs>
          <line className="today-chart-base" x1={0} y1={H - 0.5} x2={W} y2={H - 0.5} />
          {top > 0 && last > 0 && <polygon points={`0,${H} ${line} ${x(last)},${H}`} fill={`url(#${wash})`} />}
          {top > 0 && last > 0 && <polyline className="today-chart-line" points={line} />}
        </svg>
        {top > 0 && <span className="today-chart-dot" style={{ left: `${(x(last) / W) * 100}%`, top: `${(y(upTo[last]) / H) * 100}%` }} />}
      </div>
      <figcaption className="today-chart-days">
        {WEEKDAYS.map((day, i) => (
          <span key={day} data-today={i === today || undefined}>
            {day}
          </span>
        ))}
      </figcaption>
    </figure>
  )
}

function TracePlate({ trace, now, onAll }: { trace: Receipt[]; now: Date; onAll: () => void }) {
  const oldestFirst = [...trace].reverse()
  return (
    <Plate className="today-plate" icon={ListChecks} code="What Lore did">
      {oldestFirst.length === 0 ? (
        <p className="today-quiet">Nothing yet.</p>
      ) : (
        <ol className="today-trace">
          {oldestFirst.map((r, i) => (
            <li key={r.id} data-newest={i === oldestFirst.length - 1 || undefined}>
              <span className="today-trace-ring" aria-hidden />
              <span className="today-trace-task">{taskName(r.task)}</span>
              <span className="today-trace-time">
                {whenLabel(r.at, now).replace(/^Today /, '')}
                {r.ok ? '' : <span className="today-no"> · failed</span>}
              </span>
            </li>
          ))}
        </ol>
      )}
      <Helper onClick={onAll}>See all</Helper>
    </Plate>
  )
}

function ReceiptsPage({ brandId, onBack }: { brandId?: number; onBack: () => void }) {
  const [rows, setRows] = useState<Receipt[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [open, setOpen] = useState<Receipt | null>(null)
  const back = useCallback(() => (open ? setOpen(null) : onBack()), [open, onBack])
  useEsc(back)

  const load = useCallback(() => {
    setError(null)
    listReceipts({ brandId, limit: 100 }).then(setRows, (err: unknown) => setError(err instanceof Error ? err.message : String(err)))
  }, [brandId])
  useEffect(load, [load])

  if (open) return <ReceiptPage receipt={open} onBack={back} />
  const now = new Date()
  return (
    <Page
      title="What Lore did"
      actions={
        <Button onClick={onBack} kbd="Esc">
          Back
        </Button>
      }
    >
      {error && <ErrorNote title="Could not read the list" text={error} action={<Button onClick={load}>Try again</Button>} />}
      {!rows && !error && <Working text="Reading the list" />}
      {rows && rows.length === 0 && <Empty title="Nothing yet" />}
      {rows && rows.length > 0 && (
        <Table
          rows={rows}
          rowKey={(r) => r.id}
          onRowClick={setOpen}
          columns={[
            { key: 'what', label: 'What ran', render: (r) => taskName(r.task) },
            { key: 'where', label: 'Screen', render: (r) => screenName(r.slice) },
            { key: 'when', label: 'When', render: (r) => whenLabel(r.at, now) },
            { key: 'ms', label: 'How long', align: 'right', render: (r) => duration(r.ms) },
            { key: 'cost', label: 'Cost', align: 'right', render: (r) => cost(r.costUsd) },
            { key: 'ok', label: 'Worked', align: 'right', render: (r) => (r.ok ? 'Yes' : <span className="today-no">No</span>) },
          ]}
        />
      )}
    </Page>
  )
}

function ReceiptPage({ receipt, onBack }: { receipt: Receipt; onBack: () => void }) {
  const [chain, setChain] = useState<Receipt[]>([receipt])
  useEffect(() => {
    receiptChain(receipt.id).then(setChain, () => setChain([receipt]))
  }, [receipt])
  const now = new Date()
  return (
    <Page
      title={taskName(receipt.task)}
      actions={
        <Button onClick={onBack} kbd="Esc">
          Back
        </Button>
      }
    >
      <Meta
        items={[
          ['Screen', screenName(receipt.slice)],
          ['When', whenLabel(receipt.at, now)],
          ['How long', duration(receipt.ms)],
          ['Cost', cost(receipt.costUsd)],
          ['Worked', receipt.ok ? 'Yes' : 'No', receipt.ok ? undefined : 'alert'],
        ]}
      />
      <section className="today-block">
        <h3 className="today-label">In</h3>
        <pre className="today-text">{receipt.inputSummary || 'Nothing was saved.'}</pre>
      </section>
      <section className="today-block">
        <h3 className="today-label">Out</h3>
        <pre className="today-text">{receipt.outputSummary || 'Nothing was saved.'}</pre>
      </section>
      <section className="today-block">
        <h3 className="today-label">Started by</h3>
        {chain.length < 2 ? (
          <p className="today-lead">A person</p>
        ) : (
          <ol className="today-chain">
            {chain.slice(1).map((r) => (
              <li key={r.id}>
                {taskName(r.task)} on {screenName(r.slice)}, {whenLabel(r.at, now)}
                {r.ok ? '' : ', failed'}
              </li>
            ))}
          </ol>
        )}
      </section>
    </Page>
  )
}
