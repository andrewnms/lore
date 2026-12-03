import { spawn, execFileSync } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { nodePlatform } from '../../../dev/node-platform'
import { addBrand } from '../../core/brands'
import { migrate } from '../../core/db'
import { listDrafts } from '../../core/drafts'
import { writeLoreFile } from '../../core/lore'
import { getReceipt } from '../../core/receipts'
import { addRival } from '../../core/rivals'
import { startTestWithBrand } from '../../core/testing'
import { platform, setPlatform } from '../../platform'
import { builtInJobs, claudeCodeCommand, cursorConfig, installTools, listRuns, loadJobs, parseSkill, readJobAnswer, runJob } from './jobs'

const SCRIPT = join(import.meta.dirname, 'lore.mjs')

describe('SKILL.md parsing', () => {
  it('reads the six built-in jobs with their codes, tools and questions', () => {
    const jobs = builtInJobs()
    expect(jobs.map((j) => [j.name, j.code])).toEqual([
      ['rivals', 'JB/001'],
      ['emails', 'JB/002'],
      ['answers', 'JB/003'],
      ['launch', 'JB/004'],
      ['buyers', 'JB/005'],
      ['hiring', 'JB/006'],
    ])
    expect(jobs.map((j) => j.title)).toEqual([
      'Watch our rivals',
      'Write cold emails',
      "Get into ChatGPT's answers",
      'Turn a launch into posts',
      'Find our best buyers',
      "Find who's hiring",
    ])
    const byName = Object.fromEntries(jobs.map((j) => [j.name, j]))
    expect(byName.rivals.tools).toEqual(['WebSearch', 'WebFetch'])
    expect(byName.launch.tools).toEqual([])
    expect(byName.launch.makes).toEqual(['post', 'email'])
    expect(byName.emails.asks).toEqual([{ key: 'who', question: 'Who should we write to? A name, a company or a link.' }])
    expect(byName.rivals.asks).toEqual([])
    for (const job of jobs) {
      for (const section of ['## When to use it', '## What it needs from the person', '## Steps', '## What it gives back', '## Rules']) expect(job.body).toContain(section)
      expect(job.body.startsWith('---')).toBe(false)
    }
  })

  it('reads a person-made SKILL.md with no frontmatter and refuses an empty one', () => {
    const job = parseSkill('# Answer reviews\n\nReply to new reviews.', 'reviews', true)
    expect(job).toMatchObject({ name: 'reviews', title: 'Answer reviews', tools: [], makes: ['post'], asks: [], own: true })
    expect(parseSkill('---\nname: x\n---\n', 'x')).toBeNull()
    const odd = parseSkill('---\njob: Odd\ntools: WebFetch, Bash\nmakes: video, rocket\nasks:\n  - topic: What about?\n  - when: When?\ncode: ZZ/9\n---\nBody', 'odd')
    expect(odd).toMatchObject({ title: 'Odd', tools: ['WebFetch'], makes: ['video'], code: 'ZZ/9', asks: [{ key: 'topic' }, { key: 'when' }] })
  })

  it('adds jobs from the data folder after the built-in ones, and lets one replace a built-in', async () => {
    await startTestWithBrand()
    await platform().files.writeText('jobs/reviews/SKILL.md', '# Answer reviews\n\nReply to new reviews.')
    await platform().files.writeText('jobs/launch/SKILL.md', '---\nname: launch\njob: Our launch way\n---\nOur steps.')
    await platform().files.writeText('jobs/empty/notes.txt', 'no skill here')
    const jobs = await loadJobs()
    expect(jobs.map((j) => j.title)).toEqual([
      'Watch our rivals',
      'Write cold emails',
      "Get into ChatGPT's answers",
      'Find our best buyers',
      "Find who's hiring",
      'Our launch way',
      'Answer reviews',
    ])
    expect(jobs.map((j) => j.code)).toEqual(['JB/001', 'JB/002', 'JB/003', 'JB/005', 'JB/006', 'JB/007', 'JB/008'])
  })
})

