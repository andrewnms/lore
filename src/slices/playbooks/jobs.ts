import { askJson } from '../../core/ai'
import type { Brand } from '../../core/brands'
import { DRAFT_KINDS } from '../../core/db'
import { addDraft, type DraftKind } from '../../core/drafts'
import { listEvents } from '../../core/events'
import { isRecord, readEnum, readJson, readList, readString } from '../../core/read'
import { listRivals } from '../../core/rivals'
import { platform } from '../../platform'
import type { AiTool } from '../../platform/types'
import toolScript from './lore.mjs?raw'

export interface JobAsk {
  key: string
  question: string
}

export interface Job {
  name: string
  title: string
  code: string
  tools: AiTool[]
  makes: DraftKind[]
  working: string
  asks: JobAsk[]
  body: string
  text: string
  own: boolean
}

export interface Finding {
  label: string
  name: string
  line: string
  source: string | null
}

export interface JobDraft {
  kind: DraftKind
  channel: string
  title: string | null
  to: string | null
  speaker: string | null
  body: string
  why: string
}

export interface JobAnswer {
  headline: string
  found: Finding[]
  drafts: JobDraft[]
}

export interface Run {
  id: number
  brandId: number
  job: string
  jobTitle: string
  inputs: Record<string, string>
  receiptId: number
  ok: boolean
  answer: JobAnswer | null
  draftIds: number[]
  error: string | null
  ms: number | null
  at: string
}

const AI_TOOLS: readonly AiTool[] = ['WebSearch', 'WebFetch']
const DEFAULT_CHANNEL: Partial<Record<DraftKind, string>> = { email: 'email', page: 'website', post: 'linkedin' }

const BUILT_IN = import.meta.glob('./jobs/*/SKILL.md', { query: '?raw', import: 'default', eager: true }) as Record<string, string>

const splitList = (value: string | undefined) =>
  (value ?? '')
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean)

export function parseSkill(text: string, folder: string, own = false): Job | null {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(text)
  const meta: Record<string, string> = {}
  const asks: JobAsk[] = []
  if (match) {
    let inAsks = false
    for (const line of match[1].split(/\r?\n/)) {
      const ask = /^\s+-\s*([a-z][\w-]*)\s*:\s*(.+)$/i.exec(line)
      if (inAsks && ask) {
        asks.push({ key: ask[1], question: ask[2].trim() })
        continue
      }
      const pair = /^([a-z]+):\s*(.*)$/i.exec(line)
      if (!pair) continue
      inAsks = pair[1] === 'asks' && !pair[2].trim()
      if (!inAsks) meta[pair[1]] = pair[2].trim()
    }
  }
  const body = (match ? text.slice(match[0].length) : text).trim()
  const title = meta.job || /^#\s+(.+)$/m.exec(body)?.[1]?.trim() || ''
  if (!title || !body) return null
  const makes = splitList(meta.makes).filter((kind): kind is DraftKind => (DRAFT_KINDS as readonly string[]).includes(kind))
  return {
    name: meta.name || folder,
    title,
    code: meta.code || '',
    tools: splitList(meta.tools).filter((tool): tool is AiTool => AI_TOOLS.includes(tool as AiTool)),
    makes: makes.length ? makes : ['post'],
    working: meta.working || `Doing the job: ${title.toLowerCase()}`,
    asks,
    body,
    text,
    own,
  }
}

export function builtInJobs(): Job[] {
  return Object.entries(BUILT_IN)
    .map(([path, text]) => parseSkill(text, path.split('/')[2]))
    .filter((job): job is Job => job !== null)
    .sort((a, b) => a.code.localeCompare(b.code))
}

export const OWN_JOBS_DIR = 'jobs'

export async function loadJobs(): Promise<Job[]> {
  const files = platform().files
  const own: Job[] = []
  for (const folder of await files.list(OWN_JOBS_DIR)) {
    const text = await files.readText(`${OWN_JOBS_DIR}/${folder}/SKILL.md`).catch(() => null)
    const job = text ? parseSkill(text, folder, true) : null
    if (job) own.push(job)
  }
  const builtIn = builtInJobs()
  return [
    ...builtIn.filter((job) => !own.some((mine) => mine.name === job.name)),
    ...own.map((job, index) => ({ ...job, code: job.code || `JB/${String(builtIn.length + index + 1).padStart(3, '0')}` })),
  ]
}

