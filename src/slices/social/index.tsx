import { useCallback, useEffect, useMemo, useState, type DragEvent } from 'react'
import { ArrowSquareOut, ChartBar, Plugs } from '@phosphor-icons/react'
import type { ScreenProps } from '../types'
import { useBrand } from '../../core/brands'
import { Button, Chip, Dock, Empty, ErrorNote, Field, Helper, Helpers, Meta, Note, Page, Plate, Scene, Select, Table, TextArea, Working } from '../../ui'
import { findChannels, type BufferChannel } from './buffer'
import { PLACE_IDS, PLACES, placeLabel, placeOf, type PlaceId } from './places'
import {
  addSpeaker,
  bufferToken,
  canMove,
  fanOut,
  fanoutPairs,
  listSpeakers,
  loadPosts,
  MAX_SPEAKERS,
  movePost,
  openByHand,
  planApproved,
  postedByHand,
  refreshPosts,
  removeSpeaker,
  sendPosts,
  stayNote,
  BRAND_SPEAKER,
  type Post,
  type SendResult,
  type Speaker,
} from './social'
import { addDays, dayKey, DAY_NAMES, startOfWeek, weekDays } from './week'
import './social.css'

type Job =
  | { kind: 'idle' }
  | { kind: 'sending'; done: number; total: number }
  | { kind: 'sent'; result: SendResult }
  | { kind: 'writing'; asked: number; speakers: number; startedAt: number }
  | { kind: 'written'; count: number; asked: number }
  | { kind: 'error'; title: string; text: string; retry: () => void }
  | { kind: 'asking'; post: Post }
  | { kind: 'stays'; post: Post }

type Link = { state: 'none' } | { state: 'looking' } | { state: 'found'; channels: BufferChannel[] } | { state: 'broken'; error: string }

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
const weekName = (offset: number) => (offset === 0 ? 'this week' : offset === 1 ? 'next week' : offset === -1 ? 'last week' : 'that week')
const message = (error: unknown) => (error instanceof Error ? error.message : String(error))
const STATE_WORDS: Partial<Record<Post['draft']['status'], string>> = { scheduled: 'In Buffer', sent: 'Sent', failed: "Didn't go" }
const firstLine = (text: string) => text.split('\n').find((line) => line.trim()) ?? text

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

