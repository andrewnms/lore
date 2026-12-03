import { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowsClockwise, Receipt as ReceiptIcon } from '@phosphor-icons/react'
import type { ScreenProps } from '../types'
import { useBrand } from '../../core/brands'
import { getReceipt, type Receipt } from '../../core/receipts'
import { platform } from '../../platform'
import { Ask, Button, Chip, Dock, Empty, ErrorNote, Helper, Helpers, Page, Plate, Row, Rows, Scene, Table, Tag, Working } from '../../ui'
import { claudeCodeCommand, cursorConfig, installTools, listRuns, loadJobs, runJob, type Finding, type Job, type JobDraft, type Run } from './jobs'
import './playbooks.css'

type Phase =
  | { kind: 'pick' }
  | { kind: 'ask'; at: number; inputs: Record<string, string> }
  | { kind: 'working'; startedAt: number }
  | { kind: 'error'; message: string; inputs: Record<string, string> }

type Panel = { type: 'found'; item: Finding } | { type: 'draft'; item: JobDraft }

const CHANNELS: Record<string, string> = { x: 'X', linkedin: 'LinkedIn', instagram: 'Instagram', threads: 'Threads', email: 'Email', website: 'Website', tiktok: 'TikTok', youtube: 'YouTube', reddit: 'Reddit', substack: 'Substack' }
const channelName = (channel: string) => CHANNELS[channel] ?? channel
const host = (url: string | null) => (url ? url.replace(/^https?:\/\/(www\.)?/, '').split('/')[0] : '')
const firstLine = (text: string) => {
  const line = text.split('\n').find((part) => part.trim()) ?? text
  return line.length > 150 ? `${line.slice(0, 149)}…` : line
}
const seconds = (ms: number | null) => (ms == null ? '–' : `${Math.round(ms / 1000)} s`)
const dollars = (cost: number | null) => (cost == null ? '–' : `$${cost.toFixed(cost < 0.1 ? 3 : 2)}`)
const when = (iso: string) => new Date(iso).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })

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

function useCopy() {
  const [copied, setCopied] = useState<{ what: string; note: string } | null>(null)
  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(null), 6000)
    return () => clearTimeout(timer)
  }, [copied])
  const copy = async (what: 'claude' | 'cursor') => {
    try {
      const node = await platform().which('node')
      if (!node) return setCopied({ what, note: 'Needs Node (nodejs.org)' })
      const { script, dataDir } = await installTools()
      await platform().copy(what === 'claude' ? claudeCodeCommand(node, script, dataDir) : cursorConfig(node, script, dataDir))
      setCopied({ what, note: what === 'claude' ? 'Copied, paste in Terminal' : 'Copied, paste in ~/.cursor/mcp.json' })
    } catch {
      setCopied({ what, note: "Couldn't copy" })
    }
  }
  const note = (what: string) => (copied?.what === what ? copied.note : undefined)
  return { copy, note }
}

