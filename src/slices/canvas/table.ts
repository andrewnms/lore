import type { NoteRow } from './board'

export function visibleRange(scrollTop: number, viewHeight: number, rowHeight: number, total: number, overscan = 6): { start: number; end: number } {
  if (total <= 0 || rowHeight <= 0) return { start: 0, end: 0 }
  const first = Math.floor(Math.max(0, scrollTop) / rowHeight)
  const count = Math.ceil(Math.max(0, viewHeight) / rowHeight) + 1
  const start = Math.max(0, Math.min(total - 1, first) - overscan)
  return { start, end: Math.min(total, first + count + overscan) }
}

export function splitCells(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false
  const clean = text.replace(/\r\n?/g, '\n')
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i]
    if (quoted) {
      if (ch === '"' && clean[i + 1] === '"') {
        cell += '"'
        i++
      } else if (ch === '"') quoted = false
      else cell += ch
    } else if (ch === '"' && cell === '') quoted = true
    else if (ch === '\t') {
      row.push(cell)
      cell = ''
    } else if (ch === '\n') {
      row.push(cell)
      rows.push(row)
      row = []
      cell = ''
    } else cell += ch
  }
  if (cell !== '' || row.length) {
    row.push(cell)
    rows.push(row)
  }
  return rows.filter((r) => r.some((c) => c.trim()))
}

const FIELDS: Record<string, keyof NoteRow> = {
  title: 'title',
  name: 'title',
  idea: 'title',
  text: 'body',
  body: 'body',
  post: 'body',
  channel: 'channel',
  speaker: 'speaker',
  who: 'speaker',
}
const ORDER: (keyof NoteRow)[] = ['title', 'body', 'channel', 'speaker']

export function parsePaste(text: string): NoteRow[] {
  const rows = splitCells(text)
  if (!rows.length) return []
  const head = rows[0].map((cell) => FIELDS[cell.trim().toLowerCase()])
  const named = head.some(Boolean)
  const fields = named ? head : ORDER
  return (named ? rows.slice(1) : rows).map((cells) => {
    const note: NoteRow = {}
    cells.forEach((cell, i) => {
      const field = fields[i]
      if (field && cell.trim()) note[field] = cell.trim()
    })
    if (note.channel) note.channel = note.channel.toLowerCase()
    return note
  })
}

export function isTablePaste(text: string): boolean {
  return /[\t\n]/.test(text.trim())
}