describe('reading each job answer', () => {
  const kinds = ['post', 'email', 'page'] as const
  for (const job of builtInJobs()) {
    it(`keeps only what "${job.title}" may make`, () => {
      const read = readJobAnswer(job)
      const answer = read({
        headline: '  Two things found  ',
        found: [
          { label: 'Fact', name: 'New price', line: 'They cut the price.', source: 'https://example.com/pricing' },
          { label: 'Fact', name: 'Hearsay', line: 'Someone said so.', source: 'a friend' },
          { label: 'Fact', name: '', line: 'No name' },
        ],
        drafts: kinds.map((kind) => ({ kind, channel: '', title: '', to: '', speaker: '', body: `A ${kind}`, why: '' })),
      })
      expect(answer?.headline).toBe('Two things found')
      expect(answer?.found.map((f) => f.source)).toEqual(['https://example.com/pricing', null])
      expect(answer?.drafts.map((d) => d.kind)).toEqual(kinds.filter((k) => job.makes.includes(k)))
      for (const draft of answer?.drafts ?? []) {
        expect(draft.channel).toBe({ post: 'linkedin', email: 'email', page: 'website' }[draft.kind as string])
        expect(draft.title).toBeNull()
        expect(draft.why).toBe('Made by a job')
      }
      expect(read({ found: [{ name: 'x', line: 'y' }], drafts: [] })).toBeNull()
      expect(read({ headline: 'Nothing real found', found: [], drafts: [{ kind: 'video', body: 'x' }] })).toEqual({ headline: 'Nothing real found', found: [], drafts: [] })
      expect(read('not json')).toBeNull()
    })
  }
})

describe('running a job', () => {
  it('runs with the SKILL.md and Lore, saves waiting Drafts, a Receipt and the run', async () => {
    const answer = {
      headline: 'Two posts about the phone view are ready',
      found: [{ label: 'Angle', name: 'Phone view', line: 'Every view works on a phone.', source: '' }],
      drafts: [
        { kind: 'post', channel: 'x', title: '', to: '', speaker: '', body: 'Open your list on your phone.', why: 'X post' },
        { kind: 'email', channel: 'email', title: 'phone view is here', to: 'The list', speaker: '', body: 'Hi all.', why: 'List note' },
        { kind: 'page', channel: 'website', title: 'Nope', to: '', speaker: '', body: 'Not allowed for this job', why: '' },
      ],
    }
    const { fake, brand } = await startTestWithBrand({ ai: { 'job:launch': answer } })
    await addRival({ brandId: brand.id, name: 'Notion', url: 'https://notion.com', why: 'Same buyer' })
    await writeLoreFile(brand.id, 'VOICE.md', 'Short sentences.', 'test', 'test')
    const job = builtInJobs().find((j) => j.name === 'launch')!
    const run = (await runJob(brand, job, { launch: 'A phone view for every database' }))!

    const call = fake.calls.ai[0]
    expect(call.task).toBe('job:launch')
    expect(call.tools).toBeUndefined()
    expect(call.system).toContain('# Turn a launch into posts')
    expect(call.system).toContain('Short sentences.')
    expect(call.prompt).toContain('A phone view for every database')
    expect(call.prompt).toContain('Notion (https://notion.com): Same buyer')

    expect(run).toMatchObject({ ok: true, job: 'launch', jobTitle: 'Turn a launch into posts', inputs: { launch: 'A phone view for every database' } })
    expect(run.draftIds).toHaveLength(2)
    const drafts = await listDrafts({ brandId: brand.id, slice: 'playbooks' })
    expect(drafts.every((d) => d.status === 'waiting')).toBe(true)
    expect(drafts.map((d) => [d.kind, d.channel]).sort()).toEqual([
      ['email', 'email'],
      ['post', 'x'],
    ])
    expect(drafts.find((d) => d.kind === 'email')?.payload).toEqual({ why: 'List note', job: 'launch', to: 'The list' })
    expect((await getReceipt(run.receiptId))?.task).toBe('job:launch')
    expect((await listRuns(brand.id)).map((r) => r.id)).toEqual([run.id])
  })

  it('asks the web when the job says so, and keeps a failed run with its error', async () => {
    const { fake, brand } = await startTestWithBrand()
    const job = builtInJobs().find((j) => j.name === 'rivals')!
    const run = (await runJob(brand, job, {}))!
    expect(fake.calls.ai[0].tools).toEqual(['WebSearch', 'WebFetch'])
    expect(fake.calls.ai[0].prompt).toContain('Rivals: none saved yet.')
    expect(run.ok).toBe(false)
    expect(run.error).toContain('No fake answer')
    expect(run.draftIds).toEqual([])
    expect((await getReceipt(run.receiptId))?.ok).toBe(false)
    expect(await listDrafts({ brandId: brand.id })).toEqual([])
  })
})

