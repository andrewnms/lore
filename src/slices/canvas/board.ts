import { addDraft, editDraft, editDraftTitle, listDrafts } from '../../core/drafts'
import { platform } from '../../platform'
import { askFromCard, SLICE } from './ai'
import { swipeIdeas, updateIdea, winnerIdeas } from './ideas'

export type CardKind = 'idea' | 'draft' | 'note'

export interface BoardCard {
  id: number
  ref: string | null
  kind: CardKind
  title: string
  body: string
  channel: string | null
  speaker: string | null
  status: string | null
  x: number
  y: number
}

export interface Line {
  from: number
  to: number
}

type Undo = { type: 'move'; id: number; x: number; y: number } | { type: 'remove'; card: BoardCard; lines: Line[] } | { type: 'connect'; line: Line } | { type: 'unlink'; line: Line }

export interface Board {
  cards: BoardCard[]
  lines: Line[]
  undo: Undo[]
}

const UNDO_LIMIT = 50
const remember = (board: Board, step: Undo): Undo[] => [...board.undo, step].slice(-UNDO_LIMIT)
const sameLine = (a: Line, b: Line) => (a.from === b.from && a.to === b.to) || (a.from === b.to && a.to === b.from)

export function moveCard(board: Board, id: number, x: number, y: number): Board {
  const card = board.cards.find((c) => c.id === id)
  if (!card || (card.x === x && card.y === y)) return board
  return { ...board, cards: board.cards.map((c) => (c.id === id ? { ...c, x, y } : c)), undo: remember(board, { type: 'move', id, x: card.x, y: card.y }) }
}

export function connect(board: Board, from: number, to: number): Board {
  const line = { from, to }
  const known = (id: number) => board.cards.some((c) => c.id === id)
  if (from === to || !known(from) || !known(to) || board.lines.some((l) => sameLine(l, line))) return board
  return { ...board, lines: [...board.lines, line], undo: remember(board, { type: 'connect', line }) }
}

export function removeCard(board: Board, id: number): Board {
  const card = board.cards.find((c) => c.id === id)
  if (!card) return board
  const lines = board.lines.filter((l) => l.from === id || l.to === id)
  return {
    cards: board.cards.filter((c) => c.id !== id),
    lines: board.lines.filter((l) => !lines.includes(l)),
    undo: remember(board, { type: 'remove', card, lines }),
  }
}

export function removeLine(board: Board, line: Line): Board {
  const found = board.lines.find((l) => sameLine(l, line))
  if (!found) return board
  return { ...board, lines: board.lines.filter((l) => l !== found), undo: remember(board, { type: 'unlink', line: found }) }
}

export function undo(board: Board): Board {
  const step = board.undo.at(-1)
  if (!step) return board
  const rest = board.undo.slice(0, -1)
  switch (step.type) {
    case 'move':
      return { ...board, cards: board.cards.map((c) => (c.id === step.id ? { ...c, x: step.x, y: step.y } : c)), undo: rest }
    case 'remove':
      return { cards: [...board.cards, step.card], lines: [...board.lines, ...step.lines], undo: rest }
    case 'connect':
      return { ...board, lines: board.lines.filter((l) => !sameLine(l, step.line)), undo: rest }
    case 'unlink':
      return { ...board, lines: [...board.lines, step.line], undo: rest }
  }
}

export type Change =
  | { type: 'place'; id: number; x: number; y: number }
  | { type: 'hide'; id: number }
  | { type: 'show'; id: number; x: number; y: number }
  | { type: 'link'; line: Line }
  | { type: 'unlink'; line: Line }

export function changes(before: Board, after: Board): Change[] {
  const out: Change[] = []
  const old = new Map(before.cards.map((c) => [c.id, c]))
  const now = new Map(after.cards.map((c) => [c.id, c]))
  for (const card of before.cards) if (!now.has(card.id)) out.push({ type: 'hide', id: card.id })
  for (const card of after.cards) {
    const was = old.get(card.id)
    if (!was) out.push({ type: 'show', id: card.id, x: card.x, y: card.y })
    else if (was.x !== card.x || was.y !== card.y) out.push({ type: 'place', id: card.id, x: card.x, y: card.y })
  }
  for (const line of before.lines) if (!after.lines.some((l) => sameLine(l, line))) out.push({ type: 'unlink', line })
  for (const line of after.lines) if (!before.lines.some((l) => sameLine(l, line))) out.push({ type: 'link', line })
  return out
}

