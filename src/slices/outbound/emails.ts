import { askJson } from '../../core/ai'
import { getBrand } from '../../core/brands'
import { addDraft, assertApproved, listDrafts, type Draft } from '../../core/drafts'
import { listLinks, trackedLink, withUtm } from '../../core/links'
import { readLore } from '../../core/lore'
import { isRecord, readList, readNumber, readString } from '../../core/read'
import { platform } from '../../platform'
import { parseCsv, slug, toCsv } from './csv'
import { findNeverSay, neverSayPhrases } from '../../core/never'

export const SLICE = 'outbound'
export const STEP_NAMES = ['Hello', 'Proof', 'Nudge', 'Bye'] as const
export const STEP_DAYS = [1, 3, 6, 10]
export const FOLLOW_UPS = [
  { step: 5, key: 'noAnswer', name: 'No answer', line: 'If they never answer' },
  { step: 6, key: 'notNow', name: 'Not now', line: 'If they say not now' },
] as const

export interface Email {
  subject: string
  body: string
}

export interface Sequence {
  emails: (Email & { name: string; day: number })[]
  noAnswer: Email
  notNow: Email
}

const emailSchema = {
  type: 'object',
  required: ['subject', 'body'],
  properties: { subject: { type: 'string' }, body: { type: 'string' } },
}

export const SEQUENCE_SCHEMA = {
  type: 'object',
  required: ['emails', 'noAnswer', 'notNow'],
  properties: {
    emails: {
      type: 'array',
      minItems: 4,
      maxItems: 4,
      items: { ...emailSchema, required: ['day', 'subject', 'body'], properties: { ...emailSchema.properties, day: { type: 'number' } } },
    },
    noAnswer: emailSchema,
    notNow: emailSchema,
  },
}

const TAGS: Record<string, string> = {
  name: '{{name}}',
  first_name: '{{name}}',
  firstname: '{{name}}',
  'first name': '{{name}}',
  company: '{{company}}',
  company_name: '{{company}}',
  companyname: '{{company}}',
  link: '{{link}}',
}

export function normalizeTags(text: string): string | null {
  let unknown = false
  const out = text.replace(/\{\{\s*([^}]+?)\s*\}\}|\[(first name|company|name)\]/gi, (_, curly: string | undefined, square: string | undefined) => {
    const tag = TAGS[(curly ?? square ?? '').toLowerCase()]
    if (!tag) unknown = true
    return tag ?? ''
  })
  return unknown ? null : out
}

function readEmail(value: unknown): Email | null {
  if (!isRecord(value)) return null
  const subject = readString(value.subject, 200)
  const body = readString(value.body, 4000)
  if (!subject || !body) return null
  const s = normalizeTags(subject)
  const b = normalizeTags(body)
  return s && b ? { subject: s, body: b } : null
}

export function readSequence(value: unknown): Sequence | null {
  if (!isRecord(value)) return null
  const emails = readList(value.emails, (entry) => {
    const email = readEmail(entry)
    return email && isRecord(entry) ? { ...email, day: readNumber(entry.day) ?? 0 } : null
  })
  const noAnswer = readEmail(value.noAnswer)
  const notNow = readEmail(value.notNow)
  if (emails.length !== 4 || !noAnswer || !notNow) return null
  return {
    emails: emails.map((email, i) => ({ ...email, name: STEP_NAMES[i], day: email.day > 0 ? Math.round(email.day) : STEP_DAYS[i] })),
    noAnswer,
    notNow,
  }
}

export const sequenceTexts = (s: Sequence) => [...s.emails, s.noAnswer, s.notNow].flatMap((e) => [e.subject, e.body])

export async function neverSayFor(brandId: number): Promise<string[]> {
  return neverSayPhrases((await readLore(brandId))['DO_NOT_SAY.md'])
}