export default function CalendarScreen({ go }: ScreenProps) {
  const { brand } = useBrand()
  const brandId = brand?.id ?? null
  const [view, setView] = useState<'week' | 'speakers' | 'fanout'>('week')
  const [offset, setOffset] = useState(0)
  const [at, setAt] = useState(() => (new Date().getDay() + 6) % 7)
  const [posts, setPosts] = useState<Post[] | null>(null)
  const [speakers, setSpeakers] = useState<Speaker[]>([])
  const [token, setToken] = useState<string | null>(null)
  const [link, setLink] = useState<Link>({ state: 'none' })
  const [loadError, setLoadError] = useState<string | null>(null)
  const [job, setJob] = useState<Job>({ kind: 'idle' })

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.metaKey || (event.target as HTMLElement).closest('input, textarea, select')) return
      if (event.key === 'ArrowRight') setAt((i) => Math.min(6, i + 1))
      if (event.key === 'ArrowLeft') setAt((i) => Math.max(0, i - 1))
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const reload = useCallback(async () => {
    if (brandId == null) return
    try {
      await planApproved(brandId, new Date())
      const [nextPosts, nextSpeakers] = await Promise.all([loadPosts(brandId), listSpeakers(brandId)])
      setPosts(nextPosts)
      setSpeakers(nextSpeakers)
      setLoadError(null)
    } catch (error) {
      setLoadError(message(error))
    }
  }, [brandId])

  const connect = useCallback(async () => {
    const saved = await bufferToken()
    setToken(saved)
    if (!saved) return setLink({ state: 'none' })
    setLink({ state: 'looking' })
    const found = await findChannels(saved)
    setLink(found.ok ? { state: 'found', channels: found.value } : { state: 'broken', error: found.error })
    if (found.ok && brandId != null && (await refreshPosts(brandId, saved).catch(() => 0)) > 0) await reload()
  }, [brandId, reload])

  useEffect(() => {
    void reload()
    void connect()
    const onFocus = () => {
      void reload()
      void connect()
    }
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  }, [reload, connect])

  const now = new Date()
  const days = useMemo(() => weekDays(addDays(startOfWeek(new Date()), offset * 7)), [offset])
  const todayKey = dayKey(now)
  const byDay = useMemo(() => {
    const map = new Map<string, Post[]>()
    for (const post of posts ?? []) if (post.at) map.set(dayKey(post.at), [...(map.get(dayKey(post.at)) ?? []), post])
    return map
  }, [posts])
  const weekPosts = days.flatMap((day) => byDay.get(dayKey(day)) ?? [])
  const activeDay = days[at]
  const activePosts = byDay.get(dayKey(activeDay)) ?? []
  const movable = activePosts.find(canMove)
  const byHand = activePosts.find((p) => canMove(p) && (placeOf(p.draft.channel) === 'x' || placeOf(p.draft.channel) === 'linkedin'))
  const toSend = (posts ?? []).filter((p) => canMove(p) && p.at)
  const failed = weekPosts.filter((p) => p.draft.status === 'failed')

  const act = async (title: string, work: () => Promise<unknown>) => {
    try {
      await work()
      await reload()
    } catch (error) {
      setJob({ kind: 'error', title, text: message(error), retry: () => setJob({ kind: 'idle' }) })
    }
  }

  const move = (post: Post, day: Date) => {
    if (!canMove(post)) return setJob({ kind: 'stays', post })
    void act('Could not move the post', () => movePost(post, day, new Date()))
  }

  const openIt = async (post: Post) => {
    try {
      await openByHand(post)
      setJob({ kind: 'asking', post })
    } catch (error) {
      setJob({ kind: 'error', title: 'Could not open it', text: message(error), retry: () => void openIt(post) })
    }
  }

  const send = async () => {
    if (!token || !posts) return
    setJob({ kind: 'sending', done: 0, total: toSend.length })
    try {
      const result = await sendPosts(posts, token, new Date(), (done, total) => setJob({ kind: 'sending', done, total }))
      await reload()
      setJob({ kind: 'sent', result })
    } catch (error) {
      setJob({ kind: 'error', title: 'Sending stopped', text: message(error), retry: () => void send() })
    }
  }

  const write = async (source: { text: string; fromDraftId: number | null }) => {
    if (brandId == null) return
    const who = speakers.length ? speakers : [BRAND_SPEAKER]
    setView('week')
    setJob({ kind: 'writing', asked: fanoutPairs(who).length, speakers: who.length, startedAt: Date.now() })
    try {
      const result = await fanOut(brandId, source, who)
      if (result.error) throw new Error(result.error)
      setJob({ kind: 'written', count: result.ids.length, asked: result.asked })
    } catch (error) {
      setJob({ kind: 'error', title: 'Could not write the posts', text: message(error), retry: () => void write(source) })
    }
  }

  const counts = new Map<string, number>()
  for (const post of weekPosts) {
    const who = post.draft.speaker ?? BRAND_SPEAKER.name
    counts.set(who, (counts.get(who) ?? 0) + 1)
  }
  const facts = [...counts.entries()].map(([who, n]) => [who === 'Founder' ? 'The founder' : who, n] as [string, number])

  if (view === 'speakers' && brandId != null) return <SpeakersPage brandId={brandId} facts={facts} week={weekName(offset)} onBack={() => (setView('week'), void reload())} />
  if (view === 'fanout') return <FanoutPage posts={posts ?? []} speakers={speakers} onBack={() => setView('week')} onWrite={write} />

  const chipNote =
    link.state === 'none'
      ? 'Not connected'
      : link.state === 'looking'
        ? 'Looking'
        : link.state === 'broken'
          ? "Can't reach it"
          : link.channels.length
            ? `${[...new Set(link.channels.map((c) => c.service))].map((s) => placeLabel(s === 'twitter' ? 'x' : s)).join(', ')}`
            : 'No accounts'

  const helpers = (
    <Helpers>
      <Helper onClick={() => (setOffset(offset === 0 ? 1 : 0), setJob({ kind: 'idle' }))}>{offset === 0 ? 'Next week' : 'This week'}</Helper>
      {movable && <Helper onClick={() => move(movable, addDays(activeDay, 1))}>Move to tomorrow</Helper>}
      <Helper onClick={() => setView('fanout')}>Turn into many</Helper>
      <Helper onClick={() => setView('speakers')} note={speakers.length ? String(speakers.length) : undefined}>
        Speakers
      </Helper>
    </Helpers>
  )
  const side = (extra?: JSX.Element) => (
    <div className="cal-side">
      {extra}
      {helpers}
    </div>
  )

  let dock: JSX.Element
  if (loadError) {
    dock = (
      <Dock side={side(<ErrorNote title="Could not read the calendar" text={loadError} />)} headline="Lore could not read your posts">
        <Button variant="primary" size="big" onClick={() => void reload()}>
          Try again
        </Button>
      </Dock>
    )
  } else if (!posts) {
    dock = (
      <Dock side={<Working text="Reading the week" />} headline="Getting the week ready">
        <Button variant="primary" size="big" disabled>
          Send them on time
        </Button>
      </Dock>
    )
  } else if (job.kind === 'sending') {
    dock = (
      <Dock side={<Working text={`${job.done} of ${job.total}`} />} headline="Sending to Buffer">
        <Button variant="primary" size="big" disabled>
          Sending
        </Button>
      </Dock>
    )
  } else if (job.kind === 'writing') {
    dock = (
      <Dock side={<Working text={`Writing for ${plural(job.speakers, 'speaker')}`} startedAt={job.startedAt} />} headline={`Writing ${plural(job.asked, 'post')} from one`}>
        <Button variant="primary" size="big" disabled>
          Writing
        </Button>
      </Dock>
    )
  } else if (job.kind === 'written') {
    dock = (
      <Dock side={side()} headline={`${plural(job.count, 'new post')} ${job.count === 1 ? 'waits' : 'wait'} for Check`}>
        <Button variant="primary" size="big" kbd="⌘6" onClick={() => go('approve')}>
          Check them
        </Button>
      </Dock>
    )
  } else if (job.kind === 'asking') {
    dock = (
      <Dock side={<Note>Post it in {placeLabel(job.post.draft.channel)}, then come back.</Note>} headline="Did you post it?">
        <Button size="big" onClick={() => setJob({ kind: 'idle' })}>
          Not yet
        </Button>
        <Button
          variant="primary"
          size="big"
          onClick={() => {
            setJob({ kind: 'idle' })
            void act('Could not mark it as posted', () => postedByHand(job.post))
          }}
        >
          Yes, I posted it
        </Button>
      </Dock>
    )
  } else if (job.kind === 'stays') {
    dock = (
      <Dock side={<Note>{stayNote(job.post)}.</Note>} headline={`It stays on ${(job.post.at ?? now).toLocaleDateString('en-GB', { weekday: 'long' })}`}>
        <Button variant="primary" size="big" onClick={() => setJob({ kind: 'idle' })}>
          OK
        </Button>
      </Dock>
    )
  } else if (job.kind === 'error') {
    dock = (
      <Dock side={side(<ErrorNote title={job.title} text={job.text} />)} headline={job.title}>
        <Button variant="primary" size="big" onClick={job.retry}>
          Try again
        </Button>
      </Dock>
    )
  } else if (!token && weekPosts.length > 0) {
    dock = (
      <Dock side={side()} headline={`${plural(weekPosts.length, 'post')} ${weekPosts.length === 1 ? 'goes' : 'go'} out ${weekName(offset)}`}>
        <Button variant="primary" size="big" onClick={() => go('settings')}>
          Connect Buffer first
        </Button>
      </Dock>
    )
  } else if (link.state === 'broken' && weekPosts.length > 0) {
    dock = (
      <Dock side={side(<ErrorNote title="Buffer said no" text={link.error} />)} headline="Buffer did not let Lore in">
        <Button variant="primary" size="big" onClick={() => go('settings')}>
          Fix it in Settings
        </Button>
      </Dock>
    )
  } else if (failed.length > 0) {
    dock = (
      <Dock
        side={side(<ErrorNote title={`${placeLabel(failed[0].draft.channel)}: ${firstLine(failed[0].draft.body).slice(0, 40)}`} text={failed[0].draft.reason ?? 'Buffer could not post it'} />)}
        headline={`${plural(failed.length, 'post')} didn't go out`}
      >
        <Button variant="primary" size="big" onClick={() => void send()}>
          Try again
        </Button>
      </Dock>
    )
  } else if (weekPosts.length === 0) {
    dock = (
      <Dock side={side()} headline={`Nothing goes out ${weekName(offset)}`}>
        <Button variant="primary" size="big" kbd="⌘6" onClick={() => go('approve')}>
          Check posts
        </Button>
      </Dock>
    )
  } else if (toSend.length === 0) {
    dock = (
      <Dock
        side={side()}
        headline={job.kind === 'sent' ? `${plural(job.result.scheduled, 'post')} wait in Buffer` : `All ${plural(weekPosts.length, 'post')} ${weekName(offset)} are in Buffer`}
      >
        <Button variant="primary" size="big" onClick={() => setView('fanout')}>
          Make more posts
        </Button>
      </Dock>
    )
  } else {
    dock = (
      <Dock side={side()} headline={`${plural(weekPosts.length, 'post')} ${weekPosts.length === 1 ? 'goes' : 'go'} out ${weekName(offset)}`}>
        <Button variant="primary" size="big" onClick={() => void send()} disabled={link.state === 'looking'}>
          Send them on time
        </Button>
      </Dock>
    )
  }

  const onDrop = (day: Date) => (event: DragEvent) => {
    event.preventDefault()
    const post = (posts ?? []).find((p) => p.draft.id === Number(event.dataTransfer.getData('text/plain')))
    if (post && dayKey(day) !== dayKey(post.at ?? now)) move(post, day)
  }

  return (
    <Scene
      chips={
        <>
          <Chip icon={Plugs} title="Buffer" note={chipNote} onClick={() => go('settings')} />
          {(!token || link.state === 'broken') && byHand && job.kind !== 'asking' && (
            <Chip icon={ArrowSquareOut} title={`Open it in ${placeLabel(byHand.draft.channel)}`} onClick={() => void openIt(byHand)} />
          )}
        </>
      }
      dock={dock}
    >
      {posts && !loadError && weekPosts.length === 0 && job.kind !== 'writing' && job.kind !== 'sending' ? (
        <Empty title="Empty week" />
      ) : (
        <div className="cal-week">
          {days.map((day, index) => {
            const list = byDay.get(dayKey(day)) ?? []
            const today = dayKey(day) === todayKey
            return (
              <div
                key={dayKey(day)}
                className="cal-day"
                data-picked={index === at || undefined}
                data-today={today || undefined}
                data-empty={list.length ? undefined : true}
                role="button"
                tabIndex={0}
                aria-pressed={index === at}
                onClick={() => setAt(index)}
                onFocus={() => setAt(index)}
                onDragOver={(event) => event.preventDefault()}
                onDrop={onDrop(day)}
              >
                <span className="cal-date">
                  {DAY_NAMES[day.getDay()]} {day.getDate()}
                </span>
                <div className="cal-posts">
                  {list.map((post) => (
                    <span
                      key={post.draft.id}
                      className="cal-post"
                      data-state={post.draft.status}
                      draggable={post.draft.status !== 'sent'}
                      onDragStart={(event) => event.dataTransfer.setData('text/plain', String(post.draft.id))}
                    >
                      <span className="cal-text">{post.draft.title ?? firstLine(post.draft.body)}</span>
                      <span className="cal-where">
                        {placeLabel(post.draft.channel)}
                        {STATE_WORDS[post.draft.status] && <span className="cal-state"> · {STATE_WORDS[post.draft.status]}</span>}
                      </span>
                    </span>
                  ))}
                </div>
              </div>
            )
          })}
        </div>
      )}
    </Scene>
  )
}

