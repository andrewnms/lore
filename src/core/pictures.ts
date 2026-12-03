import { platform } from '../platform'
import { brandSite, type Brand } from './brands'
import { BROWSER_HEADERS, absolute, innerLinks, tagsNamed } from './html'
import { loreDir } from './lore'

export const MIN_WIDTH = 600
export const MIN_HEIGHT = 300
const MAX_PICTURES = 4
const MAX_TRIED = 8
const NONE = 'none.txt'

export type PictureType = 'png' | 'jpg' | 'webp'

const SKIP = /logo|icon|avatar|sprite|favicon/i

function usable(url: string | null): url is string {
  if (!url || !/^https?:/i.test(url) || SKIP.test(url)) return false
  return !/\.(svg|ico|gif)$/i.test(new URL(url).pathname)
}

function widest(srcset: string | undefined): { url: string; width: number } | null {
  let best: { url: string; width: number } | null = null
  for (const part of (srcset ?? '').split(',')) {
    const [url, size] = part.trim().split(/\s+/)
    const width = Number(size?.match(/^(\d+)w$/)?.[1] ?? 0)
    if (url && width > (best?.width ?? 0)) best = { url, width }
  }
  return best
}

export function pictureUrls(html: string, pageUrl: string): string[] {
  const metas = tagsNamed(html, 'meta')
  const meta = (key: string) => metas.filter((m) => (m.property ?? m.name ?? '').toLowerCase() === key).map((m) => m.content)
  const found = [...meta('og:image'), ...meta('twitter:image')]
  for (const img of tagsNamed(html, 'img')) {
    const set = widest(img.srcset)
    if (set && set.width >= MIN_WIDTH) found.push(set.url)
    else if (Number(img.width) >= MIN_WIDTH) found.push(img.src)
  }
  return [...new Set(found.map((href) => absolute(href, pageUrl)).filter(usable))]
}

const u16be = (b: Uint8Array, i: number) => (b[i] << 8) | b[i + 1]
const u16le = (b: Uint8Array, i: number) => b[i] | (b[i + 1] << 8)
const u24le = (b: Uint8Array, i: number) => b[i] | (b[i + 1] << 8) | (b[i + 2] << 16)
const ascii = (b: Uint8Array, i: number, n: number) => String.fromCharCode(...b.subarray(i, i + n))

export function imageSize(b: Uint8Array): { type: PictureType; width: number; height: number } | null {
  if (b.length >= 24 && ascii(b, 1, 3) === 'PNG' && ascii(b, 12, 4) === 'IHDR') {
    const view = new DataView(b.buffer, b.byteOffset)
    return { type: 'png', width: view.getUint32(16), height: view.getUint32(20) }
  }
  if (b.length >= 4 && b[0] === 0xff && b[1] === 0xd8) {
    let i = 2
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) return null
      const marker = b[i + 1]
      if (marker === 0xff) {
        i++
        continue
      }
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) return { type: 'jpg', height: u16be(b, i + 5), width: u16be(b, i + 7) }
      i += 2 + u16be(b, i + 2)
    }
    return null
  }
  if (b.length >= 30 && ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 4) === 'WEBP') {
    const chunk = ascii(b, 12, 4)
    if (chunk === 'VP8 ') return { type: 'webp', width: u16le(b, 26) & 0x3fff, height: u16le(b, 28) & 0x3fff }
    if (chunk === 'VP8L') return { type: 'webp', width: 1 + (((b[22] & 0x3f) << 8) | b[21]), height: 1 + (((b[24] & 0x0f) << 10) | (b[23] << 2) | ((b[22] & 0xc0) >> 6)) }
    if (chunk === 'VP8X') return { type: 'webp', width: 1 + u24le(b, 24), height: 1 + u24le(b, 27) }
  }
  return null
}

const picturesDir = (brandId: number) => `${loreDir(brandId)}/pictures`

export async function brandPictures(brandId: number): Promise<string[]> {
  const dir = picturesDir(brandId)
  return (await platform().files.list(dir)).filter((name) => /^picture-\d+\.(png|jpg|webp)$/.test(name)).map((name) => `${dir}/${name}`)
}

async function get(url: string, bytes = false) {
  try {
    const response = await platform().http({ url, timeoutMs: 15_000, headers: BROWSER_HEADERS, responseType: bytes ? 'bytes' : 'text' })
    return response.ok ? response : null
  } catch {
    return null
  }
}

async function download(url: string) {
  const bytes = (await get(url, true))?.bytes
  const size = bytes && imageSize(bytes)
  return size && size.width >= MIN_WIDTH && size.height >= MIN_HEIGHT ? { bytes, type: size.type } : null
}

export async function ensureBrandPictures(brand: Pick<Brand, 'id' | 'url'>, today = new Date().toISOString().slice(0, 10)): Promise<string[]> {
  try {
    const site = brandSite(brand)
    if (!site) return []
    const have = await brandPictures(brand.id)
    if (have.length) return have
    const dir = picturesDir(brand.id)
    if ((await platform().files.readText(`${dir}/${NONE}`))?.trim() === today) return []
    const home = await get(site)
    const pages = home ? [home, ...(await Promise.all(innerLinks(home.text, home.url || site, 2).map((link) => get(link))))] : []
    const urls = [...new Set(pages.flatMap((page) => (page ? pictureUrls(page.text, page.url) : [])))].slice(0, MAX_TRIED)
    const kept = (await Promise.all(urls.map(download))).filter((picture) => picture !== null).slice(0, MAX_PICTURES)
    for (const [i, picture] of kept.entries()) await platform().files.writeBytes(`${dir}/picture-${i + 1}.${picture.type}`, picture.bytes)
    if (!kept.length) await platform().files.writeText(`${dir}/${NONE}`, today)
    return brandPictures(brand.id)
  } catch {
    return []
  }
}
