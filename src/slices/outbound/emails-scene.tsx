import { useCallback, useState } from 'react'
import type { Brand } from '../../core/brands'
import type { ScreenId } from '../types'
import { At } from '@phosphor-icons/react'
import { Ask, Button, Chip, Empty, Helper, Plate, Scene } from '../../ui'
import { exportEmails, FOLLOW_UPS, latestSequence, listPeople, saveSequence, STEP_NAMES, writeSequence, type Sequence, type SequenceDrafts } from './emails'
import { isChecked, ShowFiles, Slotted, StateDock, StatusTag, STATUS_WORDS, useFolderChoice, useJob, useKept, useRefreshOnFocus } from './shared'

export type OutboundView = 'emails' | 'list' | 'address' | 'ads' | 'terms' | 'web' | 'pr'

const EXAMPLE = 'Founders of small agencies'

interface Panel {
  step: number
  name: string
  day: number | null
  subject: string
  body: string
  status: string
}

const panelsFromSequence = (s: Sequence): Panel[] => [
  ...s.emails.map((e, i) => ({ step: i + 1, name: e.name, day: e.day, subject: e.subject, body: e.body, status: '' })),
  ...FOLLOW_UPS.map((f) => ({ step: f.step, name: f.name, day: null, subject: s[f.key].subject, body: s[f.key].body, status: '' })),
]

const panelsFromDrafts = (d: SequenceDrafts): Panel[] =>
  d.steps.map(({ draft, payload }) => ({ step: payload.sequenceStep, name: payload.name, day: payload.day, subject: draft.title ?? payload.subject, body: draft.body, status: STATUS_WORDS[draft.status] }))

const placeholders: Panel[] = [...STEP_NAMES, ...FOLLOW_UPS.map((f) => f.name)].map((name, i) => ({
  step: i + 1,
  name,
  day: null,
  subject: 'Writing',
  body: '',
  status: '',
}))

function EmailCard({ panel }: { panel: Panel }) {
  const follow = FOLLOW_UPS.find((f) => f.step === panel.step)
  const when = follow ? follow.line : panel.day ? `Day ${panel.day}` : null
  return (
    <Plate className="ob-plate">
      <div className="ob-plate-head">
        <h3 className="ob-plate-title">{panel.name}</h3>
        <StatusTag status={panel.status} />
      </div>
      {when && <span className="ob-who">{when}</span>}
      <p className="ob-subject">
        <Slotted text={panel.subject} />
      </p>
      {panel.body && (
        <p className="ob-body">
          <Slotted text={panel.body.replace(/\n{2,}/g, '\n')} />
        </p>
      )}
    </Plate>
  )
}

export function EmailsScene({ brand, go, open }: { brand: Brand; go: (id: ScreenId) => void; open: (view: OutboundView) => void }) {
  const [who, setWho] = useState('')
  const [fresh, setFresh] = useKept<{ who: string; sequence: Sequence }>(`emails:${brand.id}`)
  const [saved, setSaved] = useState<SequenceDrafts | null>(null)
  const [asking, setAsking] = useState(false)
  const [people, setPeople] = useState(0)
  const [exported, setExported] = useState<{ folder: string; files: string[] } | null>(null)
  const { job, failure, run, clear } = useJob()

  const load = useCallback(() => {
    void latestSequence(brand.id).then(setSaved)
    void listPeople(brand.id).then((p) => setPeople(p.length))
  }, [brand.id])
  useRefreshOnFocus(load)

  const write = (target: string) =>
    run(`Writing emails to ${target}`, 'Lore could not write the emails', async (signal) => {
      const result = await writeSequence(brand.id, target, signal)
      if (!result.value || signal.aborted) return result.error ?? 'No answer came back'
      setFresh({ who: target, sequence: result.value })
      setAsking(false)
      return null
    }, () => void write(target), true)

  const send = () =>
    run('Putting the emails in Check', 'Lore could not save the emails', async () => {
      if (!fresh) return null
      await saveSequence(brand.id, fresh.who, fresh.sequence)
      setFresh(null)
      load()
      return null
    }, () => void send())

  const folder = useFolderChoice('Where should the email files go?')
  const getFiles = () =>
    void folder.choose((into) =>
      run('Making the files for your email tool', 'Lore could not make the files', async () => {
        if (!saved) return 'Write the emails first'
        setExported(await exportEmails(brand.id, saved, into))
        return null
      }, () => void getFiles()),
    )

  const startOver = () => {
    clear()
    setFresh(null)
    setExported(null)
    setAsking(true)
    setWho('')
  }

  if (folder.page) return folder.page

  const showSaved = !asking && !fresh && saved
  const panels = job && !fresh && (asking || !saved) ? placeholders : fresh ? panelsFromSequence(fresh.sequence) : showSaved ? panelsFromDrafts(showSaved) : []
  const waiting = showSaved ? saved.steps.filter((s) => s.draft.status === 'waiting').length : 0
  const checked = showSaved ? saved.steps.filter((s) => isChecked(s.draft.status)).length : 0
  const typing = !fresh && !showSaved

  let headline: string | undefined
  let main = null
  if (fresh) {
    headline = `Emails for ${fresh.who.toLowerCase()}`
    main = <Button variant="primary" size="big" onClick={() => void send()} disabled={!!job}>Send them to Check</Button>
  } else if (showSaved && exported) {
    headline = 'Files ready for your email tool'
    main = <Button variant="primary" size="big" onClick={startOver}>Write new emails</Button>
  } else if (showSaved && checked) {
    headline = `${checked} emails checked${waiting ? `, ${waiting} waiting` : ''}`
    main = <Button variant="primary" size="big" onClick={() => void getFiles()} disabled={!!job}>Get the files</Button>
  } else if (showSaved && waiting) {
    headline = `${waiting} emails waiting in Check`
    main = <Button variant="primary" size="big" onClick={() => go('approve')}>Go to Check</Button>
  } else if (showSaved) {
    headline = 'All sent back'
    main = <Button variant="primary" size="big" onClick={startOver}>Write new emails</Button>
  } else {
    main = <Ask value={who} onChange={setWho} onSubmit={() => void write(who.trim())} placeholder="Who are you writing to?" button="Write the emails" disabled={!!job} autoFocus />
  }

  return (
    <Scene
      chips={<Chip icon={At} title="Set up an address" onClick={() => open('address')} />}
      dock={
        <StateDock
          job={job}
          failure={failure}
          headline={headline}
          helpers={
            <>
              {exported ? <ShowFiles {...exported} /> : typing ? <Helper onClick={() => setWho(EXAMPLE)}>Use an example</Helper> : <Helper onClick={startOver}>Write new emails</Helper>}
              <Helper note={people ? `${people} people` : undefined} onClick={() => open('list')}>My own list</Helper>
              <Helper onClick={() => open('ads')}>Make ads</Helper>
              <Helper onClick={() => open('web')}>AI search pages</Helper>
            </>
          }
        >
          {main}
        </StateDock>
      }
    >
      {panels.length ? (
        <div className="ob-plates">
          {panels.map((panel) => (
            <EmailCard key={panel.step} panel={panel} />
          ))}
        </div>
      ) : (
        <Empty title="No emails yet" />
      )}
    </Scene>
  )
}
