#!/usr/bin/env node
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'

process.removeAllListeners('warning')
const { DatabaseSync } = await import('node:sqlite')

const VERSION = '0.1.0'
const DRAFT_KINDS = ['post', 'email', 'page', 'ad', 'video', 'reply', 'other']
const LORE_FILES = ['LORE.md', 'VOICE.md', 'DO_NOT_SAY.md', 'BRAND.lock.json']
const HERE = dirname(fileURLToPath(import.meta.url))

class LoreError extends Error {}

function takeOption(args, name) {
  const at = args.indexOf(name)
  if (at < 0) return null
  const [, value] = args.splice(at, 2)
  return value ?? null
}

const args = process.argv.slice(2)
const dataDir = resolve(takeOption(args, '--data') ?? process.env.LORE_DATA ?? join(homedir(), 'Library/Application Support/com.dru.lore'))
const dbPath = join(dataDir, 'lore.db')

function openDb(write) {
  if (!existsSync(dbPath)) throw new LoreError(`Lore's database is not at ${dbPath}. Open Lore once, or pass --data <folder>.`)
  const db = new DatabaseSync(dbPath, write ? {} : { readOnly: true })
  db.exec('PRAGMA busy_timeout = 5000')
  return db
}

function select(sql, ...params) {
  const db = openDb(false)
  try {
    return db.prepare(sql).all(...params).map((row) => ({ ...row }))
  } finally {
    db.close()
  }
}

const hasTable = (name) => select("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?", name).length > 0

function listBrands() {
  return select('SELECT id, name, url, active FROM brands ORDER BY name COLLATE NOCASE').map((b) => ({ ...b, active: Boolean(b.active) }))
}

function findBrand(ref) {
  const brands = listBrands()
  if (!brands.length) throw new LoreError('Lore has no Brand yet. Add one in the app first.')
  const text = String(ref ?? '').trim().toLowerCase()
  if (!text) return brands.find((b) => b.active) ?? brands[0]
  const found =
    brands.find((b) => String(b.id) === text) ??
    brands.find((b) => b.name.toLowerCase() === text) ??
    brands.find((b) => b.url.toLowerCase().replace(/^https?:\/\/(www\.)?/, '').startsWith(text.replace(/^https?:\/\/(www\.)?/, ''))) ??
    brands.find((b) => b.name.toLowerCase().includes(text))
  if (!found) throw new LoreError(`No Brand matches "${ref}". Brands: ${brands.map((b) => b.name).join(', ')}`)
  return found
}

function readLore(brand) {
  const read = (file) => {
    const path = join(dataDir, 'brands', String(brand.id), file)
    return existsSync(path) ? readFileSync(path, 'utf8') : ''
  }
  return Object.fromEntries(LORE_FILES.map((file) => [file, read(file)]))
}

function frontmatter(text) {
  const match = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text)
  const meta = {}
  if (!match) return meta
  for (const line of match[1].split(/\r?\n/)) {
    const pair = /^([a-z]+):\s*(.*)$/i.exec(line)
    if (pair) meta[pair[1]] = pair[2].trim()
  }
  return meta
}

function listJobs() {
  const jobs = new Map()
  for (const [root, own] of [[join(HERE, 'jobs'), false], [join(dataDir, 'jobs'), true]]) {
    if (!existsSync(root)) continue
    for (const folder of readdirSync(root).sort()) {
      const path = join(root, folder, 'SKILL.md')
      if (!existsSync(path)) continue
      const skill = readFileSync(path, 'utf8')
      const meta = frontmatter(skill)
      const title = meta.job || /^#\s+(.+)$/m.exec(skill)?.[1]?.trim() || folder
      jobs.set(meta.name || folder, { name: meta.name || folder, title, tools: meta.tools || '', own, skill })
    }
  }
  return [...jobs.values()]
}

function getJob(name, brandRef) {
  const jobs = listJobs()
  const wanted = String(name ?? '').trim().toLowerCase()
  const job = jobs.find((j) => j.name.toLowerCase() === wanted || j.title.toLowerCase() === wanted)
  if (!job) throw new LoreError(`No job named "${name}". Jobs: ${jobs.map((j) => j.name).join(', ')}`)
  const brand = findBrand(brandRef)
  const rivals = select('SELECT name, url, why, ad_library_url FROM rivals WHERE brand_id = ? ORDER BY id', brand.id)
  return {
    job: { name: job.name, title: job.title, tools: job.tools },
    brand,
    howToRun:
      'Follow SKILL.md step by step for this Brand, using its Lore and Rivals below. Write in its Voice and never use anything on its Never-say list. Add anything meant to go out with lore_add_draft: it waits in Lore until a person approves it.',
    skill: job.skill,
    lore: readLore(brand),
    rivals,
  }
}

