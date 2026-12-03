import { execFileSync, spawn } from 'node:child_process'
import { existsSync, mkdirSync } from 'node:fs'
import { copyFile, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { basename, dirname, isAbsolute, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { DatabaseSync } from 'node:sqlite'
import { AI_DEFAULT_TIMEOUT_MS, AI_STOPPED, claudeArgs, claudeStdin, failedAi, readClaudeOutput, stoppedAi } from '../src/platform/claude.ts'
import type { HttpResponse, Platform, RunProgram, RunResult } from '../src/platform/types.ts'

export const RUN_ALLOWED: RunProgram[] = ['ffmpeg', 'gh', 'git', 'say']

let cachedPath: string | null = null

export function loginPath(): string {
  if (cachedPath) return cachedPath
  try {
    cachedPath = execFileSync(process.env.SHELL || '/bin/zsh', ['-lc', 'printenv PATH'], { encoding: 'utf8' }).trim()
  } catch {
    cachedPath = ''
  }
  cachedPath ||= process.env.PATH ?? ''
  return cachedPath
}

function onPath(name: string): string | null {
  for (const dir of loginPath().split(':')) {
    const candidate = join(dir, name)
    if (existsSync(candidate)) return candidate
  }
  return null
}

export function findClaude(): string | null {
  const known = [process.env.LORE_CLAUDE, join(homedir(), '.claude/local/claude'), join(homedir(), '.local/bin/claude')]
  return known.find((path): path is string => !!path && existsSync(path)) ?? onPath('claude')
}

function claudeEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { PATH: loginPath(), LANG: 'en_US.UTF-8' }
  for (const key of ['HOME', 'USER', 'LOGNAME', 'SHELL', 'TMPDIR']) if (process.env[key]) env[key] = process.env[key]
  return env
}

export function runProcess(
  program: string,
  args: string[],
  options: { cwd?: string; stdin?: string; env?: NodeJS.ProcessEnv; timeoutMs?: number; signal?: AbortSignal } = {},
): Promise<RunResult> {
  const started = performance.now()
  return new Promise((resolve, reject) => {
    if (options.signal?.aborted) return reject(new Error(AI_STOPPED))
    const child = spawn(program, args, { cwd: options.cwd, env: options.env ?? { ...process.env, PATH: loginPath() } })
    const stop = () => {
      child.kill('SIGTERM')
      reject(new Error(AI_STOPPED))
    }
    options.signal?.addEventListener('abort', stop, { once: true })
    let stdout = ''
    let stderr = ''
    child.stdout.setEncoding('utf8').on('data', (chunk: string) => (stdout += chunk))
    child.stderr.setEncoding('utf8').on('data', (chunk: string) => (stderr += chunk))
    const timer = options.timeoutMs
      ? setTimeout(() => {
          child.kill('SIGTERM')
          reject(new Error(`Stopped after ${Math.round(options.timeoutMs! / 1000)} seconds`))
        }, options.timeoutMs)
      : null
    child.on('error', (error) => {
      if (timer) clearTimeout(timer)
      options.signal?.removeEventListener('abort', stop)
      reject(error)
    })
    child.on('close', (code) => {
      if (timer) clearTimeout(timer)
      options.signal?.removeEventListener('abort', stop)
      resolve({ code: code ?? -1, stdout, stderr, ms: Math.round(performance.now() - started) })
    })
    child.stdin.end(options.stdin ?? '')
  })
}

type SqlValue = null | number | bigint | string | Uint8Array

function toSql(value: unknown): SqlValue {
  if (value === undefined || value === null) return null
  if (typeof value === 'boolean') return value ? 1 : 0
  if (typeof value === 'number' || typeof value === 'bigint' || typeof value === 'string' || value instanceof Uint8Array) return value
  if (value instanceof Date) return value.toISOString()
  return JSON.stringify(value)
}

export function sqliteSql(file: string): Platform['sql'] {
  const db = new DatabaseSync(file)
  if (file !== ':memory:') {
    db.exec('PRAGMA journal_mode = WAL')
    db.exec('PRAGMA busy_timeout = 5000')
  }
  return {
    select: async <T,>(query: string, params: unknown[] = []) =>
      db.prepare(query).all(...params.map(toSql)).map((row) => ({ ...row })) as T[],
    async execute(query, params = []) {
      const result = db.prepare(query).run(...params.map(toSql))
      return { rowsAffected: Number(result.changes), lastInsertId: Number(result.lastInsertRowid) || null }
    },
  }
}

export function nodeFiles(dataDir: string): Platform['files'] {
  const resolve = (path: string) => (isAbsolute(path) ? path : join(dataDir, path))
  const parent = async (path: string) => {
    const full = resolve(path)
    await mkdir(dirname(full), { recursive: true })
    return full
  }
  return {
    dataDir: async () => dataDir,
    readText: async (path) => (existsSync(resolve(path)) ? readFile(resolve(path), 'utf8') : null),
    writeText: async (path, text) => writeFile(await parent(path), text),
    writeBytes: async (path, bytes) => writeFile(await parent(path), bytes),
    list: async (dir) => (existsSync(resolve(dir)) ? (await readdir(resolve(dir))).sort() : []),
    readBytes: async (path) => (existsSync(resolve(path)) ? new Uint8Array(await readFile(resolve(path))) : null),
    url: async (path) => pathToFileURL(resolve(path)).href,
    homeDir: async () => homedir(),
    pickFolder: async () => null,
  }
}

export async function nodeHttp(request: Parameters<Platform['http']>[0]): Promise<HttpResponse> {
  const response = await fetch(request.url, {
    method: request.method ?? 'GET',
    headers: request.headers,
    body: request.body,
    signal: AbortSignal.timeout(request.timeoutMs ?? 60_000),
  })
  const headers: Record<string, string> = {}
  response.headers.forEach((value, key) => (headers[key] = value))
  const bytes = request.responseType === 'bytes' ? new Uint8Array(await response.arrayBuffer()) : null
  return { ok: response.ok, status: response.status, url: response.url, headers, text: bytes ? '' : await response.text(), bytes }
}

export function nodePlatform(dataDir: string): Platform {
  mkdirSync(dataDir, { recursive: true })
  const files = nodeFiles(dataDir)
  const secretsFile = join(dataDir, 'secrets.json')
  const readSecrets = async (): Promise<Record<string, string>> => JSON.parse((await files.readText(secretsFile)) ?? '{}')
  const aiCwd = join(tmpdir(), 'lore-ai')
  return {
    kind: 'dev',
    sql: sqliteSql(join(dataDir, 'lore.db')),
    async ai(request) {
      const started = performance.now()
      const claude = findClaude()
      if (!claude) return failedAi('Claude Code was not found on this Mac', 0)
      const stage = join(aiCwd, 'images', `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`)
      try {
        await mkdir(stage, { recursive: true })
        const images = await Promise.all(
          (request.images ?? []).map(async (path, i) => {
            const target = join(stage, `${i}-${basename(path)}`)
            await copyFile(path, target)
            return target
          }),
        )
        const staged = { ...request, images }
        const run = await runProcess(claude, claudeArgs(staged), {
          cwd: aiCwd,
          env: claudeEnv(),
          stdin: claudeStdin(staged),
          timeoutMs: request.timeoutMs ?? AI_DEFAULT_TIMEOUT_MS,
          signal: request.signal,
        })
        return readClaudeOutput(run)
      } catch (error) {
        const ms = Math.round(performance.now() - started)
        return request.signal?.aborted ? stoppedAi(ms) : failedAi(error, ms)
      } finally {
        await rm(stage, { recursive: true, force: true })
      }
    },
    async aiInfo() {
      const path = findClaude()
      if (!path) return { path: null, version: null }
      const run = await runProcess(path, ['--version'], { env: claudeEnv(), cwd: tmpdir(), timeoutMs: 20_000 }).catch(() => null)
      return { path, version: run?.stdout.trim() || null }
    },
    http: nodeHttp,
    async run(program, args, options = {}) {
      if (!RUN_ALLOWED.includes(program)) throw new Error(`Lore does not run ${program}`)
      return runProcess(onPath(program) ?? program, args, { cwd: options.cwd, stdin: options.stdin })
    },
    secrets: {
      get: async (name) => (await readSecrets())[name] ?? null,
      async set(name, value) {
        await files.writeText(secretsFile, JSON.stringify({ ...(await readSecrets()), [name]: value }, null, 2))
      },
      async remove(name) {
        const all = await readSecrets()
        delete all[name]
        await files.writeText(secretsFile, JSON.stringify(all, null, 2))
      },
    },
    files,
    async openUrl(url) {
      const target = url.startsWith('file:') ? fileURLToPath(url) : /^[a-z][a-z0-9+.-]*:/i.test(url) || isAbsolute(url) ? url : join(dataDir, url)
      await runProcess('/usr/bin/open', [target])
    },
    async reveal(path) {
      await runProcess('/usr/bin/open', ['-R', isAbsolute(path) ? path : join(dataDir, path)])
    },
    async copy(text) {
      await runProcess('/usr/bin/pbcopy', [], { stdin: text })
    },
    async which(program) {
      if (program !== 'node') throw new Error(`Lore does not look for ${program}`)
      return onPath(program)
    },
  }
}