describe('stopping a job', () => {
  it('cancels the AI call and leaves no run and no Drafts', async () => {
    const stop = new AbortController()
    const { fake, brand } = await startTestWithBrand({ ai: { 'job:launch': () => (setTimeout(() => stop.abort(), 5), new Promise(() => {})) } })
    const job = builtInJobs().find((j) => j.name === 'launch')!
    expect(await runJob(brand, job, { launch: 'x' }, stop.signal)).toBeNull()
    expect(fake.calls.ai[0].signal?.aborted).toBe(true)
    expect(await listRuns(brand.id)).toEqual([])
    expect(await listDrafts({ brandId: brand.id })).toEqual([])
  })
})

describe('connect commands', () => {
  it('writes the tool and its jobs into the data folder and quotes the paths', async () => {
    await startTestWithBrand()
    const { script, dataDir } = await installTools()
    expect(script).toBe(`${dataDir}/lore-tools/lore.mjs`)
    expect(await platform().files.readText('lore-tools/lore.mjs')).toContain('lore_add_draft')
    expect(await platform().files.readText('lore-tools/jobs/hiring/SKILL.md')).toContain("Find who's hiring")
    const node = (await platform().which('node'))!
    expect(claudeCodeCommand(node, "/A Support/it's/lore.mjs", '/A Support')).toBe(
      "claude mcp add lore --scope user -- '/fake/node' '/A Support/it'\\''s/lore.mjs' mcp --data '/A Support'",
    )
    expect(JSON.parse(cursorConfig('/opt/node', '/x/lore.mjs', '/x'))).toEqual({ mcpServers: { lore: { command: '/opt/node', args: ['/x/lore.mjs', 'mcp', '--data', '/x'] } } })
  })
})

