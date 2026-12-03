import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react'
import { brandSite, useBrand, type Brand } from '../../core/brands'
import { readBrandLock, writeLoreFile, COPY_DIFFS_HEADING, type Lore, type LoreFile } from '../../core/lore'
import { platform } from '../../platform'
import type { ScreenProps } from '../types'
import { Ask, Button, Diff, Dock, ErrorNote, Helper, Helpers, Note, Page, Plate, Scene, Tag, TextArea, Working } from '../../ui'
import { LoreMark } from '../../app/Nav'
import arches from '../../assets/art/arches.jpg'
import citadel from '../../assets/art/citadel.jpg'
import { DropError, existingBrand, loreFiles, runDrop, searchLine, type Input, type Result, type WorkerId, type WorkerState } from './drop'
import { adLibraries, firstSentence, hostOf, listItems, readLink, TAGS } from './site'
import './drop.css'

type Workers = Record<WorkerId, { line: string; state: WorkerState }>
type View =
  | { kind: 'start' }
  | { kind: 'working'; input: Input; startedAt: number }
  | { kind: 'error'; input: Input | null; headline: string; detail: string }
  | { kind: 'exists'; brand: Brand }
  | { kind: 'yes'; result: Result }
  | { kind: 'fix'; result: Result }

const WORKERS: { id: WorkerId; title: string }[] = [
  { id: 'site', title: 'The site reader' },
  { id: 'rivals', title: 'The rival finder' },
  { id: 'search', title: 'The search check' },
  { id: 'writer', title: 'The writer' },
]

const FILES: { file: LoreFile; label: string }[] = [
  { file: 'LORE.md', label: 'Who you are' },
  { file: 'VOICE.md', label: 'How you talk' },
  { file: 'DO_NOT_SAY.md', label: 'What you never say' },
  { file: 'BRAND.lock.json', label: 'Your logo, colours and fonts' },
]

const fresh = (): Workers => ({
  site: { line: 'Starting', state: 'working' },
  rivals: { line: 'Waiting for the site', state: 'working' },
  search: { line: 'Waiting for the site', state: 'working' },
  writer: { line: 'Waiting for the site', state: 'working' },
})

const named = (input: Input) => (input.kind === 'link' ? hostOf(input.url) : 'what you told Lore')

const STATE_TAG: Record<WorkerState, { tone: 'plain' | 'accent' | 'alert'; text: string }> = {
  working: { tone: 'plain', text: 'Working' },
  done: { tone: 'accent', text: 'Done' },
  failed: { tone: 'alert', text: 'Could not finish' },
}

function Frame({ welcome, art, dock, children }: { welcome: boolean; art?: boolean; dock?: ReactNode; children: ReactNode }) {
  if (!welcome) return <Scene dock={dock}>{children}</Scene>
  return (
    <section className="drop-stage">
      {art && (
        <>
          <img className="drop-art" data-side="left" src={arches} alt="" aria-hidden />
          <img className="drop-art" data-side="right" src={citadel} alt="" aria-hidden />
        </>
      )}
      <header className="drop-brand">
        <LoreMark size={40} />
        <span className="drop-word">Lore</span>
      </header>
      <div className="drop-main">{children}</div>
      {dock}
    </section>
  )
}