function listIdeas(brandRef, limit = 20) {
  const brand = findBrand(brandRef)
  if (!hasTable('swipes_items')) return { brand, ideas: [], note: 'Ideas are not set up in this Lore yet.' }
  const ideas = select(
    'SELECT id, origin, source, url, name, line, note, rival_name, outlier, created_at FROM swipes_items WHERE brand_id = ? ORDER BY created_at DESC, id DESC LIMIT ?',
    brand.id,
    clampLimit(limit),
  )
  return { brand, ideas }
}

function listReceipts(brandRef, limit = 20) {
  const brand = brandRef ? findBrand(brandRef) : null
  const rows = brand
    ? select('SELECT * FROM receipts WHERE brand_id = ? ORDER BY id DESC LIMIT ?', brand.id, clampLimit(limit))
    : select('SELECT * FROM receipts ORDER BY id DESC LIMIT ?', clampLimit(limit))
  return rows.map((r) => ({ ...r, ok: Boolean(r.ok) }))
}

function clampLimit(limit) {
  const n = Number(limit)
  return Number.isFinite(n) ? Math.max(1, Math.min(200, Math.round(n))) : 20
}

function addDraft(input, from) {
  const brand = findBrand(input.brand)
  const body = String(input.body ?? '').trim()
  if (!body) throw new LoreError('A Draft needs a body.')
  const kind = input.kind ? String(input.kind) : 'post'
  if (!DRAFT_KINDS.includes(kind)) throw new LoreError(`kind must be one of ${DRAFT_KINDS.join(', ')}`)
  const clean = (value) => (value == null || String(value).trim() === '' ? null : String(value).trim())
  const payload = { why: clean(input.why) ?? `Added by ${from}`, from }
  const db = openDb(true)
  try {
    const result = db
      .prepare(
        "INSERT INTO drafts (brand_id, slice, kind, channel, speaker, title, body, payload_json, status) VALUES (?, 'playbooks', ?, ?, ?, ?, ?, ?, 'waiting')",
      )
      .run(brand.id, kind, clean(input.channel), clean(input.speaker), clean(input.title), body, JSON.stringify(payload))
    return {
      id: Number(result.lastInsertRowid),
      brand: brand.name,
      status: 'waiting',
      note: "It waits in Lore's Check screen. Nothing goes out until a person approves it there.",
    }
  } finally {
    db.close()
  }
}

const brandProp = { type: 'string', description: 'Brand id, name or website. Leave out for the Brand open in Lore.' }

const TOOLS = [
  {
    name: 'lore_list_brands',
    description: 'List the Brands in Lore.',
    inputSchema: { type: 'object', properties: {} },
    run: () => listBrands(),
  },
  {
    name: 'lore_get',
    description: "Get a Brand's Lore: its Story (LORE.md), Voice (VOICE.md), Never-say list (DO_NOT_SAY.md) and Brand lock (BRAND.lock.json). Read it before writing anything for the Brand.",
    inputSchema: { type: 'object', properties: { brand: brandProp } },
    run: (input) => {
      const brand = findBrand(input.brand)
      return { brand, lore: readLore(brand) }
    },
  },
  {
    name: 'lore_add_draft',
    description:
      "Add a Draft (a post, email, page, ad...) for a Brand. It always lands waiting in Lore's Check screen; a person approves it there. This tool cannot approve, schedule or send.",
    inputSchema: {
      type: 'object',
      properties: {
        brand: brandProp,
        kind: { type: 'string', enum: DRAFT_KINDS, description: 'What it is. Default post.' },
        channel: { type: 'string', description: 'Where it would go: x, linkedin, instagram, tiktok, youtube, reddit, substack, email, website.' },
        title: { type: 'string', description: 'A title or email subject.' },
        body: { type: 'string', description: 'The text itself.' },
        speaker: { type: 'string', description: 'The real person it is written as, if any, such as Founder.' },
        why: { type: 'string', description: 'One plain sentence on where it came from.' },
      },
      required: ['body'],
    },
    run: (input, from) => addDraft(input, from),
  },
  {
    name: 'lore_list_ideas',
    description: "List a Brand's saved ideas (Swipes: ads and posts kept to learn from, Rivals' ads, Outliers, Buying signals).",
    inputSchema: { type: 'object', properties: { brand: brandProp, limit: { type: 'number' } } },
    run: (input) => listIdeas(input.brand, input.limit),
  },
  {
    name: 'lore_list_receipts',
    description: 'List recent Receipts: the record of each AI or tool run in Lore, what it cost and what it gave back.',
    inputSchema: { type: 'object', properties: { brand: brandProp, limit: { type: 'number' } } },
    run: (input) => listReceipts(input.brand, input.limit),
  },
  {
    name: 'lore_list_jobs',
    description: "List Lore's jobs (Playbooks), the growth jobs lore_get_job can hand you.",
    inputSchema: { type: 'object', properties: {} },
    run: () => listJobs().map(({ name, title, tools, own }) => ({ name, title, tools, own })),
  },
  {
    name: 'lore_get_job',
    description:
      "Get one job (Playbook): its SKILL.md, the Brand's Lore and Rivals, so you run the job yourself. Add what it makes with lore_add_draft.",
    inputSchema: { type: 'object', properties: { job: { type: 'string', description: 'The job name, such as rivals or launch.' }, brand: brandProp }, required: ['job'] },
    run: (input) => getJob(input.job, input.brand),
  },
]

