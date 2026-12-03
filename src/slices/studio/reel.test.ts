import { describe, expect, it } from 'vitest'
import {
  COVERED,
  EMBER,
  accentFor,
  ENTER_SECONDS,
  FPS,
  HEIGHT,
  MAX_SECONDS,
  WIDTH,
  CHECK_IDS,
  canSend,
  codeChecks,
  gradeOf,
  PICTURE_HEIGHT,
  fitText,
  frameBoxes,
  frameTimes,
  inkFor,
  overlaps,
  readAiChecks,
  readGrade,
  readReel,
  safeBox,
  sceneAt,
  shown,
  timeScenes,
  timeWords,
  totalSeconds,
  type AppName,
  placePictures,
} from './reel'

const scene = (_label: string, say: string, color: string | null = null) => ({ say, color })
const measure = (text: string, size: number) => text.length * size * 0.55

describe('caption timing', () => {
  it('fills the time it is given, word after word, with longer words held longer', () => {
    const words = timeWords('Your AI built it. Everything', 2, 3)
    expect(words[0].start).toBe(2)
    expect(words[words.length - 1].end).toBeCloseTo(5, 3)
    for (let i = 1; i < words.length; i++) expect(words[i].start).toBeCloseTo(words[i - 1].end, 3)
    const length = (i: number) => words[i].end - words[i].start
    expect(length(4)).toBeGreaterThan(length(0))
  })

  it('times scenes by reading speed, or by the voice when there is one', () => {
    const scenes = [scene('A', 'Your AI built it.'), scene('B', 'Nobody on your team ever saw it, and that costs you.')]
    const read = timeScenes(scenes)
    expect(read[0].start).toBe(0)
    expect(read[1].start).toBe(read[0].end)
    expect(read[1].end - read[1].start).toBeGreaterThan(read[0].end - read[0].start)
    const voiced = timeScenes(scenes, [1.5, 4.25])
    expect(voiced[1]).toMatchObject({ start: 1.5, end: 5.75 })
    expect(voiced[1].words[0].start).toBe(1.5)
    expect(totalSeconds(voiced)).toBe(5.75)
  })

  it('finds the scene for a moment', () => {
    const timed = timeScenes([scene('A', 'one two'), scene('B', 'three four five six seven')], [1, 2])
    expect(sceneAt(timed, 0.5)).toBe(0)
    expect(sceneAt(timed, 1.2)).toBe(1)
    expect(sceneAt(timed, 99)).toBe(1)
  })

  it('draws a new frame only when something moves: the words rising in, then each spoken word', () => {
    const timed = timeScenes([scene('A', 'one two'), scene('B', 'three four')], [1, 2])
    const times = frameTimes(timed)
    expect(times[0]).toBe(0)
    expect(times).toContain(1)
    expect(times).toContain(timed[0].words[1].start)
    expect(times).toContain(timed[1].words[1].start)
    expect(times.filter((t) => t < 1).length).toBe(Math.round(ENTER_SECONDS * FPS) + 1 + 1)
    expect([...times].sort((a, b) => a - b)).toEqual(times)
    expect(new Set(times).size).toBe(times.length)
    expect(Math.max(...times)).toBeLessThan(3)
  })
})

describe('covered areas', () => {
  it('keeps every app area inside the 1080 by 1920 frame', () => {
    for (const app of Object.keys(COVERED) as AppName[])
      for (const box of COVERED[app]) {
        expect(box.x).toBeGreaterThanOrEqual(0)
        expect(box.y).toBeGreaterThanOrEqual(0)
        expect(box.x + box.w).toBeLessThanOrEqual(WIDTH)
        expect(box.y + box.h).toBeLessThanOrEqual(HEIGHT)
      }
  })

  it('covers the top, the bottom and the right-hand buttons on each app', () => {
    expect(COVERED.tiktok.map((box) => box.what)).toEqual(['top tabs', 'name and caption', 'like and share buttons'])
    expect(COVERED.reels[1]).toMatchObject({ y: 1500, h: 420 })
    expect(COVERED.shorts[2]).toMatchObject({ x: 940, w: 140 })
  })

  it('puts the Brand name and the words where no app covers them, the words in the lower middle', () => {
    const safe = safeBox()
    const boxes = frameBoxes()
    for (const box of [safe, boxes.brand, boxes.words])
      for (const app of Object.keys(COVERED) as AppName[]) for (const area of COVERED[app]) expect(overlaps(box, area)).toBe(false)
    expect(overlaps(boxes.brand, boxes.words)).toBe(false)
    expect(boxes.words.y + boxes.words.h).toBeGreaterThan(HEIGHT * 0.6)
    expect(boxes.words.w).toBeGreaterThan(750)
  })
})

