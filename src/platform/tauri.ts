import { convertFileSrc, invoke } from '@tauri-apps/api/core'
import { appDataDir, basename, dirname, homeDir, isAbsolute, join, tempDir } from '@tauri-apps/api/path'
import { writeText } from '@tauri-apps/plugin-clipboard-manager'
import { open } from '@tauri-apps/plugin-dialog'
import { copyFile, exists, mkdir, readDir, readFile, readTextFile, remove, writeFile, writeTextFile } from '@tauri-apps/plugin-fs'
import { fetch } from '@tauri-apps/plugin-http'
import { openPath, openUrl, revealItemInDir } from '@tauri-apps/plugin-opener'
import Database from '@tauri-apps/plugin-sql'
import { AI_DEFAULT_TIMEOUT_MS, claudeArgs, claudeStdin, failedAi, readClaudeOutput, stoppedAi } from './claude'
import type { AiInfo, HttpResponse, Platform, RunResult } from './types'

let database: Promise<Database> | null = null
const db = () => (database ??= Database.load('sqlite:lore.db'))

async function resolvePath(path: string): Promise<string> {
  return (await isAbsolute(path)) ? path : join(await appDataDir(), path)
}

async function ensureParent(path: string): Promise<string> {
  const full = await resolvePath(path)
  await mkdir(await dirname(full), { recursive: true })
  return full
}

export function tauriPlatform(): Platform {
  return {
    kind: 'tauri',
    sql: {
      select: async <T,>(query: string, params: unknown[] = []) => (await db()).select<T[]>(query, params),
      async execute(query, params = []) {
        const result = await (await db()).execute(query, params)
        return { rowsAffected: result.rowsAffected, lastInsertId: result.lastInsertId ?? null }
      },
    },
    async ai({ signal, ...request }) {
      const started = performance.now()
      if (signal?.aborted) return stoppedAi(0)
      const id = crypto.randomUUID()
      const stop = () => void invoke('claude_stop', { id })
      signal?.addEventListener('abort', stop, { once: true })
      let stage: string | null = null
      try {
        let images: string[] = []
        if (request.images?.length) {
          stage = await join(await tempDir(), 'lore-ai', 'images', `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`)
          await mkdir(stage, { recursive: true })
          images = await Promise.all(
            request.images.map(async (path, i) => {
              const target = await join(stage!, `${i}-${await basename(path)}`)
              await copyFile(path, target)
              return target
            }),
          )
        }
        const staged = { ...request, images }
        const run = await invoke<RunResult>('claude', {
          id,
          args: claudeArgs(staged),
          stdin: claudeStdin(staged),
          timeoutMs: request.timeoutMs ?? AI_DEFAULT_TIMEOUT_MS,
        })
        return signal?.aborted ? stoppedAi(run.ms) : readClaudeOutput(run)
      } catch (error) {
        const ms = Math.round(performance.now() - started)
        return signal?.aborted ? stoppedAi(ms) : failedAi(error, ms)
      } finally {
        signal?.removeEventListener('abort', stop)
        if (stage) await remove(stage, { recursive: true }).catch(() => undefined)
      }
    },
    aiInfo: () => invoke<AiInfo>('claude_info'),
    async http(request) {
      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(), request.timeoutMs ?? 60_000)
      try {
        const response = await fetch(request.url, {
          method: request.method ?? 'GET',
          headers: request.headers,
          body: request.body,
          signal: controller.signal,
        })
        const headers: Record<string, string> = {}
        response.headers.forEach((value, key) => (headers[key] = value))
        const bytes = request.responseType === 'bytes' ? new Uint8Array(await response.arrayBuffer()) : null
        const text = bytes ? '' : await response.text()
        const result: HttpResponse = { ok: response.ok, status: response.status, url: response.url, headers, text, bytes }
        return result
      } finally {
        clearTimeout(timer)
      }
    },
    run: (program, args, options = {}) =>
      invoke<RunResult>('run_program', { program, args, cwd: options.cwd ?? null, stdin: options.stdin ?? null }),
    secrets: {
      get: (name) => invoke<string | null>('secret_get', { name }),
      set: (name, value) => invoke('secret_set', { name, value }),
      remove: (name) => invoke('secret_remove', { name }),
    },
    files: {
      dataDir: () => appDataDir(),
      async readText(path) {
        const full = await resolvePath(path)
        return (await exists(full)) ? readTextFile(full) : null
      },
      writeText: async (path, text) => writeTextFile(await ensureParent(path), text),
      writeBytes: async (path, bytes) => writeFile(await ensureParent(path), bytes),
      async list(dir) {
        const full = await resolvePath(dir)
        if (!(await exists(full))) return []
        return (await readDir(full)).map((entry) => entry.name).sort()
      },
      async readBytes(path) {
        const full = await resolvePath(path)
        return (await exists(full)) ? readFile(full) : null
      },
      url: async (path) => convertFileSrc(await resolvePath(path)),
      homeDir: () => homeDir(),
      async pickFolder() {
        const picked = await open({ directory: true, multiple: false })
        return typeof picked === 'string' ? picked : null
      },
    },
    async openUrl(url) {
      if (/^[a-z][a-z0-9+.-]*:/i.test(url) && !/^file:/i.test(url)) return openUrl(url)
      await openPath(await resolvePath(decodeURIComponent(url.replace(/^file:\/\//i, ''))))
    },
    reveal: async (path) => revealItemInDir(await resolvePath(path)),
    copy: (text) => writeText(text),
    which: (program) => invoke<string | null>('which', { program }),
  }
}
