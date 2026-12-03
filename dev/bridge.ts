import { createReadStream } from 'node:fs'
import { realpath, stat } from 'node:fs/promises'
import { extname, isAbsolute, join, resolve, sep } from 'node:path'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Plugin } from 'vite'
import type { AiRequest, Platform } from '../src/platform/types.ts'
import { nodePlatform } from './node-platform.ts'

const CONTENT_TYPES: Record<string, string> = {
  '.mp4': 'video/mp4',
  '.m4v': 'video/mp4',
  '.mov': 'video/quicktime',
  '.webm': 'video/webm',
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.wav': 'audio/wav',
  '.aiff': 'audio/aiff',
  '.aif': 'audio/aiff',
  '.ogg': 'audio/ogg',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.pdf': 'application/pdf',
  '.json': 'application/json',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.csv': 'text/csv; charset=utf-8',
}

async function body(req: IncomingMessage): Promise<unknown[]> {
  let text = ''
  for await (const chunk of req) text += chunk
  return text ? JSON.parse(text) : []
}

async function call(platform: Platform, op: string, args: unknown[], signal: AbortSignal): Promise<unknown> {
  if (op === 'ai') return platform.ai({ ...(args[0] as AiRequest), signal })
  if (op === 'files.writeBytes') {
    const [path, base64] = args as [string, string]
    return platform.files.writeBytes(path, new Uint8Array(Buffer.from(base64, 'base64')))
  }
  if (op === 'files.readBytes') {
    const bytes = await platform.files.readBytes(args[0] as string)
    return bytes ? Buffer.from(bytes).toString('base64') : null
  }
  if (op === 'http') {
    const response = await platform.http(args[0] as Parameters<Platform['http']>[0])
    return { ...response, bytes: response.bytes ? Buffer.from(response.bytes).toString('base64') : null }
  }
  const [group, name] = op.includes('.') ? op.split('.') : [null, op]
  const target = (group ? (platform as unknown as Record<string, Record<string, unknown>>)[group] : platform) as Record<string, unknown>
  const fn = target?.[name]
  if (typeof fn !== 'function') throw new Error(`The dev bridge has no ${op}`)
  return fn.apply(target, args)
}

export async function serveFile(dataDir: string, path: string, range: string | undefined, res: ServerResponse): Promise<void> {
  const root = await realpath(dataDir)
  let full: string
  try {
    full = await realpath(isAbsolute(path) ? path : join(root, path))
  } catch {
    res.statusCode = 404
    return void res.end()
  }
  const info = await stat(full)
  if (!full.startsWith(root + sep) || !info.isFile()) {
    res.statusCode = full.startsWith(root + sep) ? 404 : 403
    return void res.end()
  }
  res.setHeader('content-type', CONTENT_TYPES[extname(full).toLowerCase()] ?? 'application/octet-stream')
  res.setHeader('accept-ranges', 'bytes')
  const match = range && /^bytes=(\d*)-(\d*)$/.exec(range.trim())
  if (!match || (!match[1] && !match[2])) {
    res.setHeader('content-length', info.size)
    return void createReadStream(full).pipe(res)
  }
  const start = match[1] ? Number(match[1]) : Math.max(0, info.size - Number(match[2]))
  const end = match[1] && match[2] ? Math.min(Number(match[2]), info.size - 1) : info.size - 1
  if (start > end || start >= info.size) {
    res.statusCode = 416
    res.setHeader('content-range', `bytes */${info.size}`)
    return void res.end()
  }
  res.statusCode = 206
  res.setHeader('content-range', `bytes ${start}-${end}/${info.size}`)
  res.setHeader('content-length', end - start + 1)
  createReadStream(full, { start, end }).pipe(res)
}

export function loreBridge(): Plugin {
  return {
    name: 'lore-bridge',
    apply: 'serve',
    configureServer(server) {
      const dataDir = resolve(server.config.root, '.dev-data', String(server.config.server.port))
      let platform: Platform | null = null
      const get = () => (platform ??= nodePlatform(dataDir))
      server.middlewares.use('/__lore', async (req, res) => {
        const url = new URL(req.url ?? '/', 'http://lore')
        if (url.pathname === '/file') {
          get()
          return serveFile(dataDir, url.searchParams.get('path') ?? '', req.headers.range, res).catch(() => {
            res.statusCode = 500
            res.end()
          })
        }
        const stop = new AbortController()
        res.on('close', () => res.writableEnded || stop.abort())
        res.setHeader('content-type', 'application/json')
        try {
          const result = await call(get(), url.pathname.slice(1), await body(req), stop.signal)
          res.end(JSON.stringify({ result: result ?? null }))
        } catch (error) {
          res.statusCode = 500
          res.end(JSON.stringify({ error: error instanceof Error ? error.message : String(error) }))
        }
      })
    },
  }
}
