import { useCallback, useEffect, useMemo, useState, type CSSProperties } from 'react'
import { useBrand } from '../../core/brands'
import { handTo } from '../../core/handoff'
import { listRivals, type Rival } from '../../core/rivals'
import { platform } from '../../platform'
import { Ask, Button, Dock, Empty, ErrorNote, Helper, Helpers, Page, Plate, Scene, Select, Table, Tabs, Tag, Working } from '../../ui'
import type { ScreenProps } from '../types'
import { checkRival, ensureTeardown, findAsking, getIdea, importOutliers, listIdeas, makeOneLikeIt, pictureUrl, saveDroppedPicture, saveIdea, writeAnswer, type Idea } from './ideas'
import { kindLine, ORIGIN_WORDS, ORIGINS, SOURCE_WORDS, shortHost, timesShort, timesWords, videoIdea, whenWords, type Origin, type Source } from './logic'
import './swipes.css'

const OUTLIERS_ON_SCREEN = 5
const outliersRead = new Set<number>()

type Busy = { words: string; hint: string; startedAt: number }
type Failure = { headline: string; detail: string; retry: () => void }
type Worker = {
  rival: Rival
  status: 'looking' | 'done' | 'failed'
  words: string
}

const message = (error: unknown) => (error instanceof Error ? error.message : String(error))

