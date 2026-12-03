import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { ClockCounterClockwise, EnvelopeSimple, Lightbulb, PaperPlaneTilt, Tray, UsersThree } from '@phosphor-icons/react'
import type { ScreenProps } from '../types'
import { useBrand, type Brand } from '../../core/brands'
import { decide, editDraft, listDrafts, reopenDraft, type Draft } from '../../core/drafts'
import type { Receipt } from '../../core/receipts'
import { platform } from '../../platform'
import { Ask, Button, Dock, Empty, ErrorNote, Field, Helper, Helpers, Note, Page, Plate, Receipt as ReceiptPill, Scene, Table, Tag, TextArea, Working } from '../../ui'
import { keyIntent, startInbox, step, type Decision, type Inbox, type InboxAction } from './inbox'
import { applyReviewReply, exportReview, weekForReview } from './review'
import { REWRITES, rewriteDraft, type RewriteKind } from './rewrite'
import { receiptChain } from './why'
import { channelName, payloadText, receiptIdOf, speakerLine, whenLine, whyOf } from './words'
import './check.css'

type Mode =
  | { kind: 'judge' }
  | { kind: 'why-not'; reason: string }
  | { kind: 'edit'; text: string }
  | { kind: 'fix-why'; text: string; reason: string }
  | { kind: 'working'; text: string; startedAt: number }
  | { kind: 'error'; headline: string; detail: string; retry?: () => void }

type Load = 'loading' | 'ready' | 'failed'

interface Change {
  id: number
  before: string
  after: string
  reason: string | null
}

const READY_REASONS = ['Too long', 'Sounds like an ad', 'Not true', 'Wrong tone'] as const

async function waitingDrafts(brandId: number | null): Promise<Draft[]> {
  const drafts = await listDrafts({ status: 'waiting', ...(brandId !== null ? { brandId } : {}) })
  return drafts.reverse()
}

async function approvedToday(brandId: number | null): Promise<number> {
  const start = new Date()
  start.setHours(0, 0, 0, 0)
  const rows = await platform().sql.select<{ n: number }>(
    `SELECT COUNT(*) AS n FROM drafts WHERE status IN ('approved', 'scheduled', 'sent') AND decided_at >= ? ${brandId !== null ? 'AND brand_id = ?' : ''}`,
    brandId !== null ? [start.toISOString(), brandId] : [start.toISOString()],
  )
  return Number(rows[0]?.n ?? 0)
}

const message = (error: unknown) => (error instanceof Error ? error.message : String(error))

function textSize(text: string): 'short' | 'mid' | 'long' {
  return text.length < 150 ? 'short' : text.length < 420 ? 'mid' : 'long'
}

function useFileUrl(path: string | null): string | null {
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    if (!path) return setUrl(null)
    if (/^(https?:|blob:|data:video\/)/.test(path)) return setUrl(path)
    let live = true
    void platform()
      .files.url(path)
      .then(
        (next) => live && setUrl(next),
        () => live && setUrl(null),
      )
    return () => {
      live = false
    }
  }, [path])
  return url
}

function PostBody({ draft, editing, change, onEdit }: { draft: Draft; editing: string | null; change: Change | null; onEdit: (text: string) => void }) {
  const video = draft.kind === 'video' ? payloadText(draft.payload, 'videoPath') : null
  const src = useFileUrl(video)
  const headline = draft.kind === 'ad' ? (draft.title ?? payloadText(draft.payload, 'headline')) : draft.kind === 'email' ? draft.title : null
  const body = change?.after ?? draft.body
  return (
    <div className="check-body" data-video={src ? true : undefined}>
      {src && <video className="check-video" src={src} controls muted loop playsInline autoPlay />}
      {editing !== null ? (
        <textarea
          className="check-edit"
          aria-label="Fix the text"
          value={editing}
          autoFocus
          onFocus={(event) => event.currentTarget.setSelectionRange(event.currentTarget.value.length, event.currentTarget.value.length)}
          onChange={(event) => onEdit(event.target.value)}
        />
      ) : (
        <div className="check-copy">
          {headline && draft.kind === 'email' && (
            <p className="check-subject">
              <span className="check-mark">Subject</span>
              {headline}
            </p>
          )}
          {headline && draft.kind === 'ad' && <p className="check-headline">{headline}</p>}
          <p className="check-text" data-size={textSize(body)}>
            {body}
          </p>
          {change && (
            <div className="check-before">
              <s>{change.before}</s>
            </div>
          )}
          {change?.reason && <p className="check-reason">{change.reason}</p>}
        </div>
      )}
    </div>
  )
}

