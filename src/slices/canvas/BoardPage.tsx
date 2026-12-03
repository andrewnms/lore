import { useCallback, useEffect, useRef, useState, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from 'react'
import { Button, ErrorNote, Page, Working } from '../../ui'
import { addNotes, canEdit, changes, connect, editCard, loadBoard, moveCard, removeCard, removeLine, saveChanges, undo, writeFromCard, type Board, type BoardCard, type Line } from './board'

const CARD_W = 240
const ANCHOR_Y = 44

type Drag =
  | { type: 'card'; id: number; startX: number; startY: number; x: number; y: number; moved: boolean }
  | { type: 'pan'; startX: number; startY: number; viewX: number; viewY: number; moved: boolean }
  | { type: 'link'; from: number; x: number; y: number }

const KIND: Record<BoardCard['kind'], string> = { idea: 'Idea', draft: 'Post', note: 'Note' }
const textOf = (card: BoardCard) => (card.kind === 'draft' ? card.body : card.title)
const fieldOf = (card: BoardCard) => (card.kind === 'draft' ? 'body' : 'title')

export function BoardPage({ brandId, onBack }: { brandId: number; onBack: () => void }) {
  const [board, setBoard] = useState<Board | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [view, setView] = useState({ x: 40, y: 20, k: 0.85 })
  const [drag, setDrag] = useState<Drag | null>(null)
  const [selected, setSelected] = useState<{ card: number } | { line: Line } | null>(null)
  const [editing, setEditing] = useState<number | null>(null)
  const current = useRef<Board | null>(null)
  const surface = useRef<HTMLDivElement>(null)
  const space = useRef(false)
  const [writing, setWriting] = useState<{ startedAt: number; stop: AbortController } | null>(null)
  useEffect(() => () => writing?.stop.abort(), [writing])

  useEffect(() => {
    loadBoard(brandId).then(
      (loaded) => {
        current.current = loaded
        setBoard(loaded)
      },
      (e: unknown) => setError(e instanceof Error ? e.message : String(e)),
    )
  }, [brandId])

  const commit = useCallback(
    (next: Board) => {
      const before = current.current
      if (!before || next === before) return
      current.current = next
      setBoard(next)
      saveChanges(brandId, changes(before, next)).catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)))
    },
    [brandId],
  )

  const replace = (card: BoardCard) => {
    const now = current.current
    if (!now) return
    const next = { ...now, cards: now.cards.map((c) => (c.id === card.id ? card : c)) }
    current.current = next
    setBoard(next)
  }

  const world = (clientX: number, clientY: number) => {
    const box = surface.current?.getBoundingClientRect()
    return { x: (clientX - (box?.left ?? 0) - view.x) / view.k, y: (clientY - (box?.top ?? 0) - view.y) / view.k }
  }

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === ' ' && !(event.target as HTMLElement).closest('input, textarea')) space.current = event.type === 'keydown'
      if (event.type !== 'keydown' || (event.target as HTMLElement).closest('input, textarea')) return
      const now = current.current
      if (event.key === 'Escape') {
        event.preventDefault()
        return onBack()
      }
      if (!now) return
      if (event.key === 'z' && (event.metaKey || event.ctrlKey) && !event.shiftKey) {
        event.preventDefault()
        commit(undo(now))
      }
      if ((event.key === 'Delete' || event.key === 'Backspace') && selected) {
        event.preventDefault()
        commit('card' in selected ? removeCard(now, selected.card) : removeLine(now, selected.line))
        setSelected(null)
      }
    }
    document.addEventListener('keydown', onKey)
    document.addEventListener('keyup', onKey)
    return () => {
      document.removeEventListener('keydown', onKey)
      document.removeEventListener('keyup', onKey)
    }
  }, [commit, onBack, selected])

  useEffect(() => {
    const el = surface.current
    if (!el) return
    const onWheel = (event: WheelEvent) => {
      event.preventDefault()
      const box = el.getBoundingClientRect()
      setView((v) => {
        if (!event.ctrlKey && !event.metaKey) return { ...v, x: v.x - event.deltaX, y: v.y - event.deltaY }
        const k = Math.min(2.5, Math.max(0.2, v.k * Math.exp(-event.deltaY * 0.01)))
        const cx = event.clientX - box.left
        const cy = event.clientY - box.top
        return { k, x: cx - ((cx - v.x) * k) / v.k, y: cy - ((cy - v.y) * k) / v.k }
      })
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [board === null])

  const down = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || editing !== null) return
    const target = event.target as HTMLElement
    const handle = target.closest<HTMLElement>('[data-handle]')
    const cardEl = target.closest<HTMLElement>('[data-card]')
    const at = world(event.clientX, event.clientY)
    if (handle) return setDrag({ type: 'link', from: Number(handle.dataset.handle), ...at })
    if (cardEl && !space.current) {
      const card = board?.cards.find((c) => c.id === Number(cardEl.dataset.card))
      if (card) return setDrag({ type: 'card', id: card.id, startX: at.x - card.x, startY: at.y - card.y, x: card.x, y: card.y, moved: false })
    }
    if (target.closest('[data-line]')) return
    setDrag({ type: 'pan', startX: event.clientX, startY: event.clientY, viewX: view.x, viewY: view.y, moved: false })
  }

  const move = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!drag) return
    if (drag.type === 'pan') {
      const dx = event.clientX - drag.startX
      const dy = event.clientY - drag.startY
      setView((v) => ({ ...v, x: drag.viewX + dx, y: drag.viewY + dy }))
      if (!drag.moved && Math.hypot(dx, dy) > 3) setDrag({ ...drag, moved: true })
      return
    }
    const at = world(event.clientX, event.clientY)
    if (drag.type === 'link') return setDrag({ ...drag, ...at })
    const x = Math.round(at.x - drag.startX)
    const y = Math.round(at.y - drag.startY)
    const card = board?.cards.find((c) => c.id === drag.id)
    setDrag({ ...drag, x, y, moved: drag.moved || !card || Math.hypot(x - card.x, y - card.y) > 3 })
  }

  const up = (event: { clientX: number; clientY: number }) => {
    const now = current.current
    setDrag(null)
    if (!drag || !now) return
    if (drag.type === 'pan' && !drag.moved) setSelected(null)
    if (drag.type === 'card') {
      if (drag.moved) commit(moveCard(now, drag.id, drag.x, drag.y))
      setSelected({ card: drag.id })
    }
    if (drag.type === 'link') {
      const over = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>('[data-card]')
      if (over) commit(connect(now, drag.from, Number(over.dataset.card)))
    }
  }

  const newNote = async (event: ReactMouseEvent) => {
    if ((event.target as HTMLElement).closest('[data-card], [data-line]')) return
    const at = world(event.clientX, event.clientY)
    const [card] = await addNotes(brandId, [{ title: 'New note' }], { x: Math.round(at.x - CARD_W / 2), y: Math.round(at.y - 30) })
    const now = current.current
    if (!card || !now) return
    const next = { ...now, cards: [...now.cards, card] }
    current.current = next
    setBoard(next)
    setEditing(card.id)
  }

  const finishEdit = async (card: BoardCard, value: string | null) => {
    setEditing(null)
    if (value === null) return
    try {
      replace(await editCard(card, fieldOf(card), value))
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }

  const pickedCard = selected !== null && 'card' in selected ? selected.card : null

  const writeFrom = async (cardId: number) => {
    const now = current.current
    if (!now) return
    const stop = new AbortController()
    setWriting({ startedAt: Date.now(), stop })
    setError(null)
    try {
      const made = await writeFromCard(brandId, now, cardId, stop.signal)
      if (stop.signal.aborted) return
      if ('error' in made) return setError(made.error)
      const latest = current.current ?? now
      const next = { ...latest, cards: [...latest.cards, made.card], lines: [...latest.lines, made.line] }
      current.current = next
      setBoard(next)
      setSelected({ card: made.card.id })
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setWriting((w) => (w?.stop === stop ? null : w))
    }
  }

  const spot = (card: BoardCard) => (drag?.type === 'card' && drag.id === card.id ? { x: drag.x, y: drag.y } : { x: card.x, y: card.y })
  const byId = new Map(board?.cards.map((c) => [c.id, c]))
  const anchor = (id: number) => {
    const card = byId.get(id)
    if (!card) return null
    const p = spot(card)
    return { x: p.x + CARD_W / 2, y: p.y + ANCHOR_Y }
  }
  const isPicked = (line: Line) => selected !== null && 'line' in selected && selected.line.from === line.from && selected.line.to === line.to

  return (
    <Page
      title="Board"
      actions={
        <>
          {writing ? (
            <Button onClick={() => writing.stop.abort()}>Stop</Button>
          ) : (
            <Button variant="primary" disabled={pickedCard === null} onClick={() => pickedCard !== null && void writeFrom(pickedCard)}>
              Write from this
            </Button>
          )}
          <Button disabled={!board?.undo.length} kbd="⌘Z" onClick={() => current.current && commit(undo(current.current))}>
            Undo
          </Button>
          <Button onClick={onBack} kbd="Esc">
            Back
          </Button>
        </>
      }
    >
      {writing && <Working text="Writing a post" startedAt={writing.startedAt} />}
      {error && <ErrorNote title="Couldn't do that" text={error} />}
      {!board ? (
        !error && <Working text="Laying out your cards" />
      ) : (
        <div
          ref={surface}
          className="canvas-board"
          data-panning={drag?.type === 'pan' || undefined}
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={up}
          onPointerLeave={up}
          onDoubleClick={(event) => void newNote(event)}
        >
          {!board.cards.length && <p className="canvas-board-empty">Double-click anywhere to add a card</p>}
          <div className="canvas-world" style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.k})` }}>
            <svg className="canvas-lines" aria-hidden>
              {board.lines.map((line) => {
                const a = anchor(line.from)
                const b = anchor(line.to)
                if (!a || !b) return null
                const d = `M${a.x},${a.y} L${b.x},${b.y}`
                return (
                  <g key={`${line.from}-${line.to}`} data-line onClick={() => setSelected({ line })}>
                    <path d={d} className="canvas-line-hit" />
                    <path d={d} className="canvas-line" data-picked={isPicked(line) || undefined} />
                  </g>
                )
              })}
              {drag?.type === 'link' && (() => {
                const a = anchor(drag.from)
                return a && <path d={`M${a.x},${a.y} L${drag.x},${drag.y}`} className="canvas-line" data-picked />
              })()}
            </svg>
            {board.cards.map((card) => {
              const p = spot(card)
              const picked = selected !== null && 'card' in selected && selected.card === card.id
              return (
                <div
                  key={card.id}
                  className="canvas-card"
                  data-card={card.id}
                  data-kind={card.kind}
                  data-picked={picked || undefined}
                  style={{ left: p.x, top: p.y, width: CARD_W }}
                  onDoubleClick={(event) => {
                    event.stopPropagation()
                    if (canEdit(card, fieldOf(card))) setEditing(card.id)
                  }}
                >
                  {editing === card.id ? (
                    <CardEditor value={textOf(card)} onDone={(value) => void finishEdit(card, value)} />
                  ) : (
                    <>
                      {card.kind === 'draft' && card.title && <div className="canvas-card-title">{card.title}</div>}
                      <div className={card.kind === 'draft' ? 'canvas-card-body' : 'canvas-card-title'}>{textOf(card) || '…'}</div>
                    </>
                  )}
                  <div className="canvas-card-line">
                    <span>{KIND[card.kind]}</span>
                    <span>{[card.channel, card.status === 'waiting' ? null : card.status].filter(Boolean).join(' · ')}</span>
                  </div>
                  <span className="canvas-handle" data-handle={card.id} title="Drag to another card to join them" />
                </div>
              )
            })}
          </div>
        </div>
      )}
    </Page>
  )
}

function CardEditor({ value, onDone }: { value: string; onDone: (value: string | null) => void }) {
  const [text, setText] = useState(value)
  const done = useRef(false)
  const finish = (result: string | null) => {
    if (done.current) return
    done.current = true
    onDone(result)
  }
  return (
    <textarea
      className="canvas-editor"
      value={text}
      autoFocus
      rows={Math.min(10, Math.max(2, Math.ceil(text.length / 28)))}
      onChange={(event) => setText(event.target.value)}
      onPointerDown={(event) => event.stopPropagation()}
      onBlur={() => finish(text)}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.stopPropagation()
          finish(null)
        }
        if (event.key === 'Enter' && (event.metaKey || !event.shiftKey)) {
          event.preventDefault()
          finish(text)
        }
      }}
    />
  )
}
