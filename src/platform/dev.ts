import { stoppedAi } from './claude'
import type { AiResult, HttpResponse, Platform } from './types'

async function request<T>(origin: string, op: string, args: unknown[], signal?: AbortSignal): Promise<T> {
  const response = await fetch(`${origin}/__lore/${op}`, { method: 'POST', body: JSON.stringify(args), signal })
  const payload = (await response.json()) as { result?: T; error?: string }
  if (!response.ok || payload.error) throw new Error(payload.error ?? `The dev bridge failed on ${op}`)
  return payload.result as T
}

function toBase64(bytes: Uint8Array): string {
  let binary = ''
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(binary)
}

function fromBase64(text: string): Uint8Array {
  return Uint8Array.from(atob(text), (c) => c.charCodeAt(0))
}

export function devPlatform(origin = ''): Platform {
  const call = <T,>(op: string, ...args: unknown[]) => request<T>(origin, op, args)
  return {
    kind: 'dev',
    sql: {
      select: (query, params = []) => call('sql.select', query, params),
      execute: (query, params = []) => call('sql.execute', query, params),
    },
    async ai({ signal, ...rest }) {
      const started = performance.now()
      if (signal?.aborted) return stoppedAi(0)
      try {
        return await request<AiResult>(origin, 'ai', [rest], signal)
      } catch (error) {
        if (signal?.aborted) return stoppedAi(Math.round(performance.now() - started))
        throw error
      }
    },
    aiInfo: () => call('aiInfo'),
    async http(request) {
      const response = await call<Omit<HttpResponse, 'bytes'> & { bytes: string | null }>('http', request)
      return { ...response, bytes: response.bytes ? fromBase64(response.bytes) : null }
    },
    run: (program, args, options = {}) => call('run', program, args, options),
    secrets: {
      get: (name) => call('secrets.get', name),
      set: (name, value) => call('secrets.set', name, value),
      remove: (name) => call('secrets.remove', name),
    },
    files: {
      dataDir: () => call('files.dataDir'),
      readText: (path) => call('files.readText', path),
      writeText: (path, text) => call('files.writeText', path, text),
      writeBytes: (path, bytes) => call('files.writeBytes', path, toBase64(bytes)),
      list: (dir) => call('files.list', dir),
      async readBytes(path) {
        const base64 = await call<string | null>('files.readBytes', path)
        return base64 === null ? null : fromBase64(base64)
      },
      url: async (path) => `${origin}/__lore/file?path=${encodeURIComponent(path)}`,
      homeDir: () => call('files.homeDir'),
      pickFolder: async () => null,
    },
    async openUrl(url) {
      if (/^https?:/i.test(url)) window.open(url, '_blank', 'noopener')
      else await call('openUrl', url)
    },
    reveal: (path) => call('reveal', path),
    copy: (text) => navigator.clipboard.writeText(text),
    which: (program) => call('which', program),
  }
}
