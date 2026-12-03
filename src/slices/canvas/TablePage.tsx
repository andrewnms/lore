import { useEffect, useRef, useState, type ClipboardEvent } from 'react'
import { Button, ErrorNote, Note, Page, Working } from '../../ui'
import { addNotes, canEdit, editCard, loadBoard, type BoardCard, type EditField } from './board'
import { isTablePaste, parsePaste, visibleRange } from './table'

const ROW = 44
const KIND: Record<BoardCard['kind'], string> = { idea: 'Idea', draft: 'Post', note: 'Note' }
const COLUMNS: { key: 'kind' | EditField | 'status'; label: string }[] = [
  { key: 'kind', label: 'Kind' },
  { key: 'title', label: 'Title' },
  { key: 'body', label: 'Text' },
  { key: 'channel', label: 'Channel' },
  { key: 'speaker', label: 'Speaker' },
  { key: 'status', label: 'Status' },
]

export function TablePage({ brandId, onBack }: { brandId: number; onBack: () => void }) {
  const [rows, setRows] = useState<BoardCard[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [note, setNote] = useState<string | null>(null)
  const [scroll, setScroll] = useState({ top: 0, height: 600 })
  const box = useRef<HTMLDivElement>(null)

  useEffect(() => {
    loadBoard(brandId).then(
      (board) => setRows(board.cards),
      (e: unknown) => setError(e instanceof Error ? e.message : String(e)),
    )
  }, [brandId])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || (event.target as HTMLElement).closest('input, textarea')) return
      event.preventDefault()
      onBack()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onBack])

  useEffect(() => {
    const el = box.current
    if (!el) return
    const size = () => setScroll((s) => ({ ...s, height: el.clientHeight }))
    size()
    const observer = new ResizeObserver(size)
    observer.observe(el)
    return () => observer.disconnect()
  }, [rows === null])

  const fail = (e: unknown) => setError(e instanceof Error ? e.message : String(e))

  const add = async (list: Parameters<typeof addNotes>[1]) => {
    try {
      const made = await addNotes(brandId, list)
      setRows((old) => [...(old ?? []), ...made])
      setNote(made.length === 1 ? 'Added 1 row' : `Added ${made.length} rows`)
      box.current?.scrollTo({ top: box.current.scrollHeight })
    } catch (e) {
      fail(e)
    }
  }

  const onPaste = (event: ClipboardEvent<HTMLDivElement>) => {
    const text = event.clipboardData.getData('text/plain')
    if (!isTablePaste(text)) return
    event.preventDefault()
    void add(parsePaste(text))
  }

  const save = async (card: BoardCard, field: EditField, value: string) => {
    try {
      const next = await editCard(card, field, value)
      if (next !== card) setRows((old) => old?.map((c) => (c.id === card.id ? next : c)) ?? null)
    } catch (e) {
      fail(e)
    }
  }

  const { start, end } = visibleRange(scroll.top, scroll.height, ROW, rows?.length ?? 0)

  return (
    <Page
      title="Table"
      actions={
        <>
          <Button onClick={() => void add([{}])}>Add a row</Button>
          <Button onClick={onBack} kbd="Esc">
            Back
          </Button>
        </>
      }
    >
      {note && <Note>{note}</Note>}
      {error && <ErrorNote title="Couldn't save that" text={error} />}
      {!rows ? (
        !error && <Working text="Opening your cards" />
      ) : (
        <div className="canvas-table" onPaste={onPaste}>
          <div className="canvas-table-row canvas-table-head">
            {COLUMNS.map((column) => (
              <span key={column.key}>{column.label}</span>
            ))}
          </div>
          <div ref={box} className="canvas-table-body" tabIndex={0} onScroll={(event) => setScroll({ top: event.currentTarget.scrollTop, height: event.currentTarget.clientHeight })}>
            <div style={{ height: rows.length * ROW, position: 'relative' }}>
              {rows.slice(start, end).map((card, i) => (
                <div key={card.id} className="canvas-table-row" style={{ top: (start + i) * ROW, height: ROW }}>
                  {COLUMNS.map((column) =>
                    column.key === 'kind' ? (
                      <span key="kind" className="canvas-cell-fixed">{KIND[card.kind]}</span>
                    ) : column.key === 'status' ? (
                      <span key="status" className="canvas-cell-fixed">{card.status ?? ''}</span>
                    ) : canEdit(card, column.key) ? (
                      <textarea
                        key={`${column.key}-${card[column.key] ?? ''}`}
                        className="canvas-cell"
                        rows={1}
                        defaultValue={card[column.key] ?? ''}
                        aria-label={column.label}
                        onBlur={(event) => void save(card, column.key as EditField, event.target.value)}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter' && !event.shiftKey) {
                            event.preventDefault()
                            event.currentTarget.blur()
                          }
                          if (event.key === 'Escape') {
                            event.currentTarget.value = card[column.key as EditField] ?? ''
                            event.currentTarget.blur()
                          }
                        }}
                      />
                    ) : (
                      <span key={column.key} className="canvas-cell-fixed" title={card[column.key] ?? ''}>
                        {card[column.key] ?? ''}
                      </span>
                    ),
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </Page>
  )
}