function textResult(value, isError = false) {
  return { content: [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value, null, 2) }], isError }
}

function handle(message, session) {
  const { id, method, params } = message
  if (method === 'initialize') {
    session.client = params?.clientInfo?.name ?? 'an AI tool'
    return {
      protocolVersion: params?.protocolVersion ?? '2025-06-18',
      capabilities: { tools: {} },
      serverInfo: { name: 'lore', version: VERSION },
      instructions: 'Lore holds each Brand\'s Lore. Read it with lore_get before writing. Anything meant to go out goes in with lore_add_draft and waits for a person.',
    }
  }
  if (method === 'ping') return {}
  if (method === 'tools/list') return { tools: TOOLS.map(({ name, description, inputSchema }) => ({ name, description, inputSchema })) }
  if (method === 'tools/call') {
    const tool = TOOLS.find((t) => t.name === params?.name)
    if (!tool) throw Object.assign(new Error(`No tool named ${params?.name}`), { code: -32602 })
    try {
      return textResult(tool.run(params.arguments ?? {}, `${session.client} through MCP`))
    } catch (error) {
      return textResult(error instanceof Error ? error.message : String(error), true)
    }
  }
  if (id === undefined) return undefined
  throw Object.assign(new Error(`Method not found: ${method}`), { code: -32601 })
}

function serve() {
  const session = { client: 'an AI tool' }
  const send = (message) => process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`)
  createInterface({ input: process.stdin }).on('line', (line) => {
    if (!line.trim()) return
    let message
    try {
      message = JSON.parse(line)
    } catch {
      send({ id: null, error: { code: -32700, message: 'Parse error' } })
      return
    }
    try {
      const result = handle(message, session)
      if (message.id !== undefined && result !== undefined) send({ id: message.id, result })
    } catch (error) {
      if (message.id !== undefined) send({ id: message.id, error: { code: error.code ?? -32603, message: error.message } })
    }
  })
}

const USAGE = `lore: read Lore and add Drafts from the command line.

  lore brands
  lore get [brand]
  lore jobs
  lore job <name> [brand]
  lore ideas [brand]
  lore receipts [brand]
  lore draft <brand> --channel x [--kind post] [--title "..."] "text"
  lore mcp                     run as an MCP server over stdio

  --data <folder>   Lore's data folder (default ~/Library/Application Support/com.dru.lore)`

function cli() {
  const [command, ...rest] = args
  const print = (value) => console.log(JSON.stringify(value, null, 2))
  switch (command) {
    case 'brands':
      return print(listBrands())
    case 'get': {
      const brand = findBrand(rest[0])
      return print({ brand, lore: readLore(brand) })
    }
    case 'jobs':
      return print(listJobs().map(({ name, title, tools, own }) => ({ name, title, tools, own })))
    case 'job':
      return print(getJob(rest[0], rest[1]))
    case 'ideas':
      return print(listIdeas(rest[0]))
    case 'receipts':
      return print(listReceipts(rest[0]))
    case 'draft': {
      const options = [...rest]
      const channel = takeOption(options, '--channel')
      const kind = takeOption(options, '--kind')
      const title = takeOption(options, '--title')
      const [brand, ...words] = options
      return print(addDraft({ brand, channel, kind, title, body: words.join(' ') }, 'the lore command line'))
    }
    case 'mcp':
      return serve()
    default:
      console.log(USAGE)
      if (command && command !== 'help' && command !== '--help') process.exitCode = 1
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    cli()
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error))
    process.exitCode = 1
  }
}