export default function StartScreen({ go }: ScreenProps) {
  const { brands, setActive } = useBrand()
  const welcome = brands.length === 0
  const [view, setView] = useState<View>({ kind: 'start' })
  const [mode, setMode] = useState<'link' | 'words'>('link')
  const [value, setValue] = useState('')
  const [workers, setWorkers] = useState<Workers>(fresh)
  const [lore, setLore] = useState<Lore | null>(null)
  const alive = useRef(true)
  const running = useRef<AbortController | null>(null)
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
      running.current?.abort()
    }
  }, [])

  const start = async (input: Input) => {
    const known = await existingBrand(input)
    if (known) return setView({ kind: 'exists', brand: known })
    setWorkers(fresh())
    setView({ kind: 'working', input, startedAt: Date.now() })
    const stop = new AbortController()
    running.current = stop
    try {
      const result = await runDrop(input, (id, line, state) => alive.current && !stop.signal.aborted && setWorkers((all) => ({ ...all, [id]: { line, state } })), { signal: stop.signal })
      if (!alive.current || stop.signal.aborted) return
      setLore(loreFiles(result.written))
      setView({ kind: 'yes', result })
    } catch (error) {
      if (!alive.current || stop.signal.aborted) return
      const detail = error instanceof Error ? error.message : String(error)
      const headline =
        error instanceof DropError && error.reason === 'unreachable'
          ? `Lore could not open ${named(input)}`
          : error instanceof DropError && error.reason === 'empty'
            ? `Lore could not read ${named(input)}`
            : error instanceof DropError && error.reason === 'slow'
              ? 'Lore took too long'
              : 'Lore could not finish writing'
      setView({ kind: 'error', input, headline, detail })
    } finally {
      if (running.current === stop) running.current = null
    }
  }

  const stopRun = () => {
    running.current?.abort()
    setView({ kind: 'start' })
  }

  const submit = () => {
    if (mode === 'words') {
      const text = value.trim()
      if (text.split(/\s+/).length < 4)
        return setView({ kind: 'error', input: null, headline: 'Tell Lore a bit more', detail: 'Say what you sell and who buys it.' })
      return void start({ kind: 'words', text })
    }
    const url = readLink(value)
    if (!url) return setView({ kind: 'error', input: null, headline: 'That is not a website link', detail: 'Try one like team-brain.com.' })
    void start({ kind: 'link', url })
  }

  const again = () => {
    setView({ kind: 'start' })
  }

  if (view.kind === 'fix' && lore) return <FixPage brandId={view.result.brand.id} lore={lore} onSaved={setLore} onBack={() => setView({ kind: 'yes', result: view.result })} />

  if (view.kind === 'yes' && lore) {
    const { result } = view
    const yes = async () => {
      await setActive(result.brand.id)
      go('briefing')
    }
    return (
      <Frame
        welcome={welcome}
        dock={
          <Dock
            side={
              <div className="drop-side">
                <Note>Three posts wait in Check.</Note>
                <Helpers>
                  <Helper onClick={() => setView({ kind: 'fix', result })}>Fix a line</Helper>
                </Helpers>
              </div>
            }
            headline="Is this you?"
          >
            <Button variant="primary" size="big" onClick={() => void yes()}>
              Yes, that's us
            </Button>
          </Dock>
        }
      >
        <div className="drop-findings">
          {isThisYou(result, lore).map((panel) => (
            <Plate key={panel.title} className="drop-finding" code={panel.title} right={panel.corner && <span className="drop-corner">{panel.corner}</span>}>
              {panel.text && <p className="drop-finding-text">{panel.text}</p>}
              {panel.body}
              {panel.foot && <p className="drop-finding-foot">{panel.foot}</p>}
            </Plate>
          ))}
        </div>
      </Frame>
    )
  }

  if (view.kind === 'working') {
    const busy = (id: WorkerId) => workers[id].state === 'working'
    const headline = busy('site')
      ? `Reading ${named(view.input)}`
      : busy('writer')
        ? 'Writing your Lore'
        : busy('rivals')
          ? 'Finding your rivals'
          : busy('search')
            ? 'Checking AI search'
            : 'Saving your Lore'
    return (
      <Frame
        welcome={welcome}
        dock={
          <Dock side={<Working text="About a minute" startedAt={view.startedAt} />} headline={headline}>
            <Button variant="primary" size="big" onClick={stopRun}>
              Stop
            </Button>
          </Dock>
        }
      >
        <div className="drop-helpers">
          {WORKERS.map((worker) => {
            const job = workers[worker.id]
            const tag = STATE_TAG[job.state]
            return (
              <Plate key={worker.id} className="drop-helper" code={worker.title}>
                <p className="drop-helper-line">{job.line}</p>
                <div className="drop-helper-foot">
                  <Tag tone={tag.tone}>{tag.text}</Tag>
                </div>
              </Plate>
            )
          })}
        </div>
      </Frame>
    )
  }

  if (view.kind === 'exists') {
    const open = async () => {
      await setActive(view.brand.id)
      go('briefing')
    }
    return (
      <Frame
        welcome={welcome}
        dock={
          <Dock headline={`Lore already knows ${hostOf(brandSite(view.brand) ?? view.brand.name)}`}>
            <Button size="big" onClick={again}>
              Another link
            </Button>
            <Button variant="primary" size="big" onClick={() => void open()}>
              Open {view.brand.name}
            </Button>
          </Dock>
        }
      >
        <h1 className="drop-title">{view.brand.name}</h1>
      </Frame>
    )
  }

  if (view.kind === 'error') {
    const retry = view.input
    return (
      <Frame
        welcome={welcome}
        dock={
          <Dock side={<ErrorNote title="What happened" text={view.detail} />} headline={view.headline}>
            {retry && (
              <Button size="big" onClick={again}>
                Change it
              </Button>
            )}
            <Button variant="primary" size="big" onClick={() => (retry ? void start(retry) : again())}>
              Try again
            </Button>
          </Dock>
        }
      >
        <h1 className="drop-title">Who are you?</h1>
      </Frame>
    )
  }

  return (
    <Frame welcome={welcome} art>
      <div className="drop-hero">
        <h1 className="drop-title">Who are you?</h1>
        <Ask key={mode} value={value} onChange={setValue} onSubmit={submit} placeholder={mode === 'link' ? 'Paste your website' : 'Tell Lore what you sell'} button="Go" autoFocus />
        <Helper
          onClick={() => {
            setMode(mode === 'link' ? 'words' : 'link')
            setValue('')
          }}
        >
          {mode === 'link' ? 'No website?' : 'I have a website'}
        </Helper>
      </div>
    </Frame>
  )
}

interface Panel {
  title: string
  corner?: string
  text?: string
  foot?: string
  body?: ReactNode
}