export default function CheckScreen({ go }: ScreenProps) {
  const { brand, brands } = useBrand()
  const [allBrands, setAllBrands] = useState(false)
  const scopeId = allBrands ? null : (brand?.id ?? null)
  const [drafts, setDrafts] = useState<Map<number, Draft>>(new Map())
  const [inbox, setInbox] = useState<Inbox>(() => startInbox([]))
  const inboxRef = useRef(inbox)
  const [load, setLoad] = useState<Load>('loading')
  const [loadError, setLoadError] = useState('')
  const [mode, setMode] = useState<Mode>({ kind: 'judge' })
  const [page, setPage] = useState<'client' | 'why' | null>(null)
  const [today, setToday] = useState(0)
  const [change, setChange] = useState<Change | null>(null)
  const [stamp, setStamp] = useState<{ id: number; verdict: Decision['verdict'] } | null>(null)

  const refresh = useCallback(async () => {
    setLoad('loading')
    try {
      const [list, count] = await Promise.all([waitingDrafts(scopeId), approvedToday(scopeId)])
      setDrafts((old) => new Map([...old, ...list.map((d) => [d.id, d] as const)]))
      const next = step(inboxRef.current, { type: 'load', ids: list.map((d) => d.id) }).inbox
      inboxRef.current = next
      setInbox(next)
      setToday(count)
      setLoad('ready')
    } catch (error) {
      setLoadError(message(error))
      setLoad('failed')
    }
  }, [scopeId])

  useEffect(() => {
    void refresh()
  }, [refresh])

  const queue = useRef<Promise<void>>(Promise.resolve())
  const later = (job: () => Promise<void>) => {
    queue.current = queue.current.then(job)
  }

  const save = async (done: Decision) => {
    try {
      await decide(done.id, done.verdict, done.reason)
      setToday(await approvedToday(scopeId))
    } catch (error) {
      act.current({ type: 'forget', id: done.id })
      setMode({ kind: 'error', headline: 'Could not save. The post is back', detail: message(error) })
      await refresh()
    }
  }

  const reopen = async (done: Decision) => {
    try {
      await reopenDraft(done.id)
      setToday(await approvedToday(scopeId))
    } catch (error) {
      setMode({ kind: 'error', headline: 'Too late to undo that one', detail: message(error) })
      await refresh()
    }
  }

  const act = useRef((_action: InboxAction) => {})
  act.current = (action: InboxAction) => {
    const result = step(inboxRef.current, action)
    inboxRef.current = result.inbox
    setInbox(result.inbox)
    const { save: decided, reopen: undone } = result
    if (decided) setStamp({ id: decided.id, verdict: decided.verdict })
    if (decided) later(() => save(decided))
    if (undone) later(() => reopen(undone))
  }

  const current = drafts.get(inbox.ids[inbox.at] ?? -1) ?? null
  const items = inbox.ids.map((id) => drafts.get(id)).filter((d): d is Draft => Boolean(d))
  const currentId = current?.id

  useEffect(() => {
    setChange((shown) => (shown && shown.id !== currentId ? null : shown))
  }, [currentId])

  const say = useCallback(
    (verdict: 'approved' | 'rejected', reason?: string) => {
      setMode({ kind: 'judge' })
      act.current({ type: 'decide', verdict, reason })
    },
    [],
  )

  const startEdit = useCallback(() => {
    if (current) setMode({ kind: 'edit', text: current.body })
  }, [current])

  const saveEdit = useCallback(
    async (text: string) => {
      if (!current) return
      const draft = current
      if (!text.trim() || text === draft.body) return setMode({ kind: 'judge' })
      setMode({ kind: 'fix-why', text, reason: '' })
    },
    [current],
  )

  const saveFix = useCallback(
    async (text: string, reason?: string) => {
      if (!current) return
      const draft = current
      const why = reason?.trim() || null
      setMode({ kind: 'working', text: 'Saving your fix', startedAt: Date.now() })
      try {
        await editDraft(draft.id, text, why ?? undefined)
        setDrafts((all) => new Map(all).set(draft.id, { ...draft, body: text }))
        setChange({ id: draft.id, before: draft.body, after: text, reason: why })
        setMode({ kind: 'judge' })
      } catch (error) {
        setMode({ kind: 'error', headline: 'Could not save your fix', detail: message(error), retry: () => setMode({ kind: 'fix-why', text, reason: why ?? '' }) })
      }
    },
    [current],
  )

  const rewrite = useCallback(
    async (how: RewriteKind) => {
      if (!current) return
      const draft = current
      setMode({ kind: 'working', text: REWRITES[how].working, startedAt: Date.now() })
      try {
        const { draft: next } = await rewriteDraft(draft.id, how)
        setDrafts((all) => new Map(all).set(draft.id, next))
        setChange({ id: draft.id, before: draft.body, after: next.body, reason: REWRITES[how].asked })
        setMode({ kind: 'judge' })
      } catch (error) {
        setMode({ kind: 'error', headline: 'Could not rewrite it', detail: message(error), retry: () => void rewrite(how) })
      }
    },
    [current],
  )

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (page) setPage(null)
        else if (mode.kind === 'fix-why') setMode({ kind: 'edit', text: mode.text })
        else if (mode.kind === 'why-not' || mode.kind === 'edit' || mode.kind === 'error') setMode({ kind: 'judge' })
        else return
        event.preventDefault()
        return
      }
      if (!page && (mode.kind === 'why-not' || mode.kind === 'fix-why')) {
        if (mode.reason || !/^[1-4]$/.test(event.key) || event.metaKey || event.ctrlKey || event.altKey) return
        event.preventDefault()
        const pick = READY_REASONS[Number(event.key) - 1]
        if (mode.kind === 'why-not') say('rejected', pick)
        else void saveFix(mode.text, pick)
        return
      }
      if (page || mode.kind !== 'judge' || load !== 'ready') return
      if ((event.target as HTMLElement).closest('input, textarea, select')) return
      const intent = keyIntent(event)
      if (!intent) return
      event.preventDefault()
      if (intent.type === 'no') {
        if (current) setMode({ kind: 'why-not', reason: '' })
      } else if (intent.type === 'edit') startEdit()
      else act.current(intent)
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [page, mode, load, current, startEdit, say, saveFix])

  const brandName = (id: number) => brands.find((b) => b.id === id)?.name ?? 'Lore'
  const lastDone = inbox.done[inbox.done.length - 1]
  const undoButton = lastDone && (
    <Button size="big" kbd="U" disabled={mode.kind === 'working'} onClick={() => act.current({ type: 'undo' })}>
      Undo
    </Button>
  )
  const scope = brands.length > 1 ? { all: allBrands, label: allBrands ? `Only ${brand?.name ?? 'this brand'}` : 'All brands', flip: () => setAllBrands(!allBrands) } : null

  if (page === 'client' && brand) return <ClientPage brand={brand} onBack={() => setPage(null)} onApplied={refresh} />
  if (page === 'why' && current) return <WhyPage draft={current} scope={scope} onBack={() => setPage(null)} />

  if (load !== 'ready' && !items.length)
    return (
      <Scene
        dock={
          <Dock
            side={load === 'loading' ? <Working text="Looking" /> : <ErrorNote text={loadError} />}
            headline={load === 'loading' ? 'Finding your posts' : 'Could not find your posts'}
          >
            <Button variant="primary" size="big" disabled={load === 'loading'} onClick={() => void refresh()}>
              {load === 'loading' ? 'Yes, it can go' : 'Try again'}
            </Button>
          </Dock>
        }
      />
    )

  if (!current)
    return (
      <Scene dock={mode.kind === 'error' && <Dock side={<ErrorNote text={mode.detail} />} headline={mode.headline} />}>
        <Empty
          title="All checked"
          text={today ? `You said yes to ${today} today.` : undefined}
          action={
            <div className="check-empty-actions">
              <Button variant="primary" size="big" onClick={() => go('send')}>
                See the calendar
              </Button>
              {undoButton}
              {scope && (
                <Helpers>
                  <Helper onClick={scope.flip}>{scope.label}</Helper>
                </Helpers>
              )}
            </div>
          }
        />
      </Scene>
    )

  const busy = mode.kind === 'working'
  const editing = mode.kind === 'edit' ? mode.text : null
  const shown = mode.kind === 'fix-why' ? { id: current.id, before: current.body, after: mode.text, reason: null } : change

  let dock: ReactNode
  if (mode.kind === 'why-not')
    dock = (
      <ReasonDock
        headline="Why not?"
        reason={mode.reason}
        button="Say no"
        onReason={(reason) => setMode({ kind: 'why-not', reason })}
        onPick={(reason) => say('rejected', reason)}
        onSkip={() => say('rejected')}
        onBack={() => setMode({ kind: 'judge' })}
      />
    )
  else if (mode.kind === 'fix-why') {
    const text = mode.text
    dock = (
      <ReasonDock
        headline="Why the change?"
        reason={mode.reason}
        button="Save"
        onReason={(reason) => setMode({ kind: 'fix-why', text, reason })}
        onPick={(reason) => void saveFix(text, reason)}
        onSkip={() => void saveFix(text)}
        onBack={() => setMode({ kind: 'edit', text })}
      />
    )
  }
  else if (mode.kind === 'edit')
    dock = (
      <Dock
        side={
          <Helpers>
            <Helper note="Esc" onClick={() => setMode({ kind: 'judge' })}>
              Cancel
            </Helper>
          </Helpers>
        }
        headline="Fix it, then save"
      >
        <Button variant="primary" size="big" kbd="⌘↵" onClick={() => void saveEdit(mode.text)}>
          Save
        </Button>
      </Dock>
    )
  else if (mode.kind === 'error')
    dock = (
      <Dock side={<ErrorNote text={mode.detail} />} headline={mode.headline}>
        {mode.retry ? (
          <>
            <Button size="big" onClick={() => setMode({ kind: 'judge' })}>
              Back
            </Button>
            <Button variant="primary" size="big" onClick={mode.retry}>
              Try again
            </Button>
          </>
        ) : (
          <Button variant="primary" size="big" kbd="Esc" onClick={() => setMode({ kind: 'judge' })}>
            Go on
          </Button>
        )}
      </Dock>
    )
  else
    dock = (
      <Dock
        side={
          busy ? (
            <Working text={mode.text} startedAt={mode.startedAt} />
          ) : (
            <Helpers>
              {(Object.keys(REWRITES) as RewriteKind[]).map((how) => (
                  <Helper key={how} onClick={() => void rewrite(how)}>
                    {REWRITES[how].label}
                  </Helper>
                ))}
              <Helper note="E" onClick={startEdit}>
                Fix it myself
              </Helper>
            </Helpers>
          )
        }
        headline={busy ? mode.text : 'Can this one go out?'}
      >
        {undoButton}
        <Button size="big" kbd="X" disabled={busy} onClick={() => setMode({ kind: 'why-not', reason: '' })}>
          No
        </Button>
        <Button variant="primary" size="big" kbd="⌘↵" disabled={busy} onClick={() => say('approved')}>
          Yes, it can go
        </Button>
      </Dock>
    )

  const at = inbox.at
  const receiptId = receiptIdOf(current)
  const where = [
    channelName(current.channel),
    `${at + 1} of ${inbox.ids.length}`,
    allBrands ? brandName(current.brandId) : null,
    current.speaker ? speakerLine(current.speaker, brandName(current.brandId)) : null,
    whenLine(current.scheduledFor),
    current.criticScore !== null ? `Grade ${current.criticScore.toFixed(1)}` : null,
  ]
  const move = (by: number) => mode.kind === 'judge' && act.current({ type: 'move', by })

  return (
    <Scene dock={dock}>
      <div
        className="check-stage"
        onKeyDownCapture={(event) => {
          if (editing === null) return
          if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
            event.preventDefault()
            void saveEdit(editing)
          }
        }}
      >
        <Plate className="check-plate">
          <PostBody key={current.id} draft={current} editing={editing} change={shown?.id === current.id ? shown : null} onEdit={(text) => setMode({ kind: 'edit', text })} />
          <footer className="check-line check-foot">
            <span className="check-why">
              <button type="button" className="check-why-open" title="Why this post" onClick={() => setPage('why')}>
                <Lightbulb size={16} weight="light" aria-hidden />
                {whyOf(current)}
              </button>
              {receiptId !== null && <ReceiptPill onClick={() => setPage('why')}>Receipt {receiptId}</ReceiptPill>}
            </span>
            <span className="check-where">{where.filter(Boolean).join(' · ')}</span>
            {brand && (
              <button type="button" className="check-step" onClick={() => setPage('client')}>
                <PaperPlaneTilt size={15} weight="light" aria-hidden />
                Send to a client
              </button>
            )}
            <span className="check-steps">
              <button type="button" className="check-step" disabled={at === 0 || mode.kind !== 'judge'} onClick={() => move(-1)}>
                Previous <span className="check-key">K</span>
              </button>
              <button type="button" className="check-step" disabled={at >= inbox.ids.length - 1 || mode.kind !== 'judge'} onClick={() => move(1)}>
                Next <span className="check-key">J</span>
              </button>
            </span>
          </footer>
          {stamp && (
            <span key={stamp.id} className="check-stamp" data-verdict={stamp.verdict} aria-hidden onAnimationEnd={() => setStamp((now) => (now?.id === stamp.id ? null : now))}>
              <span className="check-stamp-dot" />
              {stamp.verdict === 'approved' ? 'Yes' : 'No'}
            </span>
          )}
        </Plate>
      </div>
    </Scene>
  )
}