export async function askChecked<T>(
  phrases: string[],
  ask: (fix: string) => Promise<{ value: T | null; error: string | null; receiptId: number }>,
  texts: (value: T) => string[],
): Promise<{ value: T | null; error: string | null; slipped: string[] }> {
  const first = await ask('')
  if (!first.value) return { value: null, error: first.error, slipped: [] }
  const slipped = findNeverSay(texts(first.value).join('\n'), phrases)
  if (!slipped.length) return { value: first.value, error: null, slipped: [] }
  const second = await ask(
    `\n\nYour last answer used words from the Never-say list: ${slipped.map((p) => `"${p}"`).join(', ')}. Write it again without them. Last answer:\n${JSON.stringify(first.value)}`,
  )
  if (!second.value) return { value: null, error: second.error, slipped }
  const still = findNeverSay(texts(second.value).join('\n'), phrases)
  return still.length
    ? { value: null, error: `Words from the Never-say list came back twice: ${still.join(', ')}`, slipped: still }
    : { value: second.value, error: null, slipped }
}

export function sequencePrompt(who: string, brandName: string): string {
  return `Write a cold email Sequence from ${brandName} to: ${who}.

Four emails, in this order:
1. Hello (day 1): one thing they care about and one easy question.
2. Proof (day 3): what ${brandName} did for someone like them. Use only facts from the Lore.
3. Nudge (day 6): two lines, easy to answer.
4. Bye (day 10): a kind last note that leaves the door open.

Then two replies: noAnswer (sent if they never answer, a week after Bye) and notNow (sent when they say "not now").

Rules:
- Each body under 90 words. Subjects under 6 words, lower case is fine.
- Use {{name}} for the person's first name and {{company}} for their company. No other merge fields.
- Put {{link}} where the site link goes, at most once per email, and only in Hello or Proof.
- No sign-off name: the sending tool adds the signature.
- Plain text. No bullet lists, no pictures, no "I hope this finds you well".`
}

export async function writeSequence(brandId: number, who: string, signal?: AbortSignal) {
  const brand = await getBrand(brandId)
  const phrases = await neverSayFor(brandId)
  return askChecked(
    phrases,
    (fix) =>
      askJson({
        brandId,
        slice: SLICE,
        task: 'outbound.sequence',
        prompt: sequencePrompt(who, brand?.name ?? 'the Brand') + fix,
        schema: SEQUENCE_SCHEMA,
        read: readSequence,
        timeoutMs: 180_000,
        signal,
      }),
    sequenceTexts,
  )
}

export interface EmailPayload {
  why: string
  who: string
  sequence: string
  sequenceStep: number
  day: number | null
  name: string
  subject: string
}

export function readEmailPayload(value: unknown): EmailPayload | null {
  if (!isRecord(value)) return null
  const sequence = readString(value.sequence)
  const step = readNumber(value.sequenceStep)
  const subject = readString(value.subject)
  if (!sequence || step === null || !subject) return null
  return {
    why: readString(value.why) ?? '',
    who: readString(value.who) ?? '',
    sequence,
    sequenceStep: step,
    day: readNumber(value.day),
    name: readString(value.name) ?? `Email ${step}`,
    subject,
  }
}

export async function saveSequence(brandId: number, who: string, sequence: Sequence): Promise<number[]> {
  const brand = await getBrand(brandId)
  const id = new Date().toISOString()
  const items = [
    ...sequence.emails.map((email, i) => ({ ...email, step: i + 1 })),
    ...FOLLOW_UPS.map((f) => ({ ...sequence[f.key], name: f.name, day: null, step: f.step })),
  ]
  const ids: number[] = []
  for (const item of items) {
    const payload: EmailPayload = { why: `Cold email to ${who}`, who, sequence: id, sequenceStep: item.step, day: item.day, name: item.name, subject: item.subject }
    const draftId = await addDraft({ brandId, slice: SLICE, kind: 'email', channel: 'email', title: item.subject, body: item.body, payload })
    if (brand) await trackedLink(brandId, draftId, brand.url, { source: 'cold-email', medium: 'email', campaign: slug(who) })
    ids.push(draftId)
  }
  return ids
}

export interface SequenceDrafts {
  sequence: string
  who: string
  steps: { draft: Draft; payload: EmailPayload }[]
}