function SpeakersPage({ brandId, facts, week, onBack }: { brandId: number; facts: [string, number][]; week: string; onBack: () => void }) {
  const [list, setList] = useState<Speaker[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [name, setName] = useState('')
  const [role, setRole] = useState('')
  const [notes, setNotes] = useState('')
  const [places, setPlaces] = useState<PlaceId[]>(['x', 'linkedin'])
  useEsc(onBack)

  const load = useCallback(() => {
    listSpeakers(brandId).then(setList, (err: unknown) => setError(message(err)))
  }, [brandId])
  useEffect(load, [load])

  const add = async () => {
    try {
      await addSpeaker(brandId, { name, role, notes, places })
      setName('')
      setRole('')
      setNotes('')
      setPlaces(['x', 'linkedin'])
      setError(null)
      load()
    } catch (err) {
      setError(message(err))
    }
  }
  const full = (list?.length ?? 0) >= MAX_SPEAKERS
  const toggle = (place: PlaceId) => setPlaces((now) => (now.includes(place) ? now.filter((p) => p !== place) : [...now, place]))

  return (
    <Page
      title="Who is speaking"
      actions={
        <Button onClick={onBack} kbd="Esc">
          Back
        </Button>
      }
    >
      <div className="cal-pages">
        <Plate icon={ChartBar} code={`Posts ${week}`}>
          {facts.length ? <Meta items={facts} /> : <p className="cal-quiet">None yet</p>}
        </Plate>
        {error && <ErrorNote text={error} />}
        {list && list.length > 0 && (
          <Plate>
            <Table
              rows={list}
              rowKey={(s) => s.id}
              columns={[
                { key: 'name', label: 'Name', render: (s) => <span className="cal-name">{s.name}</span> },
                { key: 'role', label: 'Job', render: (s) => s.role || '–' },
                { key: 'notes', label: 'How they talk', render: (s) => s.notes || '–' },
                { key: 'places', label: 'Where they post', render: (s) => s.places.map((p) => PLACES[p].label).join(', ') || '–' },
                {
                  key: 'remove',
                  label: '',
                  align: 'right',
                  render: (s) => (
                    <Button variant="danger" onClick={() => void removeSpeaker(s.id).then(load)}>
                      Remove
                    </Button>
                  ),
                },
              ]}
            />
          </Plate>
        )}
        {full ? (
          <p className="cal-lead">Full. Remove one to add someone.</p>
        ) : (
          <Plate>
            <form
              className="cal-form"
              onSubmit={(event) => {
                event.preventDefault()
                void add()
              }}
            >
              <Field label="Name" value={name} placeholder={list?.length ? 'Mira' : 'The founder'} onChange={(e) => setName(e.target.value)} />
              <Field label="Job" value={role} placeholder="Designer" onChange={(e) => setRole(e.target.value)} />
              <TextArea label="How they talk" rows={3} value={notes} placeholder="Short and warm. Tells stories from the work." onChange={(e) => setNotes(e.target.value)} />
              <div className="cal-places" role="group" aria-label="Where they post">
                <span className="ui-label">Where they post</span>
                <div className="cal-place-row">
                  {PLACE_IDS.map((place) => (
                    <Button key={place} className="cal-place" aria-pressed={places.includes(place)} onClick={() => toggle(place)}>
                      {PLACES[place].label}
                    </Button>
                  ))}
                </div>
              </div>
              <div>
                <Button type="submit" variant="primary" disabled={!name.trim() || places.length === 0}>
                  Add {name.trim() || 'them'}
                </Button>
              </div>
            </form>
          </Plate>
        )}
      </div>
    </Page>
  )
}

function FanoutPage({ posts, speakers, onBack, onWrite }: { posts: Post[]; speakers: Speaker[]; onBack: () => void; onWrite: (source: { text: string; fromDraftId: number | null }) => void }) {
  const [from, setFrom] = useState('note')
  const [note, setNote] = useState('')
  useEsc(onBack)
  const picked = posts.find((p) => String(p.draft.id) === from)
  const who = speakers.length ? speakers : [BRAND_SPEAKER]
  const text = picked ? picked.draft.body : note
  const options = [
    { value: 'note', label: 'New note' },
    ...posts.map((p) => ({ value: String(p.draft.id), label: `${placeLabel(p.draft.channel)}: ${firstLine(p.draft.body).slice(0, 70)}` })),
  ]

  return (
    <Page
      title="Turn one post into many"
      actions={
        <Button onClick={onBack} kbd="Esc">
          Back
        </Button>
      }
    >
      <Plate>
        <div className="cal-form">
          <Select label="Start from" value={from} options={options} onChange={setFrom} />
          {picked ? (
            <p className="cal-source">{picked.draft.body}</p>
          ) : (
            <TextArea label="Launch note" rows={5} value={note} placeholder="What is new, who it is for, and the link." onChange={(e) => setNote(e.target.value)} />
          )}
          <Meta items={who.map((s) => [s.name, s.places.map((p) => PLACES[p].label).join(', ')] as [string, string])} />
          <div>
            <Button variant="primary" disabled={!text.trim()} onClick={() => onWrite({ text, fromDraftId: picked?.draft.id ?? null })}>
              Write {plural(fanoutPairs(who).length, 'post')}
            </Button>
          </div>
        </div>
      </Plate>
    </Page>
  )
}
