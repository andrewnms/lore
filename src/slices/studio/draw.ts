import type { BrandLock } from '../../core/lore'
import { ENTER_SECONDS, accentFor, HEIGHT, WIDTH, fitText, frameBoxes, inkFor, sceneAt, shown, wordAt, type Reel, type TimedScene } from './reel'

export interface Look {
  colors: Record<string, string>
  fallback: string
  accent: string
  brand: string
  pictures: (HTMLImageElement | null)[]
}

const FONT = '"Helvetica Neue", Helvetica, Arial, sans-serif'

export function lookFor(lock: BrandLock, brand: string, pictures: (HTMLImageElement | null)[]): Look {
  const colors = Object.fromEntries(lock.colors.map((c) => [c.name, c.hex]))
  return { colors, fallback: lock.colors[0]?.hex ?? '#111111', accent: accentFor(lock.colors.map((c) => c.hex)), brand, pictures }
}

const ease = (x: number) => 1 - (1 - Math.min(1, Math.max(0, x))) ** 3

export function drawFrame(ctx: CanvasRenderingContext2D, reel: Reel, timed: TimedScene[], t: number, look: Look) {
  const index = sceneAt(timed, t)
  const scene = reel.scenes[index]
  const time = timed[index]
  const picture = look.pictures[index]
  const shownPicture = picture?.complete && picture.naturalWidth ? picture : null
  const background = (scene.color && look.colors[scene.color]) || look.fallback
  const ink = inkFor(background)
  const boxes = frameBoxes(shownPicture ? { w: shownPicture.naturalWidth, h: shownPicture.naturalHeight } : undefined)
  const enter = index === 0 ? 1 : ease((t - time.start) / ENTER_SECONDS)
  const lift = (1 - enter) * 60

  ctx.globalAlpha = 1
  ctx.fillStyle = background
  ctx.fillRect(0, 0, WIDTH, HEIGHT)
  if (shownPicture && boxes.picture) {
    const card = boxes.picture
    const steady = look.pictures[index - 1] === picture
    const y = card.y + (steady ? 0 : lift)
    ctx.save()
    ctx.globalAlpha = steady ? 1 : enter
    ctx.beginPath()
    ctx.roundRect(card.x, y, card.w, card.h, 28)
    ctx.clip()
    ctx.drawImage(shownPicture, card.x, y, card.w, card.h)
    ctx.restore()
    ctx.globalAlpha = (steady ? 1 : enter) * 0.2
    ctx.strokeStyle = ink
    ctx.lineWidth = 3
    ctx.beginPath()
    ctx.roundRect(card.x, y, card.w, card.h, 28)
    ctx.stroke()
    ctx.globalAlpha = 1
  }

  ctx.textBaseline = 'alphabetic'
  ctx.textAlign = 'left'
  ctx.fillStyle = ink
  ctx.globalAlpha = 0.72
  ctx.font = `700 40px ${FONT}`
  ctx.letterSpacing = '6px'
  ctx.fillText(look.brand.toUpperCase(), boxes.brand.x, boxes.brand.y + 40)
  ctx.globalAlpha = 1

  const text = shown(scene.say)
  ctx.letterSpacing = '0px'
  const measure = (line: string, size: number) => {
    ctx.font = `700 ${size}px ${FONT}`
    ctx.letterSpacing = `${-size * 0.04}px`
    return ctx.measureText(line).width
  }
  const fit = fitText(text, boxes.words, measure)
  const top = boxes.picture ? boxes.words.y : fit.box.y
  const spoken = wordAt(time, t)
  ctx.font = `700 ${fit.size}px ${FONT}`
  ctx.letterSpacing = `${-fit.size * 0.04}px`
  const space = measure(' ', fit.size)
  let word = 0
  fit.lines.forEach((line, row) => {
    let x = fit.box.x
    const y = top + (row + 1) * fit.lineHeight - fit.size * 0.2 + lift
    for (const piece of line) {
      ctx.globalAlpha = enter * (word <= spoken ? 1 : 0.42)
      ctx.fillStyle = word === spoken ? look.accent : ink
      ctx.fillText(piece, x, y)
      x += measure(piece, fit.size) + space
      word++
    }
  })
  ctx.globalAlpha = 1
  ctx.letterSpacing = '0px'
}

export function frameCanvas(): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = WIDTH
  canvas.height = HEIGHT
  return canvas
}

async function png(canvas: HTMLCanvasElement): Promise<Uint8Array> {
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
  if (!blob) throw new Error('Could not save a frame')
  return new Uint8Array(await blob.arrayBuffer())
}

export class Stopped extends Error {
  constructor() {
    super('stopped')
  }
}

export async function renderFrames(
  draw: (ctx: CanvasRenderingContext2D, t: number) => void,
  times: number[],
  save: (index: number, bytes: Uint8Array) => Promise<void>,
  signal: AbortSignal,
  onProgress: (done: number) => void,
): Promise<void> {
  const canvas = frameCanvas()
  const ctx = canvas.getContext('2d')!
  for (const [index, t] of times.entries()) {
    if (signal.aborted) throw new Stopped()
    draw(ctx, t)
    await save(index, await png(canvas))
    onProgress(index + 1)
  }
}