export async function latestSequence(brandId: number): Promise<SequenceDrafts | null> {
  const drafts = await listDrafts({ brandId, slice: SLICE, kind: 'email' })
  const read = drafts.map((draft) => ({ draft, payload: readEmailPayload(draft.payload) })).filter((d): d is { draft: Draft; payload: EmailPayload } => !!d.payload)
  if (!read.length) return null
  const latest = read.reduce((a, b) => (a.payload.sequence > b.payload.sequence ? a : b)).payload.sequence
  const steps = read.filter((d) => d.payload.sequence === latest).sort((a, b) => a.payload.sequenceStep - b.payload.sequenceStep)
  return { sequence: latest, who: steps[0].payload.who, steps }
}

export interface Person {
  email: string
  name: string
  company: string
  role: string
  notes: string
}

export interface ListRead {
  people: Person[]
  broken: { line: number; why: string }[]
}

const HEADERS: Record<keyof Person, string[]> = {
  email: ['email', 'e-mail', 'email address', 'work email'],
  name: ['name', 'first name', 'first_name', 'firstname', 'full name', 'full_name'],
  company: ['company', 'company name', 'company_name', 'organization', 'organisation'],
  role: ['role', 'title', 'job title', 'job_title', 'position'],
  notes: ['notes', 'note', 'personalization', 'comments'],
}

export function readPeople(text: string): ListRead {
  const rows = parseCsv(text)
  if (!rows.length) return { people: [], broken: [{ line: 1, why: 'The file is empty' }] }
  const head = rows[0].map((h) => h.trim().toLowerCase())
  const col = Object.fromEntries(Object.entries(HEADERS).map(([key, names]) => [key, head.findIndex((h) => names.includes(h))])) as Record<keyof Person, number>
  if (col.email < 0) return { people: [], broken: [{ line: 1, why: 'No column called email' }] }
  const seen = new Set<string>()
  const people: Person[] = []
  const broken: ListRead['broken'] = []
  rows.slice(1).forEach((row, i) => {
    const line = i + 2
    const get = (key: keyof Person) => (col[key] >= 0 ? (row[col[key]] ?? '').trim() : '')
    const email = get('email').toLowerCase()
    if (!email) return broken.push({ line, why: 'No email' })
    if (!/^[^\s@,;]+@[^\s@,;]+\.[a-z]{2,}$/i.test(email)) return broken.push({ line, why: `"${email}" is not an email` })
    if (seen.has(email)) return broken.push({ line, why: `${email} is in the list twice` })
    seen.add(email)
    people.push({ email, name: get('name'), company: get('company'), role: get('role'), notes: get('notes') })
  })
  return { people, broken }
}

export async function savePeople(brandId: number, people: Person[]): Promise<void> {
  const sql = platform().sql
  await sql.execute('DELETE FROM outbound_people WHERE brand_id = ?', [brandId])
  for (const p of people) {
    await sql.execute('INSERT INTO outbound_people (brand_id, email, name, company, role, notes) VALUES (?, ?, ?, ?, ?, ?)', [brandId, p.email, p.name, p.company, p.role, p.notes])
  }
}

export async function listPeople(brandId: number): Promise<Person[]> {
  const rows = await platform().sql.select<Record<string, unknown>>('SELECT * FROM outbound_people WHERE brand_id = ? ORDER BY id', [brandId])
  return rows.map((r) => ({ email: String(r.email), name: String(r.name ?? ''), company: String(r.company ?? ''), role: String(r.role ?? ''), notes: String(r.notes ?? '') }))
}

export type EmailTool = 'instantly' | 'smartlead'

const TOOL_TAGS: Record<EmailTool, { name: string; company: string }> = {
  instantly: { name: '{{firstName}}', company: '{{companyName}}' },
  smartlead: { name: '{{first_name}}', company: '{{company_name}}' },
}

export interface ReadyStep {
  step: number
  name: string
  day: number | null
  subject: string
  body: string
  link: string
}

export const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? ''

export function fillFor(text: string, person: Person, link: string): string {
  return text
    .replaceAll('{{name}}', firstName(person.name) || 'there')
    .replaceAll('{{company}}', person.company || 'your team')
    .replaceAll('{{link}}', link)
}

const varName = (step: ReadyStep) => (step.step <= 4 ? `${step.step}` : step.step === 5 ? 'no_answer' : 'not_now')

