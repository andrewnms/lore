import { useCallback, useEffect, useRef, useState } from 'react'
import { useBrand } from '../../core/brands'
import type { ScreenId } from '../types'
import { Ask, Button, Dock, Empty, ErrorNote, Helper, Helpers, Meta, Plate, Row, Rows, Scene, Tag, Working } from '../../ui'
import { askSamples, channelLabel, SAMPLES, shortLabel, WEEK, type Post } from './ai'
import { BoardPage } from './BoardPage'
import { addIdea, loadIdeas, startIdeas, type Idea } from './ideas'
import { TablePage } from './TablePage'
import { makeRest, week, type WeekAction, type WeekState } from './week'
import './canvas.css'

type Load = { state: 'loading' } | { state: 'starting'; startedAt: number } | { state: 'ready' } | { state: 'error'; error: string }

export default function PlanScreen({ go }: { go: (id: ScreenId) => void }) {
  const { brand } = useBrand()
  const brandId = brand?.id ?? null
  const [view, setView] = useState<'plan' | 'board' | 'table'>('plan')
  const [ideas, setIdeas] = useState<Idea[]>([])
  const [load, setLoad] = useState<Load>({ state: 'loading' })
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [adding, setAdding] = useState(false)
  const [text, setText] = useState('')
  const [plan, setPlan] = useState<WeekState>({ phase: 'pick' })
  const [startedAt, setStartedAt] = useState(0)
  const run = useRef(0)
  const running = useRef<AbortController | null>(null)

  const refresh = useCallback(async (id: number, pickNew?: string) => {
    const list = await loadIdeas(id)
    setIdeas(list)
    setPicked((old) => {
      const keep = new Set([...old].filter((key) => list.some((one) => one.key === key)))
      if (!keep.size && !pickNew) list.slice(0, SAMPLES).forEach((one) => keep.add(one.key))
      const added = pickNew ? list.find((one) => one.text === pickNew) : undefined
      if (added) keep.add(added.key)
      return keep
    })
    return list
  }, [])

  const begin = useCallback(
    async (id: number) => {
      setLoad({ state: 'loading' })
      try {
        if ((await refresh(id)).length) return setLoad({ state: 'ready' })
        setLoad({ state: 'starting', startedAt: Date.now() })
        const error = await startIdeas(id)
        if (error) return setLoad({ state: 'error', error })
        await refresh(id)
        setLoad({ state: 'ready' })
      } catch (error) {
        setLoad({ state: 'error', error: error instanceof Error ? error.message : String(error) })
      }
    },
    [refresh],
  )

  useEffect(() => () => running.current?.abort(), [])

  useEffect(() => {
    run.current++
    running.current?.abort()
    setPlan({ phase: 'pick' })
    setPicked(new Set())
    if (brandId !== null) void begin(brandId)
  }, [brandId, begin])

  const apply = (action: WeekAction) => setPlan((state) => week(state, action))

  const kick = (next: WeekState) => {
    if (brandId === null) return
    const me = ++run.current
    running.current?.abort()
    const stop = new AbortController()
    running.current = stop
    const live = () => run.current === me && !stop.signal.aborted
    setStartedAt(Date.now())
    if (next.phase === 'sampling') {
      void askSamples(brandId, next.ideas, next.rejected.map((p) => p.body), stop.signal).then((answer) => {
        if (!live()) return
        apply(answer.value ? { type: 'samples', samples: answer.value } : { type: 'fail', error: answer.error ?? 'Lore gave no samples' })
      })
    }
    if (next.phase === 'making') {
      makeRest(brandId, next, { signal: stop.signal, onMade: (made) => live() && apply({ type: 'made', made }) }).then(
        (result) => {
          if (!live() || result.stopped) return
          apply(result.error ? { type: 'fail', error: result.error } : { type: 'finish' })
        },
        (error: unknown) => live() && apply({ type: 'fail', error: error instanceof Error ? error.message : String(error) }),
      )
    }
  }

  const step = (action: WeekAction) => {
    const next = week(plan, action)
    if (next === plan) return
    setPlan(next)
    if ((next.phase === 'sampling' && plan.phase !== 'sampling') || (next.phase === 'making' && plan.phase !== 'making')) kick(next)
  }

  const stop = () => {
    run.current++
    running.current?.abort()
    apply({ type: 'stop' })
  }

  const toggle = (key: string) => {
    const next = new Set(picked)
    if (!next.delete(key)) next.add(key)
    setPicked(next)
  }

  const save = async () => {
    if (brandId === null || !text.trim()) return
    await addIdea(brandId, text)
    await refresh(brandId, text.replace(/\s+/g, ' ').trim())
    setText('')
    setAdding(false)
    setLoad({ state: 'ready' })
  }

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || view !== 'plan') return
      if (adding) setAdding(false)
      else if (plan.phase === 'samples' || plan.phase === 'done' || plan.phase === 'stopped' || plan.phase === 'error') setPlan({ phase: 'pick' })
      else return
      event.preventDefault()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [adding, plan.phase, view])

  if (brandId === null)
    return (
      <Scene
        dock={
          <Dock headline="Add your brand first">
            <Button variant="primary" size="big" onClick={() => go('drop')}>
              Add a brand
            </Button>
          </Dock>
        }
      >
        <Empty title="No brand yet" />
      </Scene>
    )

  const back = () => {
    setView('plan')
    void refresh(brandId)
  }
  if (view === 'board') return <BoardPage brandId={brandId} onBack={back} />
  if (view === 'table') return <TablePage brandId={brandId} onBack={back} />

  const helpers = (
    <Helpers>
      <Helper onClick={() => setAdding(true)}>Add an idea</Helper>
      <Helper onClick={() => setView('board')}>Board view</Helper>
      <Helper onClick={() => setView('table')}>Table view</Helper>
    </Helpers>
  )

  if (adding)
    return (
      <Scene
        dock={
          <Dock side={<Helpers><Helper onClick={() => setAdding(false)}>Back</Helper></Helpers>}>
            <Ask value={text} onChange={setText} onSubmit={() => void save()} placeholder="Type your idea" button="Add it" autoFocus />
          </Dock>
        }
      >
        <IdeaRows ideas={ideas} picked={picked} onToggle={toggle} />
      </Scene>
    )

  if (plan.phase === 'pick') {
    if (load.state !== 'ready' || !ideas.length)
      return (
        <Scene
          dock={
            <Dock
              side={
                load.state === 'error' ? (
                  <div className="canvas-side">
                    <ErrorNote text={load.error} />
                    {helpers}
                  </div>
                ) : (
                  <Working text={load.state === 'starting' ? 'Reading your Lore' : 'Opening your ideas'} startedAt={load.state === 'starting' ? load.startedAt : undefined} />
                )
              }
              headline={load.state === 'error' ? "Couldn't think of ideas" : 'Thinking of ideas'}
            >
              <Button variant="primary" size="big" disabled={load.state !== 'error'} onClick={() => void begin(brandId)}>
                {load.state === 'error' ? 'Try again' : 'Make a week of posts'}
              </Button>
            </Dock>
          }
        >
          <Empty title={load.state === 'error' ? 'No ideas yet' : 'Ideas coming'} />
        </Scene>
      )
    const chosen = ideas.filter((one) => picked.has(one.key))
    return (
      <Scene
        dock={
          <Dock
            side={
              <div className="canvas-side">
                <Meta items={[['Picked', `${chosen.length} of ${ideas.length}`]]} />
                {helpers}
              </div>
            }
            headline={chosen.length ? 'Pick the ideas you like' : 'Tap an idea to pick it'}
          >
            <Button variant="primary" size="big" disabled={!chosen.length} onClick={() => step({ type: 'start', ideas: chosen.map((one) => one.text) })}>
              Make a week of posts
            </Button>
          </Dock>
        }
      >
        <IdeaRows ideas={ideas} picked={picked} onToggle={toggle} />
      </Scene>
    )
  }

  if (plan.phase === 'sampling')
    return (
      <Scene
        dock={
          <Dock side={<Working text={`${SAMPLES} samples`} startedAt={startedAt} />} headline="Writing samples">
            <Button variant="primary" size="big" onClick={stop}>
              Stop
            </Button>
          </Dock>
        }
      >
        <div className="canvas-posts">
          {Array.from({ length: SAMPLES }, (_, i) => (
            <Plate key={i} className="canvas-post">
              <p className="canvas-post-wait">Writing</p>
            </Plate>
          ))}
        </div>
      </Scene>
    )

  if (plan.phase === 'samples')
    return (
      <Scene
        dock={
          <Dock headline="Do these look right?">
            <Button onClick={() => step({ type: 'again' })}>No, try again</Button>
            <Button variant="primary" size="big" onClick={() => step({ type: 'approve' })}>
              Yes, make the rest
            </Button>
          </Dock>
        }
      >
        <Posts posts={plan.samples} />
      </Scene>
    )

  if (plan.phase === 'error')
    return (
      <Scene
        dock={
          <Dock side={<ErrorNote text={plan.error} />} headline={plan.retry.phase === 'sampling' ? "Couldn't write the samples" : 'Stopped partway'}>
            <Button onClick={() => setPlan({ phase: 'pick' })}>Back to ideas</Button>
            <Button variant="primary" size="big" onClick={() => step({ type: 'retry' })}>
              Try again
            </Button>
          </Dock>
        }
      >
        {plan.retry.phase === 'making' && plan.retry.made.length ? (
          <Posts posts={plan.retry.made.map((m) => m.post)} />
        ) : (
          <Empty title="No posts yet" />
        )}
      </Scene>
    )

  const made = plan.made
  const count = made.length
  return (
    <Scene
      dock={
        plan.phase === 'making' ? (
          <Dock
            side={
              <div className="canvas-side">
                <Meta items={[['Done', `${count} of ${WEEK}`]]} />
                <Working text={count < WEEK ? `Writing post ${count + 1}` : 'Saving'} startedAt={startedAt} />
              </div>
            }
            headline="Writing the rest of the week"
          >
            <Button variant="primary" size="big" onClick={stop}>
              Stop
            </Button>
          </Dock>
        ) : (
          <Dock
            side={
              <Helpers>
                {plan.phase === 'stopped' && <Helper onClick={() => step({ type: 'resume' })}>Keep going</Helper>}
                <Helper onClick={() => setPlan({ phase: 'pick' })}>Plan more</Helper>
              </Helpers>
            }
            headline={plan.phase === 'stopped' ? `Stopped. ${count} ready to check` : `${count} posts ready to check`}
          >
            <Button variant="primary" size="big" disabled={!count} onClick={() => go('approve')}>
              Check them
            </Button>
          </Dock>
        )
      }
    >
      {count ? <Posts posts={made.map((m) => m.post)} /> : <Empty title="Stopped" />}
    </Scene>
  )
}

const PROVEN = new Set(['Did great', 'Best post'])

function IdeaRows({ ideas, picked, onToggle }: { ideas: Idea[]; picked: Set<string>; onToggle: (key: string) => void }) {
  return (
    <Rows>
      {ideas.map((one) => (
        <Row
          key={one.key}
          label={one.label}
          code={<Tag tone={PROVEN.has(one.code) ? 'accent' : 'quiet'}>{one.code}</Tag>}
          picked={picked.has(one.key)}
          onClick={() => onToggle(one.key)}
        />
      ))}
    </Rows>
  )
}

function Posts({ posts }: { posts: Post[] }) {
  return (
    <div className="canvas-posts">
      {posts.map((post, i) => (
        <Plate key={i} className="canvas-post">
          {post.title && <h3 className="canvas-post-title">{post.title}</h3>}
          <p className="canvas-post-body">{post.body}</p>
          <p className="canvas-post-from" title={post.idea}>{`${channelLabel(post.channel)} · ${shortLabel(post.idea, 4)}`}</p>
        </Plate>
      ))}
    </div>
  )
}