function ReasonDock({
  headline,
  reason,
  button,
  onReason,
  onPick,
  onSkip,
  onBack,
}: {
  headline: string
  reason: string
  button: string
  onReason: (reason: string) => void
  onPick: (reason: string) => void
  onSkip: () => void
  onBack: () => void
}) {
  return (
    <Dock
      side={
        <Helpers>
          <Helper onClick={onSkip}>Skip</Helper>
          <Helper note="Esc" onClick={onBack}>
            Back
          </Helper>
        </Helpers>
      }
      headline={headline}
    >
      <div className="check-reasons">
        {READY_REASONS.map((ready, i) => (
          <Button key={ready} kbd={String(i + 1)} onClick={() => onPick(ready)}>
            {ready}
          </Button>
        ))}
      </div>
      <Ask value={reason} onChange={onReason} onSubmit={() => onPick(reason)} placeholder="Or type a reason" button={button} autoFocus />
    </Dock>
  )
}

const EMAIL = /^[^\s@<>"']+@[^\s@<>"']+\.[^\s@<>"']+$/

function ClientPage({ brand, onBack, onApplied }: { brand: Brand; onBack: () => void; onApplied: () => Promise<void> }) {
  const [count, setCount] = useState<number | null>(null)
  const [email, setEmail] = useState('')
  const [client, setClient] = useState('')
  const [made, setMade] = useState<{ path: string; count: number } | null>(null)
  const [reply, setReply] = useState('')
  const [applied, setApplied] = useState<string | null>(null)
  const [error, setError] = useState<{ where: 'make' | 'apply'; text: string } | null>(null)
  const [busy, setBusy] = useState<'make' | 'apply' | null>(null)

  useEffect(() => {
    void weekForReview(brand.id).then((list) => setCount(list.length))
  }, [brand.id, applied])

  const make = async () => {
    setBusy('make')
    setError(null)
    try {
      setMade(await exportReview(brand, email.trim(), client.trim() || undefined))
    } catch (e) {
      setError({ where: 'make', text: message(e) })
    }
    setBusy(null)
  }

  const apply = async () => {
    setBusy('apply')
    setError(null)
    try {
      const result = await applyReviewReply(brand.id, reply)
      const parts = [
        result.approved.length ? `said yes to ${result.approved.length}` : '',
        result.changed.length ? `asked to change ${result.changed.length}` : '',
        result.skipped.length ? `${result.skipped.length} already checked` : '',
      ].filter(Boolean)
      setApplied(parts.length ? `Your client ${parts.join(', ')}.` : 'No answers found. Paste the whole email.')
      if (result.approved.length || result.changed.length) setReply('')
      await onApplied()
    } catch (e) {
      setError({ where: 'apply', text: message(e) })
    }
    setBusy(null)
  }

  return (
    <Page title="Send to a client" actions={<Button onClick={onBack} kbd="Esc">Back</Button>}>
      <div className="check-plates">
        <Plate icon={EnvelopeSimple} code="Client page">
          <Note>
            One offline page with {count === null ? 'the posts' : count === 1 ? 'the 1 post' : `the ${count} posts`} waiting this week. Your client approves each by email.
          </Note>
          <div className="check-fields">
            <Field label="Your email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@team-brain.com" />
            <Field label="Client's name" value={client} onChange={(e) => setClient(e.target.value)} placeholder="Sam" />
          </div>
          <div className="check-actions">
            <Button variant="primary" disabled={!EMAIL.test(email.trim()) || busy !== null || count === 0} onClick={() => void make()}>
              {busy === 'make' ? 'Making it' : 'Make the page'}
            </Button>
            {count === 0 && <span className="ui-small">Nothing waiting</span>}
          </div>
          {made && (
            <div className="check-made">
              <Tag>{made.count === 1 ? '1 post' : `${made.count} posts`}</Tag>
              <div className="check-actions">
                <Button onClick={() => void platform().openUrl(`file://${made.path}`)}>Open it</Button>
                <Button onClick={() => void platform().reveal(made.path)}>Show the file</Button>
              </div>
              <Note>Attach it to an email.</Note>
            </div>
          )}
          {error?.where === 'make' && <ErrorNote title="Could not make the page" text={error.text} />}
        </Plate>
        <Plate icon={Tray} code="Their answers">
          <Note>Paste your client's reply.</Note>
          <TextArea label="Their email" rows={6} value={reply} onChange={(e) => setReply(e.target.value)} placeholder="LORE-12-YES" />
          <div className="check-actions">
            <Button disabled={!reply.trim() || busy !== null} onClick={() => void apply()}>
              {busy === 'apply' ? 'Using them' : 'Use their answers'}
            </Button>
          </div>
          {applied && <Note>{applied}</Note>}
          {error?.where === 'apply' && <ErrorNote title="Could not use those answers" text={error.text} />}
        </Plate>
      </div>
    </Page>
  )
}