export function leadsCsv(tool: EmailTool, people: Person[], steps: ReadyStep[]): string {
  const vars = steps.flatMap((s) => [`subject_${varName(s)}`, `email_${varName(s)}`])
  const head = ['email', 'first_name', 'last_name', 'company_name', 'job_title', 'notes', ...vars]
  const rows = people.map((p) => {
    const [first, ...rest] = p.name.trim().split(/\s+/)
    return [p.email, first ?? '', rest.join(' '), p.company, p.role, p.notes, ...steps.flatMap((s) => [fillFor(s.subject, p, s.link), fillFor(s.body, p, s.link)])]
  })
  return toCsv([tool === 'instantly' ? head.map((h) => (h === 'notes' ? 'personalization' : h)) : head, ...rows])
}

export function stepsCsv(tool: EmailTool, steps: ReadyStep[]): string {
  const tags = TOOL_TAGS[tool]
  const swap = (text: string, link: string) => text.replaceAll('{{name}}', tags.name).replaceAll('{{company}}', tags.company).replaceAll('{{link}}', link)
  return toCsv([
    ['step', 'name', 'wait_days', 'subject', 'body', 'or_use_column'],
    ...steps.map((s, i) => [
      s.step,
      s.name,
      s.day == null ? '' : i === 0 ? 0 : s.day - (steps[i - 1].day ?? 0),
      swap(s.subject, s.link),
      swap(s.body, s.link),
      `{{subject_${varName(s)}}} / {{email_${varName(s)}}}`,
    ]),
  ])
}

export async function readySteps(brandId: number, drafts: Draft[]): Promise<ReadyStep[]> {
  const brand = await getBrand(brandId)
  const links = await listLinks(brandId)
  const steps: ReadyStep[] = []
  for (const d of drafts) {
    const draft = await assertApproved(d.id)
    const payload = readEmailPayload(draft.payload)
    if (!payload) continue
    const tag = links.find((l) => l.draftId === draft.id)
    const link =
      tag && tag.utmSource && tag.utmMedium && tag.utmCampaign
        ? withUtm(tag.url, { source: tag.utmSource, medium: tag.utmMedium, campaign: tag.utmCampaign, content: tag.utmContent ?? '' })
        : await trackedLink(brandId, draft.id, brand?.url ?? 'https://example.com', { source: 'cold-email', medium: 'email', campaign: slug(payload.who) })
    steps.push({ step: payload.sequenceStep, name: payload.name, day: payload.day, subject: draft.title ?? payload.subject, body: draft.body, link })
  }
  return steps.sort((a, b) => a.step - b.step)
}

export const localDay = (iso?: string) => (iso ? new Date(iso) : new Date()).toLocaleDateString('en-CA')
export const stamp = () => `${localDay()}-${new Date().toTimeString().slice(0, 5).replace(':', '')}`

export async function exportDir(into: string, name: string): Promise<string> {
  const root = into.startsWith('/') ? into : `${(await platform().files.dataDir()).replace(/\/$/, '')}/${into}`
  return `${root.replace(/\/$/, '')}/${stamp()}-${name}`
}

export async function exportEmails(brandId: number, seq: SequenceDrafts, into = 'exports'): Promise<{ folder: string; files: string[] }> {
  const approved = seq.steps.filter((s) => ['approved', 'scheduled', 'failed'].includes(s.draft.status)).map((s) => s.draft)
  if (!approved.length) throw new Error('None of these emails is checked yet. Say yes to them in Check first.')
  const steps = await readySteps(brandId, approved)
  const people = await listPeople(brandId)
  const dir = await exportDir(into, `emails-${slug(seq.who, 30)}`)
  const files: string[] = []
  for (const tool of ['instantly', 'smartlead'] as const) {
    await platform().files.writeText(`${dir}/${tool}-steps.csv`, stepsCsv(tool, steps))
    files.push(`${tool}-steps.csv`)
    if (people.length) {
      await platform().files.writeText(`${dir}/${tool}-leads.csv`, leadsCsv(tool, people, steps))
      files.push(`${tool}-leads.csv`)
    }
  }
  return { folder: dir, files }
}