describe('the lore MCP server and command line', () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'lore-mcp-'))
  let brandId = 0

  beforeAll(async () => {
    setPlatform(nodePlatform(dataDir))
    await migrate()
    const brand = await addBrand({ name: 'Team Brain', url: 'https://team-brain.com' })
    brandId = brand.id
    await writeLoreFile(brand.id, 'LORE.md', '# Story\nOne workspace with AI built in.', 'test', 'test')
    await writeLoreFile(brand.id, 'DO_NOT_SAY.md', '- game-changer', 'test', 'test')
    await addRival({ brandId: brand.id, name: 'Attio', url: 'https://attio.com' })
  })

  function mcp() {
    const child = spawn(process.execPath, [SCRIPT, 'mcp', '--data', dataDir], { stdio: ['pipe', 'pipe', 'pipe'] })
    const waiting = new Map<number, (value: Record<string, unknown>) => void>()
    createInterface({ input: child.stdout }).on('line', (line) => {
      const message = JSON.parse(line)
      waiting.get(message.id)?.(message)
    })
    let next = 1
    const ask = (method: string, params?: unknown) =>
      new Promise<Record<string, any>>((resolve) => {
        const id = next++
        waiting.set(id, resolve)
        child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`)
      })
    const notify = (method: string) => child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method })}\n`)
    const call = async (name: string, args: Record<string, unknown> = {}) => {
      const response = await ask('tools/call', { name, arguments: args })
      const text = response.result.content[0].text as string
      return { isError: response.result.isError as boolean, text, json: () => JSON.parse(text) }
    }
    return { child, ask, notify, call }
  }

  let server: ReturnType<typeof mcp>
  afterAll(() => server?.child.kill())

  it('speaks MCP over stdio: initialize, tools/list, reads and an add-draft that waits', async () => {
    server = mcp()
    const init = await server.ask('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'claude-code', version: '1' } })
    expect(init.result).toMatchObject({ protocolVersion: '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'lore' } })
    server.notify('notifications/initialized')

    const list = await server.ask('tools/list')
    const names = list.result.tools.map((t: { name: string }) => t.name)
    expect(names).toEqual(['lore_list_brands', 'lore_get', 'lore_add_draft', 'lore_list_ideas', 'lore_list_receipts', 'lore_list_jobs', 'lore_get_job'])
    expect(names.some((n: string) => /approve|send|schedule|delete/.test(n))).toBe(false)

    expect((await server.call('lore_list_brands')).json()).toEqual([{ id: brandId, name: 'Team Brain', url: 'https://team-brain.com', active: true }])
    const lore = (await server.call('lore_get', { brand: 'team brain' })).json()
    expect(lore.lore['LORE.md']).toContain('One workspace with AI built in.')
    expect(lore.lore['DO_NOT_SAY.md']).toContain('game-changer')

    const job = (await server.call('lore_get_job', { job: 'rivals', brand: 'team-brain.com' })).json()
    expect(job.skill).toContain('# Watch our rivals')
    expect(job.rivals).toEqual([{ name: 'Attio', url: 'https://attio.com', why: null, ad_library_url: null }])
    expect((await server.call('lore_list_ideas')).json().ideas).toEqual([])
    expect((await server.call('lore_get', { brand: 'Nobody' })).isError).toBe(true)

    const added = (await server.call('lore_add_draft', { kind: 'post', channel: 'x', body: 'One workspace. AI built in.', why: 'Test' })).json()
    expect(added).toMatchObject({ brand: 'Team Brain', status: 'waiting' })
    const [draft] = await listDrafts({ brandId })
    expect(draft).toMatchObject({ id: added.id, status: 'waiting', slice: 'playbooks', kind: 'post', channel: 'x', body: 'One workspace. AI built in.' })
    expect(draft.payload).toEqual({ why: 'Test', from: 'claude-code through MCP' })
    expect((await server.call('lore_add_draft', { kind: 'rocket', body: 'x' })).isError).toBe(true)
    expect((await server.call('lore_add_draft', { body: '   ' })).isError).toBe(true)

    const unknown = await server.ask('resources/list')
    expect(unknown.error.code).toBe(-32601)
  })

  it('adds a waiting Draft and reads from the command line', () => {
    const run = (...args: string[]) => execFileSync(process.execPath, [SCRIPT, ...args, '--data', dataDir], { encoding: 'utf8' })
    const added = JSON.parse(run('draft', 'Team Brain', '--channel', 'linkedin', 'Built by a fund,', 'for itself.'))
    expect(added.status).toBe('waiting')
    expect(JSON.parse(run('receipts', 'Team Brain'))).toEqual([])
    expect(JSON.parse(run('jobs')).map((j: { name: string }) => j.name)).toContain('hiring')
    return listDrafts({ brandId, channel: 'linkedin' }).then(([draft]) => expect(draft).toMatchObject({ body: 'Built by a fund, for itself.', status: 'waiting' }))
  })
})
