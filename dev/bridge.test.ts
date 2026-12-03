import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { serveFile } from './bridge'
import { runProcess } from './node-platform'

describe('the dev file route', () => {
  const root = mkdtempSync(join(tmpdir(), 'lore-bridge-'))
  const dataDir = join(root, 'data')
  let server: Server
  let base = ''
  beforeAll(async () => {
    writeFileSync(join(root, 'secret.txt'), 'outside')
    mkdirSync(join(dataDir, 'videos'), { recursive: true })
    writeFileSync(join(dataDir, 'videos', 'clip.mp4'), '0123456789')
    server = createServer((req, res) => {
      const url = new URL(req.url ?? '/', 'http://lore')
      void serveFile(dataDir, url.searchParams.get('path') ?? '', req.headers.range, res)
    })
    await new Promise<void>((resolve) => server.listen(0, resolve))
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/?path=`
  })
  afterAll(() => server.close())

  it('serves a whole file with its type', async () => {
    const response = await fetch(base + 'videos/clip.mp4')
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toBe('video/mp4')
    expect(response.headers.get('accept-ranges')).toBe('bytes')
    expect(await response.text()).toBe('0123456789')
  })

  it('serves a byte range', async () => {
    const response = await fetch(base + 'videos/clip.mp4', { headers: { range: 'bytes=2-5' } })
    expect(response.status).toBe(206)
    expect(response.headers.get('content-range')).toBe('bytes 2-5/10')
    expect(await response.text()).toBe('2345')
    const tail = await fetch(base + 'videos/clip.mp4', { headers: { range: 'bytes=-3' } })
    expect(await tail.text()).toBe('789')
    const open = await fetch(base + 'videos/clip.mp4', { headers: { range: 'bytes=8-' } })
    expect(await open.text()).toBe('89')
    expect((await fetch(base + 'videos/clip.mp4', { headers: { range: 'bytes=20-' } })).status).toBe(416)
  })

  it('refuses files outside the data folder', async () => {
    expect((await fetch(base + encodeURIComponent('../secret.txt'))).status).toBe(403)
    expect((await fetch(base + encodeURIComponent(join(root, 'secret.txt')))).status).toBe(403)
    expect((await fetch(base + 'missing.mp4')).status).toBe(404)
  })
})

describe('runProcess', () => {
  it('kills the child when its signal aborts', async () => {
    const stop = new AbortController()
    const started = performance.now()
    const pending = runProcess('/bin/sleep', ['30'], { signal: stop.signal })
    setTimeout(() => stop.abort(), 50)
    await expect(pending).rejects.toThrow('stopped')
    expect(performance.now() - started).toBeLessThan(5000)
  })
})