export async function saveChanges(brandId: number, list: Change[]): Promise<void> {
  const sql = platform().sql
  for (const change of list) {
    if (change.type === 'place') await sql.execute('UPDATE canvas_cards SET x = ?, y = ? WHERE id = ?', [change.x, change.y, change.id])
    if (change.type === 'hide') await sql.execute('UPDATE canvas_cards SET removed = 1 WHERE id = ?', [change.id])
    if (change.type === 'show') await sql.execute('UPDATE canvas_cards SET removed = 0, x = ?, y = ? WHERE id = ?', [change.x, change.y, change.id])
    if (change.type === 'link')
      await sql.execute('INSERT OR IGNORE INTO canvas_lines (brand_id, from_card, to_card) VALUES (?, ?, ?)', [brandId, change.line.from, change.line.to])
    if (change.type === 'unlink')
      await sql.execute('DELETE FROM canvas_lines WHERE (from_card = ? AND to_card = ?) OR (from_card = ? AND to_card = ?)', [
        change.line.from,
        change.line.to,
        change.line.to,
        change.line.from,
      ])
  }
}

type Row = Record<string, unknown>
type Source = Omit<BoardCard, 'id' | 'x' | 'y'>

const toCard = (row: Row): BoardCard => ({
  id: Number(row.id),
  ref: (row.ref as string | null) ?? null,
  kind: row.kind as CardKind,
  title: String(row.title ?? ''),
  body: String(row.body ?? ''),
  channel: (row.channel as string | null) ?? null,
  speaker: (row.speaker as string | null) ?? null,
  status: (row.status as string | null) ?? null,
  x: Number(row.x),
  y: Number(row.y),
})

export function place(kind: CardKind, index: number): { x: number; y: number } {
  if (kind === 'idea') return { x: 40, y: 40 + index * 120 }
  if (kind === 'draft') return { x: 380 + (index % 4) * 290, y: 40 + Math.floor(index / 4) * 230 }
  return { x: 1600 + (index % 6) * 260, y: 40 + Math.floor(index / 6) * 150 }
}

async function sources(brandId: number): Promise<Source[]> {
  const [own, winners, swipes, drafts] = await Promise.all([
    platform().sql.select<Row>('SELECT id, text FROM canvas_ideas WHERE brand_id = ? ORDER BY id', [brandId]),
    winnerIdeas(brandId),
    swipeIdeas(brandId),
    listDrafts({ brandId, limit: 300 }),
  ])
  const base = { body: '', channel: null, speaker: null, status: null }
  return [
    ...own.map((row): Source => ({ ...base, ref: `idea:${row.id}`, kind: 'idea', title: String(row.text) })),
    ...[...winners, ...swipes].map((one): Source => ({ ...base, ref: one.key, kind: 'idea', title: one.text })),
    ...drafts.reverse().map((d): Source => ({ ref: `draft:${d.id}`, kind: 'draft', title: d.title ?? '', body: d.body, channel: d.channel, speaker: d.speaker, status: d.status })),
  ]
}

const COLUMNS = ['brand_id', 'ref', 'kind', 'title', 'body', 'channel', 'speaker', 'status', 'x', 'y'] as const

async function insertCards(brandId: number, cards: Omit<BoardCard, 'id'>[]): Promise<void> {
  for (let i = 0; i < cards.length; i += 80) {
    const chunk = cards.slice(i, i + 80)
    await platform().sql.execute(
      `INSERT OR IGNORE INTO canvas_cards (${COLUMNS.join(', ')}) VALUES ${chunk.map(() => `(${COLUMNS.map(() => '?').join(', ')})`).join(', ')}`,
      chunk.flatMap((c) => [brandId, c.ref, c.kind, c.title, c.body, c.channel, c.speaker, c.status, c.x, c.y]),
    )
  }
}

export async function loadBoard(brandId: number): Promise<Board> {
  const sql = platform().sql
  const known = new Map((await sql.select<Row>('SELECT * FROM canvas_cards WHERE brand_id = ?', [brandId])).map((row) => [String(row.ref), toCard(row)]))
  const counts: Record<CardKind, number> = { idea: 0, draft: 0, note: 0 }
  for (const card of known.values()) counts[card.kind] += 1
  const fresh: Omit<BoardCard, 'id'>[] = []
  for (const source of await sources(brandId)) {
    const card = source.ref ? known.get(source.ref) : undefined
    if (!card) {
      fresh.push({ ...source, ...place(source.kind, counts[source.kind]++) })
    } else if (card.title !== source.title || card.body !== source.body || card.status !== source.status) {
      await sql.execute('UPDATE canvas_cards SET title = ?, body = ?, status = ?, channel = ?, speaker = ? WHERE id = ?', [
        source.title,
        source.body,
        source.status,
        source.channel,
        source.speaker,
        card.id,
      ])
    }
  }
  await insertCards(brandId, fresh)
  const cards = (await sql.select<Row>('SELECT * FROM canvas_cards WHERE brand_id = ? AND removed = 0 ORDER BY id', [brandId])).map(toCard)
  const shown = new Set(cards.map((c) => c.id))
  const lines = (await sql.select<Row>('SELECT from_card, to_card FROM canvas_lines WHERE brand_id = ?', [brandId]))
    .map((row) => ({ from: Number(row.from_card), to: Number(row.to_card) }))
    .filter((l) => shown.has(l.from) && shown.has(l.to))
  return { cards, lines, undo: [] }
}