function open(url: string) {
  return (event: MouseEvent) => {
    event.stopPropagation()
    void platform().openUrl(url)
  }
}

function isThisYou(result: Result, lore: Lore): Panel[] {
  const { site, written, rivals, search } = result
  const where = site.url ? hostOf(site.url) : 'What you told Lore'
  const lock = readBrandLock(lore['BRAND.lock.json'])
  const never = listItems(lore['DO_NOT_SAY.md'], 50)
  const rules = listItems(lore['VOICE.md'].split(COPY_DIFFS_HEADING)[0], 20)
  const missed = search?.questions.find((q) => !q.found)
  const fonts = [...new Set(lock?.fonts.map((f) => f.family.split(' (')[0]).filter((family) => !family.includes('(')))].join(', ')
  const panels: Panel[] = [
    {
      title: 'Who you are',
      corner: where,
      text: firstSentence(lore['LORE.md']),
      body: lock && lock.colors.length > 0 && (
        <span className="drop-swatches" title={fonts || undefined}>
          {lock.colors.map((c) => (
            <span key={c.hex + c.name} className="drop-swatch" style={{ background: c.hex }} title={`${c.name} ${c.hex}`} />
          ))}
        </span>
      ),
    },
    { title: 'How you talk', text: firstSentence(lore['VOICE.md']), foot: rules.slice(0, 3).join(' · ') },
    { title: 'What you never say', text: never.slice(0, 4).join(' · ') },
  ]
  if (rivals.length)
    panels.push({
      title: 'Your rivals',
      text: rivals.map((r) => r.name).join(', '),
      body: (
        <ul className="drop-list">
          {rivals.map((rival) => (
            <li key={rival.url}>
              <span className="drop-list-name">{rival.headline ? `“${rival.headline}”` : rival.why}</span>
              <span className="drop-links">
                {adLibraries(rival.name, rival.url).map((lib) => (
                  <button key={lib.label} type="button" className="drop-link" onClick={open(lib.url)}>
                    {rival.name} on {lib.label}
                  </button>
                ))}
              </span>
            </li>
          ))}
        </ul>
      ),
    })
  if (search && site.pages)
    panels.push({
      title: 'Your site',
      text: searchLine(search),
      body: (
        <>
          <ul className="drop-marks">
            {[...TAGS.map(([name]) => [name, search.tags.includes(name)] as const), ['robots.txt', search.files.robots] as const, ['sitemap', search.files.sitemap] as const, ['llms.txt', search.files.llms] as const, ['Schema', search.files.jsonLd] as const].map(([name, has]) => (
              <li key={name} data-has={has || undefined} title={has ? 'On your site' : 'Missing'}>
                {name}
              </li>
            ))}
          </ul>
          {missed && <span className="drop-asked">Asked “{missed.question}”. Showed {missed.shown || 'others'}.</span>}
        </>
      ),
    })
  panels.push({
    title: 'Your headline, rewritten',
    body: <Diff before={written.diff.before} after={written.diff.after} reason={written.diff.why} />,
    foot: site.pages ? 'Struck: your home page' : 'Struck: your words',
  })
  return panels
}

function FixPage({ brandId, lore, onSaved, onBack }: { brandId: number; lore: Lore; onSaved: (lore: Lore) => void; onBack: () => void }) {
  const [texts, setTexts] = useState<Lore>(lore)
  const [notes, setNotes] = useState<Partial<Record<LoreFile, string>>>({})
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      onBack()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onBack])
  const save = async (file: LoreFile) => {
    const text = texts[file]
    if (file === 'BRAND.lock.json' && !readBrandLock(text)) return setNotes((n) => ({ ...n, [file]: 'Broken shape. Check brackets and quotes.' }))
    const final = text.endsWith('\n') ? text : `${text}\n`
    const changed = await writeLoreFile(brandId, file, final, 'Fixed by hand on Is this you?', 'person')
    setTexts((all) => ({ ...all, [file]: final }))
    onSaved({ ...lore, [file]: final })
    setNotes((n) => ({ ...n, [file]: changed === null ? 'Nothing changed' : 'Saved' }))
  }
  return (
    <Page
      title="Fix a line"
      actions={
        <Button onClick={onBack} kbd="Esc">
          Back
        </Button>
      }
    >
      <div className="drop-fix">
        {FILES.map(({ file, label }) => (
          <Plate
            key={file}
            code={label}
            right={
              <Button onClick={() => void save(file)} disabled={texts[file] === lore[file]}>
                Save
              </Button>
            }
          >
            <TextArea
              aria-label={label}
              rows={file === 'BRAND.lock.json' ? 10 : 12}
              value={texts[file]}
              hint={notes[file]}
              error={notes[file]?.startsWith('Broken') ? notes[file] : undefined}
              onChange={(event) => {
                const text = event.target.value
                setTexts((all) => ({ ...all, [file]: text }))
                setNotes((n) => ({ ...n, [file]: undefined }))
              }}
            />
          </Plate>
        ))}
      </div>
    </Page>
  )
}