export default function JobsScreen({ go }: ScreenProps) {
  const { ready, brand } = useBrand()
  const [jobs, setJobs] = useState<Job[] | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [picked, setPicked] = useState<string | null>(null)
  const [phase, setPhase] = useState<Phase>({ kind: 'pick' })
  const [answer, setAnswer] = useState('')
  const [result, setResult] = useState<Run | null>(null)
  const [view, setView] = useState<'jobs' | 'runs'>('jobs')
  const { copy, note } = useCopy()
  const running = useRef<AbortController | null>(null)
  useEffect(() => () => running.current?.abort(), [])

  const load = useCallback(() => {
    setLoadError(null)
    loadJobs().then(
      (next) => {
        setJobs(next)
        setPicked((current) => current ?? next[0]?.name ?? null)
      },
      (error: unknown) => setLoadError(error instanceof Error ? error.message : String(error)),
    )
  }, [])
  useEffect(load, [load])

  const job = jobs?.find((j) => j.name === picked) ?? null
  const busy = phase.kind === 'working'

  const run = async (inputs: Record<string, string>) => {
    if (!brand || !job) return
    setPhase({ kind: 'working', startedAt: Date.now() })
    const stop = new AbortController()
    running.current = stop
    try {
      const done = await runJob(brand, job, inputs, stop.signal)
      if (!done || stop.signal.aborted) return
      if (done.ok) {
        setResult(done)
        setPhase({ kind: 'pick' })
      } else setPhase({ kind: 'error', message: done.error ?? 'The job gave nothing back', inputs })
    } catch (error) {
      if (!stop.signal.aborted) setPhase({ kind: 'error', message: error instanceof Error ? error.message : String(error), inputs })
    } finally {
      if (running.current === stop) running.current = null
    }
  }

  const stopJob = () => {
    running.current?.abort()
    setPhase({ kind: 'pick' })
  }

  const start = () => {
    if (!job) return
    if (job.asks.length) {
      setAnswer('')
      setPhase({ kind: 'ask', at: 0, inputs: {} })
    } else void run({})
  }

  const submitAnswer = () => {
    if (!job || phase.kind !== 'ask') return
    const inputs = { ...phase.inputs, [job.asks[phase.at].key]: answer.trim() }
    setAnswer('')
    if (phase.at + 1 < job.asks.length) setPhase({ kind: 'ask', at: phase.at + 1, inputs })
    else void run(inputs)
  }

  const pick = (name: string) => {
    if (busy) return
    setPicked(name)
    setPhase({ kind: 'pick' })
  }

  if (view === 'runs' && brand)
    return (
      <RunsPage
        brandId={brand.id}
        onBack={() => setView('jobs')}
        onOpen={(opened) => {
          setResult(opened)
          setView('jobs')
        }}
      />
    )

  if (result) return <ResultScene run={result} go={go} onBack={() => setResult(null)} onAgain={() => setResult(null)} onRuns={() => setView('runs')} />

  const connect = (
    <>
      <Helper note={note('claude')} onClick={() => void copy('claude')}>
        Connect Claude Code
      </Helper>
      <Helper note={note('cursor')} onClick={() => void copy('cursor')}>
        Connect Cursor
      </Helper>
    </>
  )

  if (ready && !brand)
    return (
      <Scene
        dock={
          <Dock side={<Helpers>{connect}</Helpers>} headline="Add your brand first">
            <Button variant="primary" size="big" onClick={() => go('drop')}>
              Add a brand
            </Button>
          </Dock>
        }
      >
        <Empty title="No brand yet" />
      </Scene>
    )

  let side = (
    <Helpers>
      {connect}
      <Helper onClick={() => setView('runs')}>Last jobs</Helper>
    </Helpers>
  )
  let headline = 'What should Lore do next?'
  let action = (
    <Button variant="primary" size="big" disabled={!job || !brand} onClick={start}>
      Do it
    </Button>
  )

  if (loadError) {
    side = <ErrorNote text={loadError} />
    headline = "Couldn't read the jobs"
    action = (
      <Button variant="primary" size="big" onClick={load}>
        Try again
      </Button>
    )
  } else if (phase.kind === 'ask' && job) {
    const last = phase.at + 1 === job.asks.length
    side = (
      <Helpers>
        <Helper note={`${phase.at + 1} of ${job.asks.length}`} onClick={() => setPhase({ kind: 'pick' })}>
          Back
        </Helper>
      </Helpers>
    )
    headline = job.asks[phase.at].question
    action = <Ask value={answer} onChange={setAnswer} onSubmit={submitAnswer} placeholder="Type it here" button={last ? 'Do it' : 'Next'} autoFocus />
  } else if (phase.kind === 'working' && job) {
    side = <Working text="Lore is on it" startedAt={phase.startedAt} />
    headline = job.working
    action = (
      <Button variant="primary" size="big" onClick={stopJob}>
        Stop
      </Button>
    )
  } else if (phase.kind === 'error') {
    side = (
      <div className="jobs-side">
        <ErrorNote text={phase.message} />
        <Helpers>
          <Helper onClick={() => setPhase({ kind: 'pick' })}>Back</Helper>
        </Helpers>
      </div>
    )
    headline = "Couldn't finish this job"
    action = (
      <Button variant="primary" size="big" onClick={() => void run(phase.inputs)}>
        Try again
      </Button>
    )
  }

  return (
    <Scene
      dock={
        <Dock side={side} headline={headline}>
          {action}
        </Dock>
      }
    >
      {jobs ? (
        <Rows>
          {jobs.map((row) => (
            <Row key={row.name} label={row.title} picked={picked === row.name} onClick={() => pick(row.name)} />
          ))}
        </Rows>
      ) : (
        !loadError && <Empty title="Jobs" />
      )}
    </Scene>
  )
}