describe('scene layout maths', () => {
  const box = { x: 60, y: 300, w: 820, h: 900 }

  it('uses the biggest size that fits and sits the lines on the bottom of the box', () => {
    const fit = fitText('Ship it', box, measure)
    expect(fit.size).toBe(196)
    expect(fit.lines).toEqual([['Ship', 'it']])
    expect(fit.box.y + fit.box.h).toBeCloseTo(box.y + box.h)
  })

  it('wraps long words onto lines that each fit, stepping the size down when needed', () => {
    const fit = fitText('Connect the AI you already pay for and stop copying answers around', box, measure)
    for (const line of fit.lines) expect(measure(line.join(' '), fit.size)).toBeLessThanOrEqual(box.w)
    expect(fit.lines.length * fit.lineHeight).toBeLessThanOrEqual(box.h)
    expect(fit.lines.flat().join(' ')).toBe('Connect the AI you already pay for and stop copying answers around')
  })

  it('shows a picture whole in a box above the words, clear of what the apps cover', () => {
    const wide = frameBoxes({ w: 1200, h: 630 })
    expect(wide.picture).toMatchObject({ x: 60, w: 850 })
    expect(wide.picture!.h).toBeCloseTo(446.25)
    const tall = frameBoxes({ w: 900, h: 1600 })
    expect(tall.picture!.h).toBe(PICTURE_HEIGHT)
    expect(tall.picture!.w).toBeCloseTo(292.5)
    for (const boxes of [wide, tall]) {
      expect(boxes.words.y).toBeGreaterThan(boxes.picture!.y + boxes.picture!.h)
      for (const app of Object.keys(COVERED) as AppName[]) for (const area of COVERED[app]) expect(overlaps(boxes.picture!, area)).toBe(false)
    }
    expect(frameBoxes().picture).toBeNull()
  })

  it('shouts a short hook in capitals and keeps a longer line in sentence case', () => {
    expect(shown('your AI built it')).toBe('YOUR AI BUILT IT')
    expect(shown('Start free: team-brain.com')).toBe('START FREE: team-brain.com')
    expect(shown('nobody on your team ever saw the work')).toBe('Nobody on your team ever saw the work')
  })

  it('shrinks a word too wide for the box', () => {
    expect(fitText('Supercalifragilistic', box, measure).size).toBeLessThan(196)
  })

  it('picks dark words on a light card and white on a dark one', () => {
    expect(inkFor('#f5f5f7')).toBe('#111111')
    expect(inkFor('#101828')).toBe('#ffffff')
  })
})

describe('the script read()', () => {
  const answer = {
    about: 'Why your team never sees your AI work',
    scenes: [
      { say: 'Your AI built it. Who saw?', color: 'near black' },
      { say: 'Put it where the team works.', color: 'Hot Pink' },
      { say: 'Start free at team-brain.com.', color: 'Off White' },
    ],
  }

  it('reads a good script and keeps only Brand lock colours', () => {
    const reel = readReel(answer, ['Near Black', 'Off White'])
    expect(reel?.about).toBe('Why your team never sees your AI work')
    expect(reel?.scenes.map((s) => s.color)).toEqual(['Near Black', null, 'Off White'])
  })

  it('refuses fewer than three scenes, empty lines or a script far over 30 seconds', () => {
    expect(readReel({ ...answer, scenes: answer.scenes.slice(0, 2) })).toBeNull()
    expect(readReel({ about: 'x', scenes: [{ say: '' }, ...answer.scenes] })?.scenes).toHaveLength(3)
    expect(readReel({ ...answer, about: '' })).toBeNull()
    const long = { say: Array.from({ length: 30 }, () => 'go').join(' '), color: null }
    expect(MAX_SECONDS).toBe(30)
    expect(readReel({ ...answer, scenes: Array.from({ length: 8 }, () => long) })).toBeNull()
    expect(readReel('nope')).toBeNull()
  })
})