function WhyPage({ draft, scope, onBack }: { draft: Draft; scope: { all: boolean; label: string; flip: () => void } | null; onBack: () => void }) {
  const [chain, setChain] = useState<Receipt[] | null>(null)
  useEffect(() => {
    void receiptChain(draft).then(setChain, () => setChain([]))
  }, [draft])
  return (
    <Page title="Why this post" actions={<Button onClick={onBack} kbd="Esc">Back</Button>}>
      <div className="check-plates" data-wide>
        <Plate icon={ClockCounterClockwise} code="What Lore did">
          <p className="check-plate-line">{whyOf(draft)}</p>
          {chain === null ? (
            <Working text="Looking" />
          ) : chain.length ? (
            <Table
              columns={[
                { key: 'at', label: 'When', width: 150, render: (r) => new Date(r.at).toLocaleString('en-GB', { dateStyle: 'short', timeStyle: 'short' }) },
                { key: 'task', label: 'What Lore did', width: 170, render: (r) => r.task.replace(/[-_]/g, ' ') },
                { key: 'out', label: 'What it gave back', render: (r) => <span className="check-out">{r.outputSummary ?? ''}</span> },
                { key: 'ok', label: '', width: 70, render: (r) => (r.ok ? <Tag tone="quiet">Worked</Tag> : <Tag tone="alert">Failed</Tag>) },
              ]}
              rows={chain}
              rowKey={(r) => r.id}
            />
          ) : (
            <Note>No record kept.</Note>
          )}
        </Plate>
        {scope && (
          <Plate icon={UsersThree} code="Whose posts">
            <Note>{scope.all ? 'Every brand' : 'One brand'}</Note>
            <div className="check-actions">
              <Button
                onClick={() => {
                  scope.flip()
                  onBack()
                }}
              >
                {scope.label}
              </Button>
            </div>
          </Plate>
        )}
      </div>
    </Page>
  )
}