function ResultScene({ run, go, onBack, onAgain, onRuns }: { run: Run; go: ScreenProps['go']; onBack: () => void; onAgain: () => void; onRuns: () => void }) {
  const [receipt, setReceipt] = useState<Receipt | null>(null)
  useEffect(() => {
    getReceipt(run.receiptId).then(setReceipt, () => setReceipt(null))
  }, [run.receiptId])
  useEsc(onBack)
  const answer = run.answer
  const panels: Panel[] = [
    ...(answer?.found ?? []).map((item): Panel => ({ type: 'found', item })),
    ...(answer?.drafts ?? []).map((item): Panel => ({ type: 'draft', item })),
  ]
  const made = run.draftIds.length
  return (
    <Scene
      chips={<Chip icon={ReceiptIcon} title={run.jobTitle} note={`${seconds(receipt?.ms ?? run.ms)} · ${dollars(receipt?.costUsd ?? null)}`} onClick={onRuns} />}
      dock={
        <Dock
          side={
            <Helpers>
              <Helper onClick={onAgain}>Another job</Helper>
              <Helper onClick={onRuns}>Last jobs</Helper>
            </Helpers>
          }
          headline={answer?.headline ?? 'This job gave nothing back'}
        >
          {made > 0 ? (
            <Button variant="primary" size="big" onClick={() => go('approve')}>
              Check them
            </Button>
          ) : (
            <Button variant="primary" size="big" icon={ArrowsClockwise} onClick={onBack}>
              Back to jobs
            </Button>
          )}
        </Dock>
      }
    >
      {panels.length ? (
        <div className="jobs-plates">
          {panels.map((panel, index) => (
            <Plate key={index} className="jobs-plate">
              {panel.type === 'found' ? (
                <>
                  <h3 className="jobs-plate-title">{panel.item.name}</h3>
                  <p className="jobs-plate-text">{panel.item.line}</p>
                  <div className="jobs-plate-foot">
                    <span className="jobs-plate-meta">{host(panel.item.source)}</span>
                    <Tag tone="quiet">{panel.item.label}</Tag>
                  </div>
                </>
              ) : (
                <>
                  <h3 className="jobs-plate-title">{panel.item.title ?? firstLine(panel.item.body)}</h3>
                  {panel.item.title && <p className="jobs-plate-text">{firstLine(panel.item.body)}</p>}
                  <div className="jobs-plate-foot">
                    <span className="jobs-plate-meta">{[channelName(panel.item.channel), panel.item.speaker ?? panel.item.to].filter(Boolean).join(' · ')}</span>
                    <Tag>Waits in Check</Tag>
                  </div>
                </>
              )}
            </Plate>
          ))}
        </div>
      ) : (
        <Empty title="Nothing found" />
      )}
    </Scene>
  )
}

function RunsPage({ brandId, onBack, onOpen }: { brandId: number; onBack: () => void; onOpen: (run: Run) => void }) {
  const [runs, setRuns] = useState<Run[] | null>(null)
  const [costs, setCosts] = useState<Map<number, number | null>>(new Map())
  const [error, setError] = useState<string | null>(null)
  useEsc(onBack)
  useEffect(() => {
    if (!runs) return
    void Promise.all(runs.map((r) => getReceipt(r.receiptId).then((got) => [r.receiptId, got?.costUsd ?? null] as const, () => [r.receiptId, null] as const))).then((pairs) => setCosts(new Map(pairs)))
  }, [runs])
  const load = useCallback(() => {
    setError(null)
    listRuns(brandId).then(setRuns, (err: unknown) => setError(err instanceof Error ? err.message : String(err)))
  }, [brandId])
  useEffect(load, [load])
  return (
    <Page
      title="Last jobs"
      actions={
        <Button onClick={onBack} kbd="Esc">
          Back
        </Button>
      }
    >
      {error && <ErrorNote title="Couldn't read the list" text={error} action={<Button onClick={load}>Try again</Button>} />}
      {!runs && !error && <Working text="Reading the list" />}
      {runs && runs.length === 0 && <Empty title="No jobs yet" />}
      {runs && runs.length > 0 && (
        <Table
          rows={runs}
          rowKey={(r) => r.id}
          onRowClick={(r) => r.ok && onOpen(r)}
          columns={[
            { key: 'job', label: 'Job', render: (r) => <span className="jobs-name">{r.jobTitle}</span> },
            { key: 'when', label: 'When', render: (r) => when(r.at) },
            { key: 'made', label: 'Made', render: (r) => (r.ok ? `${r.draftIds.length} to check, ${r.answer?.found.length ?? 0} found` : '–') },
            { key: 'ms', label: 'How long', align: 'right', render: (r) => seconds(r.ms) },
            { key: 'cost', label: 'Cost', align: 'right', render: (r) => dollars(costs.get(r.receiptId) ?? null) },
            { key: 'ok', label: 'Worked', align: 'right', render: (r) => (r.ok ? <Tag tone="accent">Yes</Tag> : <Tag tone="alert">No</Tag>) },
          ]}
        />
      )}
    </Page>
  )
}