describe('the checklist grade and the 8.5 rule', () => {
  const clean = {
    about: 'AI work nobody sees',
    scenes: [
      { say: '40 hours of AI work. Seen?', color: null },
      { say: 'Brain puts it where your team works.', color: null },
      { say: 'Start free at team-brain.com.', color: null },
    ],
  }
  const facts = { seconds: 9, neverSay: ['game changer'], host: 'team-brain.com', pictures: [null, '/p.png'] }
  const failedIds = (checks: { id: string; pass: boolean }[]) => checks.filter((check) => !check.pass).map((check) => check.id)

  it('passes all eight code checks on a clean script', () => {
    const checks = codeChecks(clean, facts)
    expect(checks.map((check) => check.id)).toEqual(['hookShort', 'hookPull', 'sceneShort', 'length', 'neverSay', 'ctaShort', 'ctaAddress', 'picture'])
    expect(failedIds(checks)).toEqual([])
    expect(checks.every((check) => check.fix === null)).toBe(true)
  })

  it('fails exactly the broken checks and names the scene and the phrase', () => {
    const broken = {
      about: 'x',
      scenes: [
        { say: 'Your team never sees the AI work you do', color: null },
        { say: 'Brain is a game changer for teams.', color: null },
        { say: 'One two three four five six seven eight nine ten eleven twelve thirteen', color: null },
        { say: 'Start free today.', color: null },
      ],
    }
    const checks = codeChecks(broken, { ...facts, pictures: [] })
    expect(failedIds(checks)).toEqual(['hookShort', 'hookPull', 'sceneShort', 'neverSay', 'ctaAddress', 'picture'])
    const fix = Object.fromEntries(checks.map((check) => [check.id, check.fix]))
    expect(fix.sceneShort).toBe('Cut scene 3 to 10 words or fewer.')
    expect(fix.neverSay).toBe('Take out "game changer".')
    expect(fix.ctaAddress).toBe('End with team-brain.com.')
    expect(fix.picture).toBe('Add a real picture of your product to a middle scene.')
  })

  it('fails a video over 30 seconds and lets a Brand with no site pass the address check', () => {
    const checks = codeChecks(clean, { ...facts, seconds: 31, host: null })
    expect(failedIds(checks)).toEqual(['length'])
  })

  const passing = (count: number) => gradeOf(CHECK_IDS.map((id, i) => ({ id, pass: i < count, fix: i < count ? null : 'Fix it.' })))

  it('scores the share of checks passed: 12 is 10, 11 is 9.2 and goes to Check, 10 is 8.3 and does not', () => {
    expect(passing(12).score).toBe(10)
    expect(passing(11).score).toBe(9.2)
    expect(canSend(passing(11))).toBe(true)
    expect(passing(10).score).toBe(8.3)
    expect(canSend(passing(10))).toBe(false)
    expect(canSend(null)).toBe(false)
  })

  it('reads a saved grade back, and an old-shape grade as not graded', () => {
    expect(readGrade(JSON.parse(JSON.stringify(passing(11))))).toEqual(passing(11))
    expect(readGrade({ score: 8.6, parts: { hook: 9, read: 8, safe: 10, voice: 8.5, cta: 7 }, fixes: ['Say the price.'] })).toBeNull()
    expect(readGrade({ checks: passing(12).checks.slice(1) })).toBeNull()
  })

  it('reads the AI yes or no answers, with a default fix when a failed one has none', () => {
    const yes = { pass: true, fix: '' }
    const answer = { hookPain: yes, voice: { pass: false, fix: '' }, proof: { pass: false, fix: 'Say 40 hours.' }, ctaGet: yes }
    expect(readAiChecks(answer)).toEqual([
      { id: 'hookPain', pass: true, fix: null },
      { id: 'voice', pass: false, fix: "Rewrite the lines that do not sound like the Brand's Voice." },
      { id: 'proof', pass: false, fix: 'Say 40 hours.' },
      { id: 'ctaGet', pass: true, fix: null },
    ])
    expect(readAiChecks({ ...answer, voice: undefined })).toBeNull()
    expect(readAiChecks({ ...answer, voice: { pass: 'yes', fix: '' } })).toBeNull()
  })
})

describe('the highlight colour', () => {
  it('uses a strong Brand colour when there is one, and Lore ember when the Brand is all greys', () => {
    expect(accentFor(['#171717', '#f5f5f7', '#d6d5d1'])).toBe(EMBER)
    expect(accentFor(['#171717', '#2f6fed'])).toBe('#2f6fed')
  })
})

describe('line breaks', () => {
  it('never leaves one word alone on the last line when it can take a partner', () => {
    const fit = fitText('Connect ChatGPT, Claude or Grok and everyone sees it', { x: 0, y: 0, w: 1400, h: 900 }, (text, size) => text.length * size * 0.55, [100])
    expect(fit.lines[fit.lines.length - 1].length).toBeGreaterThan(1)
  })
})

describe('placePictures', () => {
  it('gives the middle scenes the Brand pictures in order, one each, and none to the first and last scene', () => {
    expect(placePictures(5, 2)).toEqual([
      { scene: 1, picture: 0 },
      { scene: 2, picture: 1 },
    ])
    expect(placePictures(3, 4)).toEqual([{ scene: 1, picture: 0 }])
    expect(placePictures(4, 0)).toEqual([])
    expect(placePictures(2, 3)).toEqual([])
  })
})