export const ANSWER_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['headline', 'found', 'drafts'],
  properties: {
    headline: { type: 'string', maxLength: 80, description: 'One short plain sentence, at most 12 words, a 12-year-old gets, that sums up what the job found or made.' },
    found: {
      type: 'array',
      maxItems: 8,
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['label', 'name', 'line', 'source'],
        properties: {
          label: { type: 'string', description: 'A short tag, one to three words.' },
          name: { type: 'string', maxLength: 14, description: 'One or two short words, best at most 9 letters, shown huge.' },
          line: { type: 'string', description: 'One plain sentence.' },
          source: { type: 'string', description: 'The page it came from, or an empty string.' },
        },
      },
    },
    drafts: {
      type: 'array',
      maxItems: 8,
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['kind', 'channel', 'title', 'to', 'speaker', 'body', 'why'],
        properties: {
          kind: { type: 'string', enum: [...DRAFT_KINDS] },
          channel: { type: 'string', description: 'x, linkedin, instagram, threads, email or website.' },
          title: { type: 'string', description: 'A title or email subject, or an empty string.' },
          to: { type: 'string', description: 'Who it is for, or an empty string.' },
          speaker: { type: 'string', description: 'The real person it is written as, or an empty string.' },
          body: { type: 'string' },
          why: { type: 'string', description: 'One plain sentence on where it came from.' },
        },
      },
    },
  },
}

