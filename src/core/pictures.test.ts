import { describe, expect, it } from 'vitest'
import { platform } from '../platform'
import { addBrand } from './brands'
import { brandPictures, ensureBrandPictures, imageSize, pictureUrls } from './pictures'
import { startTest } from './testing'

const le = (n: number, size: number) => Array.from({ length: size }, (_, i) => (n >> (8 * i)) & 0xff)
const be = (n: number, size: number) => le(n, size).reverse()
const text = (s: string) => [...s].map((c) => c.charCodeAt(0))

const png = (w: number, h: number) => new Uint8Array([0x89, ...text('PNG'), 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, ...text('IHDR'), ...be(w, 4), ...be(h, 4), 8, 6, 0, 0, 0])
const jpg = (w: number, h: number) => new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xc2, 0, 17, 8, ...be(h, 2), ...be(w, 2), 3, 0, 0, 0, 0, 0, 0])
const webp = (chunk: string, body: number[]) => new Uint8Array([...text('RIFF'), 0, 0, 0, 0, ...text('WEBP'), ...text(chunk), 0, 0, 0, 0, ...body, ...new Array(12).fill(0)])

describe('pictureUrls', () => {
  it('finds the share pictures and wide page pictures, absolute, once, and skips logos, icons and small or vector files', () => {
    const html = `<head>
<meta property="og:image" content="/share.jpg">
<meta name="twitter:image" content="https://cdn.bramble.co/share.jpg?v=2">
<meta property="og:image" content="https://bramble.co/brand-logo.png">
</head><body>
<img src="/hero.jpg" width="1200">
<img src="/small.jpg" width="300">
<img src="/team-small.jpg" srcset="/team-400.jpg 400w, /team-1600.jpg 1600w, /team-800.jpg 800w">
<img src="/anim.gif" width="900">
<img src="/shape.svg" width="900">
<img src="/avatars/ana.jpg" width="900">
<img src="/hero.jpg" width="1200">
<img src="/no-size.jpg">
</body>`
    expect(pictureUrls(html, 'https://bramble.co/about')).toEqual([
      'https://bramble.co/share.jpg',
      'https://cdn.bramble.co/share.jpg?v=2',
      'https://bramble.co/hero.jpg',
      'https://bramble.co/team-1600.jpg',
    ])
  })
})

describe('imageSize', () => {
  it('reads the size from PNG, JPEG and WebP headers', () => {
    expect(imageSize(png(1200, 630))).toEqual({ type: 'png', width: 1200, height: 630 })
    expect(imageSize(jpg(1600, 900))).toEqual({ type: 'jpg', width: 1600, height: 900 })
    expect(imageSize(webp('VP8X', [0, 0, 0, 0, ...le(1199, 3), ...le(629, 3)]))).toEqual({ type: 'webp', width: 1200, height: 630 })
    expect(imageSize(webp('VP8L', [0x2f, ...le(1199 | (629 << 14), 4)]))).toEqual({ type: 'webp', width: 1200, height: 630 })
    expect(imageSize(webp('VP8 ', [0, 0, 0, 0x9d, 0x01, 0x2a, ...le(1024, 2), ...le(768, 2)]))).toEqual({ type: 'webp', width: 1024, height: 768 })
  })

  it('gives null for anything it cannot read', () => {
    expect(imageSize(new TextEncoder().encode('<html>not found</html>'))).toBeNull()
    expect(imageSize(new Uint8Array([0xff, 0xd8, 0x00]))).toBeNull()
  })
})

describe('ensureBrandPictures', () => {
  const site = (body: string) => `<html><head><meta property="og:image" content="/share.png"></head><body><a href="/about">About</a>${body}</body></html>`

  it('saves the big real pictures from the home page and an inner page once, under the Brand folder', async () => {
    const fake = await startTest({
      http: {
        'https://bramble.co': site('<img src="/tiny.jpg" width="800">'),
        'https://bramble.co/about': '<img src="/bakery.jpg" width="1400">',
        'https://bramble.co/share.png': { bytes: png(1200, 630) },
        'https://bramble.co/tiny.jpg': { bytes: jpg(800, 200) },
        'https://bramble.co/bakery.jpg': { bytes: jpg(1400, 900) },
      },
    })
    const brand = await addBrand({ name: 'Bramble', url: 'https://bramble.co' })
    const saved = await ensureBrandPictures(brand)
    expect(saved).toEqual([`brands/${brand.id}/pictures/picture-1.png`, `brands/${brand.id}/pictures/picture-2.jpg`])
    expect(await platform().files.readBytes(saved[1])).toEqual(jpg(1400, 900))
    const calls = fake.calls.http.length
    expect(await ensureBrandPictures(brand)).toEqual(saved)
    expect(fake.calls.http.length).toBe(calls)
  })

  it('remembers for the day that a site had no picture, and never throws', async () => {
    const fake = await startTest({ http: { 'https://plain.example': '<h1>Words only</h1>' } })
    const brand = await addBrand({ name: 'Plain', url: 'https://plain.example' })
    expect(await ensureBrandPictures(brand, '2026-12-03')).toEqual([])
    expect(await platform().files.readText(`brands/${brand.id}/pictures/none.txt`)).toBe('2026-12-03')
    expect(await ensureBrandPictures(brand, '2026-12-03')).toEqual([])
    expect(fake.calls.http.length).toBe(1)
    await ensureBrandPictures(brand, '2026-12-04')
    expect(fake.calls.http.length).toBe(2)
    expect(await brandPictures(brand.id)).toEqual([])
    const gone = await addBrand({ name: 'Gone', url: 'https://gone.example' })
    expect(await ensureBrandPictures(gone)).toEqual([])
    expect(await ensureBrandPictures(await addBrand({ name: 'No site', url: null }))).toEqual([])
  })
})