function shortName(name: string): string {
  return name.split(/\s*[|(:·–—]\s*/)[0].trim() || name
}

function clip(text: string, max = 110): string {
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text
}

function Picture({ path }: { path: string }) {
  const [src, setSrc] = useState<string | null>(null)
  useEffect(() => {
    let live = true
    void pictureUrl(path).then(
      (url) => live && setSrc(url),
      () => null,
    )
    return () => {
      live = false
    }
  }, [path])
  return src ? <img className="ideas-picture" src={src} alt="" /> : null
}

function droppedPicture(event: DragEvent): File | null {
  return [...(event.dataTransfer?.files ?? [])].find((file) => file.type.startsWith('image/')) ?? null
}

function onScreenIdeas(list: Idea[]): Idea[] {
  const outliers = list.filter((idea) => idea.origin === 'outlier').slice(0, OUTLIERS_ON_SCREEN)
  return list.filter((idea) => idea.origin !== 'outlier' || outliers.includes(idea))
}

const order = (index: number) => ({ '--i': Math.min(index, 8) }) as CSSProperties

export default function IdeasScreen({ go }: ScreenProps) {
  const { brand } = useBrand()
  const [ideas, setIdeas] = useState<Idea[] | null>(null)
  const [rivals, setRivals] = useState<Rival[]>([])
  const [link, setLink] = useState('')
  const [jump, setJump] = useState<number | null>(null)
  const [busy, setBusy] = useState<Busy | null>(null)
  const [failure, setFailure] = useState<Failure | null>(null)
  const [workers, setWorkers] = useState<Worker[] | null>(null)
  const [said, setSaid] = useState<string | null>(null)
  const [open, setOpen] = useState<{ idea: Idea; again: boolean } | null>(null)
  const [all, setAll] = useState(false)
  const [dragging, setDragging] = useState(false)

  const brandId = brand?.id ?? null
  const reload = useCallback(async () => {
    if (brandId == null) return []
    const [list, rivalList] = await Promise.all([listIdeas(brandId), listRivals(brandId)])
    setIdeas(list)
    setRivals(rivalList)
    return list
  }, [brandId])

  useEffect(() => {
    setIdeas(null)
    setOpen(null)
    setAll(false)
    void reload()
    if (brandId == null || !brand || outliersRead.has(brandId)) return
    outliersRead.add(brandId)
    void importOutliers(brandId, brand.name)
      .then((added) => (added ? reload() : null))
      .catch(() => null)
  }, [brandId, brand, reload])

  const onScreen = useMemo(() => onScreenIdeas(ideas ?? []), [ideas])

  useEffect(() => {
    if (jump != null) document.getElementById(`idea-${jump}`)?.scrollIntoView({ block: 'nearest' })
  }, [jump])

  const rivalOf = (idea: Idea) => rivals.find((rival) => rival.id === idea.rivalId) ?? null

  const save = async () => {
    if (brandId == null) return
    const text = link
    setFailure(null)
    setSaid(null)
    setBusy({
      words: 'Reading it',
      hint: 'About 10 seconds',
      startedAt: Date.now(),
    })
    try {
      const result = await saveIdea(brandId, text, (words) => setBusy((now) => (now ? { ...now, words } : now)))
      setLink('')
      await reload()
      setOpen(result)
    } catch (error) {
      setFailure({
        headline: "Lore couldn't read that one",
        detail: message(error),
        retry: () => void save(),
      })
    } finally {
      setBusy(null)
    }
  }

  const savePicture = async (file: File) => {
    if (brandId == null) return
    setFailure(null)
    setSaid(null)
    setBusy({
      words: 'Keeping your picture',
      hint: 'About 15 seconds',
      startedAt: Date.now(),
    })
    try {
      const result = await saveDroppedPicture(
        brandId,
        {
          name: file.name,
          type: file.type,
          bytes: new Uint8Array(await file.arrayBuffer()),
        },
        (words) => setBusy((now) => (now ? { ...now, words } : now)),
      )
      await reload()
      setOpen(result)
    } catch (error) {
      setFailure({
        headline: "Lore couldn't read that picture",
        detail: message(error),
        retry: () => void savePicture(file),
      })
    } finally {
      setBusy(null)
    }
  }

  const dropReady = brandId != null && !busy && !open && !all
  useEffect(() => {
    if (!dropReady) return
    const over = (event: DragEvent) => {
      if (![...(event.dataTransfer?.types ?? [])].includes('Files')) return
      event.preventDefault()
      setDragging(true)
    }
    const leave = (event: DragEvent) => {
      if (!event.relatedTarget) setDragging(false)
    }
    const drop = (event: DragEvent) => {
      event.preventDefault()
      setDragging(false)
      const file = droppedPicture(event)
      if (file) void savePicture(file)
      else
        setFailure({
          headline: 'Drop a picture or a screenshot',
          detail: 'PNG, JPG, WebP or GIF.',
          retry: () => setFailure(null),
        })
    }
    document.addEventListener('dragover', over)
    document.addEventListener('dragleave', leave)
    document.addEventListener('drop', drop)
    return () => {
      document.removeEventListener('dragover', over)
      document.removeEventListener('dragleave', leave)
      document.removeEventListener('drop', drop)
    }
  })

  const checkRivals = async () => {
    if (brandId == null) return
    if (!rivals.length) {
      setFailure({
        headline: 'No rivals yet',
        detail: 'Add your brand again from Start.',
        retry: () => go('drop'),
      })
      return
    }
    setFailure(null)
    setSaid(null)
    setJump(null)
    setBusy({
      words: 'Checking your rivals',
      hint: 'About a minute',
      startedAt: Date.now(),
    })
    setWorkers(
      rivals.map((rival) => ({
        rival,
        status: 'looking',
        words: 'Looking',
      })),
    )
    const mark = (rival: Rival, status: Worker['status'], words: string) => setWorkers((now) => now?.map((worker) => (worker.rival.id === rival.id ? { ...worker, status, words } : worker)) ?? null)
    const results = await Promise.all(
      rivals.map((rival) =>
        checkRival(brandId, rival).then(
          (added) => {
            mark(rival, 'done', added ? `Found ${added} new` : 'Nothing new')
            return { added, failed: null as string | null }
          },
          (error: unknown) => {
            mark(rival, 'failed', "Couldn't check")
            return { added: 0, failed: message(error) }
          },
        ),
      ),
    )
    setBusy(null)
    setWorkers(null)
    const list = await reload()
    const added = results.reduce((sum, result) => sum + result.added, 0)
    const failed = results.filter((result) => result.failed)
    if (failed.length === rivals.length) {
      setFailure({
        headline: "Lore couldn't check your rivals",
        detail: failed[0].failed ?? '',
        retry: () => void checkRivals(),
      })
      return
    }
    setJump(onScreenIdeas(list).find((idea) => idea.origin === 'rival')?.id ?? null)
    setSaid(added ? `${added} new from rivals` : 'Nothing new from rivals')
  }

  const lookForAsking = async () => {
    if (brandId == null) return
    setFailure(null)
    setSaid(null)
    setBusy({
      words: 'Finding people asking',
      hint: 'About a minute',
      startedAt: Date.now(),
    })
    try {
      const added = await findAsking(brandId)
      const list = await reload()
      setJump(onScreenIdeas(list).find((idea) => idea.origin === 'asking')?.id ?? null)
      setSaid(added ? `${added} ${added === 1 ? 'person' : 'people'} asking` : 'No one new asking')
    } catch (error) {
      setFailure({
        headline: "Lore couldn't look for people asking",
        detail: message(error),
        retry: () => void lookForAsking(),
      })
    } finally {
      setBusy(null)
    }
  }

  if (!brand)
    return (
      <Scene>
        <Empty title="No brand" />
      </Scene>
    )

  if (open) {
    return (
      <IdeaScene
        idea={open.idea}
        again={open.again}
        rival={rivalOf(open.idea)}
        back={() => {
          setOpen(null)
          void reload()
        }}
        go={go}
      />
    )
  }

  if (all) {
    return <AllIdeas ideas={ideas ?? []} rivals={rivals} back={() => setAll(false)} pick={(idea) => setOpen({ idea, again: false })} />
  }

  const side = busy ? (
    <Working text={busy.hint} startedAt={busy.startedAt} />
  ) : failure ? (
    <ErrorNote text={failure.detail} />
  ) : (
    <Helpers>
      <Helper onClick={() => void checkRivals()}>Check my rivals</Helper>
      <Helper onClick={() => void lookForAsking()}>Find people asking</Helper>
      <Helper onClick={() => setAll(true)}>See them all</Helper>
    </Helpers>
  )

  const headline = dragging ? 'Drop to save it' : busy ? busy.words : failure ? failure.headline : (said ?? (ideas && !ideas.length ? 'Start with an ad you like' : undefined))

  const helperFailed = failure && !link.trim()

  return (
    <Scene>
      {workers ? (
        <div className="ideas-grid">
          {workers.map((worker, index) => (
            <article key={worker.rival.id} className="ui-plate ideas-plate" style={order(index)} data-status={worker.status}>
              <h3 className="ideas-title" title={shortHost(worker.rival.url)}>{shortName(worker.rival.name)}</h3>
              <p className="ideas-note">{worker.words}</p>
            </article>
          ))}
        </div>
      ) : ideas === null ? null : onScreen.length ? (
        <div className="ideas-grid">
          {onScreen.map((idea, index) => {
            const rival = rivalOf(idea)
            const openIt = () => setOpen({ idea, again: false })
            return (
              <article key={idea.id} id={`idea-${idea.id}`} className="ui-plate ideas-plate" style={order(index)} data-jump={jump === idea.id || undefined}>
                <button type="button" className="ideas-plate-open" onClick={openIt}>
                  {idea.picturePath && <Picture path={idea.picturePath} />}
                  <span className="ideas-title">{clip(idea.line || shortName(idea.name))}</span>
                  <span className="ideas-meta">
                    <span>{SOURCE_WORDS[idea.source]}</span>
                    {idea.origin === 'outlier' && idea.outlier ? (
                      <span title={timesWords(idea.outlier)}>
                        <Tag tone="accent">{timesShort(idea.outlier)}</Tag>
                      </span>
                    ) : null}
                  </span>
                </button>
                <footer className="ideas-foot">
                  <span className="ideas-who">{shortName(idea.name)}</span>
                  {rival?.adLibraryUrl ? (
                    <button type="button" className="ideas-link" onClick={() => void platform().openUrl(rival.adLibraryUrl!)}>
                      See their ads
                    </button>
                  ) : (
                    <button type="button" className="ideas-link" onClick={openIt}>
                      {idea.origin === 'asking' ? 'Write an answer' : 'Make one like it'}
                    </button>
                  )}
                </footer>
              </article>
            )
          })}
        </div>
      ) : (
        <Empty title="No ideas yet" />
      )}
      {dragging ? (
        <Dock headline={headline} />
      ) : (
        <Dock side={side} headline={headline}>
          {helperFailed ? (
            <>
              <Button variant="quiet" onClick={() => setFailure(null)}>
                Never mind
              </Button>
              <Button variant="primary" size="big" onClick={failure.retry}>
                Try again
              </Button>
            </>
          ) : (
            <Ask
              value={link}
              onChange={(value) => {
                setLink(value)
                setFailure(null)
              }}
              onSubmit={() => void save()}
              placeholder="Paste an ad you like"
              button={failure ? 'Try again' : 'Save it'}
              disabled={Boolean(busy)}
              autoFocus
            />
          )}
        </Dock>
      )}
    </Scene>
  )
}

function IdeaScene({ idea: first, again, rival, back, go }: { idea: Idea; again: boolean; rival: Rival | null; back: () => void; go: ScreenProps['go'] }) {
  const [idea, setIdea] = useState(first)
  const [busy, setBusy] = useState<Busy | null>(null)
  const [failure, setFailure] = useState<Failure | null>(null)
  const asking = idea.origin === 'asking'

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || (event.target as HTMLElement).closest('input, textarea, select')) return
      event.preventDefault()
      back()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [back])

  const readIt = useCallback(async () => {
    setFailure(null)
    setBusy({
      words: 'Working out why it works',
      hint: 'About 10 seconds',
      startedAt: Date.now(),
    })
    try {
      setIdea(await ensureTeardown(idea))
    } catch (error) {
      setFailure({
        headline: "Lore couldn't work this one out",
        detail: message(error),
        retry: () => void readIt(),
      })
    } finally {
      setBusy(null)
    }
  }, [idea])

  useEffect(() => {
    if (!asking && !idea.teardown && !busy && !failure) void readIt()
  }, [asking, idea.teardown, busy, failure, readIt])

  const make = async () => {
    setFailure(null)
    setBusy({
      words: asking ? 'Writing an answer in your Voice' : 'Writing a post in your Voice',
      hint: 'About 10 seconds',
      startedAt: Date.now(),
    })
    try {
      await (asking ? writeAnswer(idea) : makeOneLikeIt((await getIdea(idea.id)) ?? idea))
      go('approve')
    } catch (error) {
      setFailure({
        headline: asking ? "Lore couldn't write the answer" : "Lore couldn't write the post",
        detail: message(error),
        retry: () => void make(),
      })
      setBusy(null)
    }
  }

  const teardown = idea.teardown
  const panels: { label: string; text: string }[] = asking
    ? [
        { label: 'What they asked', text: idea.line },
        { label: 'Where', text: idea.url ? shortHost(idea.url) : idea.name },
        { label: 'Why it fits', text: idea.note ?? 'They want what you sell.' },
      ]
    : teardown
      ? [
          { label: 'Hook', text: teardown.hook },
          { label: 'Kind', text: kindLine(teardown.kind, teardown.angle) },
          { label: 'Why it works', text: teardown.why },
          { label: 'What to take', text: teardown.take },
        ]
      : [{ label: '', text: idea.line }]

  const side = busy ? (
    <Working text={busy.hint} startedAt={busy.startedAt} />
  ) : failure ? (
    <ErrorNote text={failure.detail} />
  ) : (
    <Helpers>
      <Helper onClick={back}>{asking ? 'Not now' : 'Just keep it'}</Helper>
      {idea.url && <Helper onClick={() => void platform().openUrl(idea.url!)}>{asking ? 'Open their post' : 'Open the link'}</Helper>}
      {!asking && teardown && (
        <Helper
          onClick={() => {
            handTo('studio', videoIdea(teardown))
            go('studio')
          }}
        >
          Make a video like it
        </Helper>
      )}
      {rival?.adLibraryUrl && <Helper onClick={() => void platform().openUrl(rival.adLibraryUrl!)}>See {shortName(rival.name)}'s ads</Helper>}
      {again && <Tag tone="quiet">Saved before</Tag>}
    </Helpers>
  )

  const headline = busy ? busy.words : failure ? failure.headline : asking ? 'Write them an answer' : 'Make one like it'
  const ready = asking || Boolean(teardown)

  return (
    <Scene>
      <div className="ideas-read">
        <div className="ideas-grid" data-shape="read">
          {panels.map((panel) => (
            <Plate key={panel.label} code={panel.label || undefined} className="ideas-plate">
              <p className="ideas-text">{panel.text}</p>
            </Plate>
          ))}
        </div>
        <p className="ideas-from">
          <span className="ideas-who">{shortName(idea.name)}</span>
          <span className="ideas-who">{SOURCE_WORDS[idea.source]}</span>
        </p>
      </div>
      <Dock side={side} headline={headline}>
        {failure && (
          <Button variant="quiet" onClick={back}>
            Back
          </Button>
        )}
        <Button variant="primary" size="big" disabled={Boolean(busy) || (!ready && !failure)} onClick={() => (failure ? failure.retry() : void make())}>
          {failure ? 'Try again' : asking ? 'Write an answer' : 'Make it'}
        </Button>
      </Dock>
    </Scene>
  )
}

