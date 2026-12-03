import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import type { DraftStatus } from '../../core/drafts'
import { platform } from '../../platform'
import { Button, Dock, ErrorNote, Field, Helper, Helpers, Page, Tag, Working } from '../../ui'

export interface Job {
  text: string
  startedAt: number
  stop?: () => void
}

export interface Failure {
  headline: string
  detail: string
  retry: () => void
}

export function useJob() {
  const [job, setJob] = useState<Job | null>(null)
  const [failure, setFailure] = useState<Failure | null>(null)
  const running = useRef<AbortController | null>(null)
  useEffect(() => () => running.current?.abort(), [])
  const run = useCallback(async (text: string, fail: string, work: (signal: AbortSignal) => Promise<string | null>, retry: () => void, stoppable = false) => {
    const controller = new AbortController()
    running.current = controller
    const stop = () => {
      controller.abort()
      setJob(null)
    }
    setFailure(null)
    setJob({ text, startedAt: Date.now(), stop: stoppable ? stop : undefined })
    try {
      const problem = await work(controller.signal)
      if (problem && !controller.signal.aborted) setFailure({ headline: fail, detail: problem, retry })
    } catch (error) {
      if (!controller.signal.aborted) setFailure({ headline: fail, detail: error instanceof Error ? error.message : String(error), retry })
    } finally {
      if (running.current === controller) setJob(null)
    }
  }, [])
  return { job, failure, run, clear: () => setFailure(null) }
}

export function useEscape(onEscape: () => void) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      onEscape()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onEscape])
}

const kept = new Map<string, unknown>()

// Writing that is not in Check yet stays while the app is open, so leaving the screen does not lose it.
export function useKept<T>(key: string): [T | null, (value: T | null) => void] {
  const [value, setValue] = useState<T | null>(() => (kept.get(key) as T | undefined) ?? null)
  const set = useCallback(
    (next: T | null) => {
      if (next === null) kept.delete(key)
      else kept.set(key, next)
      setValue(next)
    },
    [key],
  )
  return [value, set]
}

export function useRefreshOnFocus(load: () => void) {
  useEffect(() => {
    load()
    window.addEventListener('focus', load)
    return () => window.removeEventListener('focus', load)
  }, [load])
}

export const STATUS_WORDS: Record<DraftStatus, string> = {
  waiting: 'Waiting in Check',
  approved: 'Checked',
  rejected: 'Sent back',
  scheduled: 'Checked',
  sent: 'Sent',
  failed: 'Checked',
}

const STATUS_TONES: Record<string, 'plain' | 'accent' | 'quiet' | 'alert'> = { Checked: 'accent', Sent: 'accent', 'Sent back': 'alert', 'Waiting in Check': 'plain' }

export function StatusTag({ status }: { status: string }) {
  if (!status) return null
  return <Tag tone={STATUS_TONES[status] ?? 'quiet'}>{status}</Tag>
}

export function Slotted({ text }: { text: string }) {
  return (
    <>
      {text.split(/(\{\{\s*\w+\s*\}\})/).map((part, i) => {
        const slot = part.match(/^\{\{\s*(\w+)\s*\}\}$/)
        return slot ? (
          <span key={i} className="ob-slot">
            {slot[1]}
          </span>
        ) : (
          part
        )
      })}
    </>
  )
}

export const isChecked = (status: DraftStatus) => status === 'approved' || status === 'scheduled' || status === 'failed'

export function StateDock({
  job,
  failure,
  headline,
  helpers,
  note,
  children,
}: {
  job: Job | null
  failure: Failure | null
  headline?: ReactNode
  helpers: ReactNode
  note?: ReactNode
  children: ReactNode
}) {
  return (
    <Dock
      side={
        <div className="ob-side">
          {job ? <Working text="About a minute" startedAt={job.startedAt} /> : failure ? <ErrorNote title="What happened" text={failure.detail} /> : note}
          {!job && <Helpers>{helpers}</Helpers>}
        </div>
      }
      headline={job ? job.text : failure ? failure.headline : headline}
    >
      {failure && !job ? (
        <Button variant="primary" size="big" onClick={failure.retry}>
          Try again
        </Button>
      ) : job?.stop ? (
        <Button variant="primary" size="big" onClick={job.stop}>
          Stop
        </Button>
      ) : (
        children
      )}
    </Dock>
  )
}

export function ShowFiles({ folder, files }: { folder: string; files: string[] }) {
  return (
    <Helper note={`${files.length} files`} onClick={() => void platform().reveal(folder)}>
      Show the files
    </Helper>
  )
}

export function copy(text: string): Promise<void> {
  return platform().copy(text)
}

export async function pickFolder(): Promise<string | null> {
  return platform().files.pickFolder().catch(() => null)
}

export function useFolderChoice(title: string) {
  const [asking, setAsking] = useState<{ path: string; then: (folder: string) => void } | null>(null)
  const choose = useCallback(async (then: (folder: string) => void) => {
    const picked = await pickFolder()
    if (picked) return then(picked)
    setAsking({ path: `${(await platform().files.dataDir()).replace(/\/$/, '')}/exports`, then })
  }, [])
  const back = useCallback(() => setAsking(null), [])
  const page = asking ? <FolderPage title={title} path={asking.path} onBack={back} onPick={(folder) => { setAsking(null); asking.then(folder) }} /> : null
  return { choose, page }
}

function FolderPage({ title, path, onBack, onPick }: { title: string; path: string; onBack: () => void; onPick: (folder: string) => void }) {
  const [folder, setFolder] = useState(path)
  useEscape(onBack)
  const ok = folder.trim().startsWith('/')
  return (
    <Page title={title} actions={<Button onClick={onBack} kbd="Esc">Back</Button>}>
      <div className="ob-stack">
        <form className="ob-row" onSubmit={(event) => { event.preventDefault(); if (ok) onPick(folder.trim()) }}>
          <Field label="Folder" value={folder} onChange={(event) => setFolder(event.target.value)} error={folder && !ok ? 'Type the full path, starting with /' : undefined} autoFocus />
          <Button variant="primary" type="submit" disabled={!ok}>Save them here</Button>
        </form>
      </div>
    </Page>
  )
}