export type NoteRow = Partial<Pick<BoardCard, 'title' | 'body' | 'channel' | 'speaker'>>

export async function addNotes(brandId: number, rows: NoteRow[], at?: { x: number; y: number }): Promise<BoardCard[]> {
  if (!rows.length) return []
  const sql = platform().sql
  const [{ count }] = await sql.select<Row>("SELECT COUNT(*) AS count FROM canvas_cards WHERE brand_id = ? AND kind = 'note'", [brandId])
  const [{ last }] = await sql.select<Row>('SELECT COALESCE(MAX(id), 0) AS last FROM canvas_cards')
  await insertCards(
    brandId,
    rows.map((row, i) => ({
      ref: null,
      kind: 'note',
      title: row.title ?? '',
      body: row.body ?? '',
      channel: row.channel || null,
      speaker: row.speaker || null,
      status: null,
      ...(at && rows.length === 1 ? at : place('note', Number(count) + i)),
    })),
  )
  return (await sql.select<Row>('SELECT * FROM canvas_cards WHERE brand_id = ? AND id > ? ORDER BY id', [brandId, Number(last)])).map(toCard)
}

export type EditField = 'title' | 'body' | 'channel' | 'speaker'

export function canEdit(card: BoardCard, field: EditField): boolean {
  if (card.kind === 'note') return true
  if (card.kind === 'idea') return field === 'title' && (card.ref?.startsWith('idea:') ?? false)
  return (field === 'body' || field === 'title') && card.status === 'waiting'
}

export async function editCard(card: BoardCard, field: EditField, value: string): Promise<BoardCard> {
  if (!canEdit(card, field) || card[field] === value) return card
  const [source, id] = (card.ref ?? '').split(':')
  if (source === 'idea') await updateIdea(Number(id), value)
  if (source === 'draft' && field === 'title') await editDraftTitle(Number(id), value)
  if (source === 'draft' && field === 'body') await editDraft(Number(id), value, 'edited on the Plan table')
  const stored = field === 'channel' || field === 'speaker' ? value.trim() || null : source === 'draft' && field === 'title' ? value.trim() : value
  await platform().sql.execute(`UPDATE canvas_cards SET ${field} = ? WHERE id = ?`, [stored, card.id])
  return { ...card, [field]: stored }
}

export async function writeFromCard(brandId: number, board: Board, cardId: number, signal?: AbortSignal): Promise<{ card: BoardCard; line: Line } | { error: string }> {
  const card = board.cards.find((c) => c.id === cardId)
  if (!card) return { error: 'That card is gone' }
  const joined = board.lines.flatMap((l) => (l.from === cardId ? [l.to] : l.to === cardId ? [l.from] : [])).flatMap((id) => board.cards.filter((c) => c.id === id))
  const answer = await askFromCard(brandId, card, joined, signal)
  if (signal?.aborted) return { error: 'stopped' }
  const post = answer.value?.[0]
  if (!post) return { error: answer.error ?? 'Lore gave no post' }
  const draftId = await addDraft({
    brandId,
    slice: SLICE,
    kind: 'post',
    channel: post.channel,
    speaker: post.channel === 'linkedin' ? 'Founder' : null,
    title: post.title,
    body: post.body,
    payload: { fromIdea: post.idea, why: post.why, receiptId: answer.receiptId },
  })
  const sql = platform().sql
  const [{ count }] = await sql.select<Row>("SELECT COUNT(*) AS count FROM canvas_cards WHERE brand_id = ? AND kind = 'draft'", [brandId])
  const at = place('draft', Number(count))
  const { lastInsertId } = await sql.execute(
    `INSERT INTO canvas_cards (${COLUMNS.join(', ')}) VALUES (${COLUMNS.map(() => '?').join(', ')})`,
    [brandId, `draft:${draftId}`, 'draft', post.title, post.body, post.channel, post.channel === 'linkedin' ? 'Founder' : null, 'waiting', at.x, at.y],
  )
  const [row] = await sql.select<Row>('SELECT * FROM canvas_cards WHERE id = ?', [Number(lastInsertId)])
  const made = toCard(row)
  const line = { from: card.id, to: made.id }
  await saveChanges(brandId, [{ type: 'link', line }])
  return { card: made, line }
}