type OriginFilter = Origin | 'all'
type SourceFilter = Source | 'all'

function AllIdeas({ ideas, rivals, back, pick }: { ideas: Idea[]; rivals: Rival[]; back: () => void; pick: (idea: Idea) => void }) {
  const [origin, setOrigin] = useState<OriginFilter>('all')
  const [source, setSource] = useState<SourceFilter>('all')

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      back()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [back])

  const sources = [...new Set(ideas.map((idea) => idea.source))]
  const rows = ideas.filter((idea) => (origin === 'all' || idea.origin === origin) && (source === 'all' || idea.source === source))

  return (
    <Page
      title="Every idea"
      actions={
        <Button variant="quiet" kbd="Esc" onClick={back}>
          Back
        </Button>
      }
    >
      <div className="ideas-filters">
        <div className="ideas-filter" role="group" aria-label="What kind">
          <Tabs<OriginFilter> value={origin} onChange={setOrigin} tabs={[{ id: 'all', label: 'All' }, ...ORIGINS.map((id) => ({ id, label: ORIGIN_WORDS[id] }))]} />
        </div>
        <Select<SourceFilter>
          label="Where from"
          value={source}
          onChange={setSource}
          options={[{ value: 'all', label: 'Everywhere' }, ...sources.map((value) => ({ value, label: SOURCE_WORDS[value] }))]}
        />
        {rivals.some((rival) => rival.adLibraryUrl) && (
          <div className="ideas-rival-ads">
            <span className="ui-label">Your rivals' ads</span>
            <Helpers>
              {rivals
                .filter((rival) => rival.adLibraryUrl)
                .map((rival) => (
                  <Helper key={rival.id} onClick={() => void platform().openUrl(rival.adLibraryUrl!)}>
                    {shortName(rival.name)}
                  </Helper>
                ))}
            </Helpers>
          </div>
        )}
      </div>
      {rows.length ? (
        <Plate className="ideas-table">
          <Table
            rowKey={(idea) => idea.id}
            rows={rows}
            onRowClick={pick}
            columns={[
              {
                key: 'kind',
                label: 'What',
                width: '15%',
                render: (idea) =>
                  idea.origin === 'outlier' && idea.outlier ? (
                    <span title={timesWords(idea.outlier)}>
                      <Tag tone="accent">{timesShort(idea.outlier)}</Tag>
                    </span>
                  ) : (
                    ORIGIN_WORDS[idea.origin]
                  ),
              },
              {
                key: 'name',
                label: 'Who',
                width: '18%',
                render: (idea) => shortName(idea.name),
              },
              {
                key: 'line',
                label: 'What it says',
                render: (idea) => <span className="ideas-line">{clip(idea.line, 120)}</span>,
              },
              {
                key: 'source',
                label: 'From',
                width: '12%',
                render: (idea) => SOURCE_WORDS[idea.source],
              },
              {
                key: 'when',
                label: 'When',
                width: '10%',
                align: 'right',
                render: (idea) => whenWords(idea.createdAt),
              },
            ]}
          />
        </Plate>
      ) : (
        <Empty title="Nothing here" />
      )}
    </Page>
  )
}