function readFinding(value: unknown): Finding | null {
  if (!isRecord(value)) return null
  const name = readString(value.name, 80)
  const line = readString(value.line, 600)
  if (!name || !line) return null
  const source = readString(value.source, 600)
  return { label: readString(value.label, 60) ?? 'Found', name, line, source: source && /^https?:\/\//.test(source) ? source : null }
}

export function readJobAnswer(job: Pick<Job, 'makes'>): (value: unknown) => JobAnswer | null {
  return (value) => {
    if (!isRecord(value)) return null
    const headline = readString(value.headline, 240)
    if (!headline) return null
    const found = readList(value.found, readFinding, 8)
    const drafts = readList(
      value.drafts,
      (entry): JobDraft | null => {
        if (!isRecord(entry)) return null
        const kind = readEnum(entry.kind, job.makes)
        const body = readString(entry.body, 20_000)
        if (!kind || !body) return null
        return {
          kind,
          channel: readString(entry.channel, 40)?.toLowerCase() ?? DEFAULT_CHANNEL[kind] ?? 'other',
          title: readString(entry.title, 200),
          to: readString(entry.to, 200),
          speaker: readString(entry.speaker, 80),
          body,
          why: readString(entry.why, 300) ?? 'Made by a job',
        }
      },
      8,
    )
    return { headline, found, drafts }
  }
}

const SYSTEM = [
  'You run one growth job for Lore, a Mac app that does growth work for a Brand. Follow the job below step by step for the Brand whose Lore follows it.',
  'Answer only with JSON in the shape given: "headline" sums up the result in one short plain sentence (at most 12 words) a 12-year-old gets; "found" holds what you found (each with a short label, a name of one or two short words, one plain sentence, and the page it came from or an empty string); "drafts" holds anything meant to go out. Use empty strings, never null. Drafts wait for a person to check them; nothing is sent.',
].join('\n\n')

export function jobSystem(job: Job): string {
  return `${SYSTEM}\n\n<job name="${job.name}">\n${job.body}\n</job>`
}

export function jobPrompt(
  job: Job,
  brand: Pick<Brand, 'name' | 'url'>,
  inputs: Record<string, string>,
  context: { rivals: { name: string; url: string; why: string | null; adLibraryUrl: string | null }[]; sales: unknown[]; today: string },
): string {
  const lines = [`Run the job "${job.title}" for ${brand.name} (${brand.url}). Today is ${context.today}.`]
  for (const ask of job.asks) lines.push(`${ask.question}\n${inputs[ask.key]?.trim() || '(not given)'}`)
  lines.push(
    context.rivals.length
      ? `Rivals:\n${context.rivals.map((r) => `- ${r.name} (${r.url})${r.why ? `: ${r.why}` : ''}${r.adLibraryUrl ? ` Ads: ${r.adLibraryUrl}` : ''}`).join('\n')}`
      : 'Rivals: none saved yet.',
  )
  if (context.sales.length) lines.push(`Recent sales:\n${context.sales.map((sale) => `- ${JSON.stringify(sale)}`).join('\n')}`)
  lines.push(`Drafts may only be of these kinds: ${job.makes.join(', ')}.`)
  return lines.join('\n\n')
}

type Row = Record<string, unknown>

function toRun(row: Row): Run {
  const answer = readJson(row.answer_json as string | null)
  const inputs = readJson(row.inputs_json as string | null)
  return {
    id: Number(row.id),
    brandId: Number(row.brand_id),
    job: String(row.job),
    jobTitle: String(row.job_title),
    inputs: isRecord(inputs) ? (inputs as Record<string, string>) : {},
    receiptId: Number(row.receipt_id),
    ok: Boolean(row.ok),
    answer: isRecord(answer) ? (answer as unknown as JobAnswer) : null,
    draftIds: readList(readJson(row.draft_ids_json as string | null), (id) => (typeof id === 'number' ? id : null)),
    error: (row.error as string | null) ?? null,
    ms: row.ms == null ? null : Number(row.ms),
    at: String(row.at),
  }
}

export async function runJob(brand: Pick<Brand, 'id' | 'name' | 'url'>, job: Job, inputs: Record<string, string>, signal?: AbortSignal): Promise<Run | null> {
  const [rivals, sales] = await Promise.all([listRivals(brand.id), listEvents({ brandId: brand.id, kind: 'sale', limit: 20 })])
  const result = await askJson({
    brandId: brand.id,
    slice: 'playbooks',
    task: `job:${job.name}`,
    system: jobSystem(job),
    prompt: jobPrompt(job, brand, inputs, { rivals, sales: sales.map((sale) => sale.data), today: new Date().toISOString().slice(0, 10) }),
    schema: ANSWER_SCHEMA,
    read: readJobAnswer(job),
    tools: job.tools.length ? job.tools : undefined,
    timeoutMs: job.tools.length ? 360_000 : 180_000,
    signal,
  })
  if (signal?.aborted) return null
  const draftIds: number[] = []
  for (const draft of result.value?.drafts ?? []) {
    draftIds.push(
      await addDraft({
        brandId: brand.id,
        slice: 'playbooks',
        kind: draft.kind,
        channel: draft.channel,
        speaker: draft.speaker,
        title: draft.title,
        body: draft.body,
        payload: { why: draft.why, job: job.name, to: draft.to },
      }),
    )
  }
  const { lastInsertId } = await platform().sql.execute(
    `INSERT INTO playbooks_runs (brand_id, job, job_title, inputs_json, receipt_id, ok, answer_json, draft_ids_json, error, ms)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      brand.id,
      job.name,
      job.title,
      JSON.stringify(inputs),
      result.receiptId,
      result.value ? 1 : 0,
      result.value ? JSON.stringify(result.value) : null,
      JSON.stringify(draftIds),
      result.error,
      result.ms,
    ],
  )
  const run = await getRun(Number(lastInsertId))
  if (!run) throw new Error('The run was not saved')
  return run
}

export async function getRun(id: number): Promise<Run | null> {
  const [row] = await platform().sql.select<Row>('SELECT * FROM playbooks_runs WHERE id = ?', [id])
  return row ? toRun(row) : null
}

export async function listRuns(brandId: number, limit = 50): Promise<Run[]> {
  const rows = await platform().sql.select<Row>('SELECT * FROM playbooks_runs WHERE brand_id = ? ORDER BY id DESC LIMIT ?', [brandId, limit])
  return rows.map(toRun)
}

export const TOOLS_DIR = 'lore-tools'

export async function installTools(): Promise<{ script: string; dataDir: string }> {
  const files = platform().files
  const dataDir = (await files.dataDir()).replace(/\/+$/, '')
  await files.writeText(`${TOOLS_DIR}/lore.mjs`, toolScript)
  for (const job of builtInJobs()) await files.writeText(`${TOOLS_DIR}/jobs/${job.name}/SKILL.md`, job.text)
  return { script: `${dataDir}/${TOOLS_DIR}/lore.mjs`, dataDir }
}

const quote = (text: string) => `'${text.replace(/'/g, `'\\''`)}'`

export function claudeCodeCommand(node: string, script: string, dataDir: string): string {
  return `claude mcp add lore --scope user -- ${quote(node)} ${quote(script)} mcp --data ${quote(dataDir)}`
}

export function cursorConfig(node: string, script: string, dataDir: string): string {
  return JSON.stringify({ mcpServers: { lore: { command: node, args: [script, 'mcp', '--data', dataDir] } } }, null, 2)
}
