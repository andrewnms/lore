import { findNeverSay } from '../../core/never'
import { isRecord, readEnum, readList, readString } from '../../core/read'

export const WIDTH = 1080
export const HEIGHT = 1920
export const MAX_SECONDS = 30
export const HOOK_SECONDS = 2
export const PASS = 8.5
export const WORDS_PER_SECOND = 2.7

export interface ReelScene {
  say: string
  color: string | null
}

export interface Reel {
  about: string
  scenes: ReelScene[]
}

export interface TimedWord {
  word: string
  start: number
  end: number
}

export interface TimedScene {
  start: number
  end: number
  words: TimedWord[]
}

export interface Box {
  x: number
  y: number
  w: number
  h: number
}

export type AppName = 'tiktok' | 'reels' | 'shorts'

export const APP_LABELS: Record<AppName, string> = { tiktok: 'TikTok', reels: 'Instagram Reels', shorts: 'YouTube Shorts' }

export const COVERED: Record<AppName, (Box & { what: string })[]> = {
  tiktok: [
    { x: 0, y: 0, w: WIDTH, h: 150, what: 'top tabs' },
    { x: 0, y: 1440, w: WIDTH, h: 480, what: 'name and caption' },
    { x: 960, y: 700, w: 120, h: 740, what: 'like and share buttons' },
  ],
  reels: [
    { x: 0, y: 0, w: WIDTH, h: 220, what: 'top bar' },
    { x: 0, y: 1500, w: WIDTH, h: 420, what: 'name and caption' },
    { x: 960, y: 820, w: 120, h: 680, what: 'like and share buttons' },
  ],
  shorts: [
    { x: 0, y: 0, w: WIDTH, h: 140, what: 'top bar' },
    { x: 0, y: 1540, w: WIDTH, h: 380, what: 'title and channel' },
    { x: 940, y: 860, w: 140, h: 680, what: 'like and share buttons' },
  ],
}

export const MARGIN = 60

export function overlaps(a: Box, b: Box): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
}

export function safeBox(): Box {
  const all = Object.values(COVERED).flat()
  const top = Math.max(...all.filter((box) => box.y === 0).map((box) => box.h)) + MARGIN
  const bottom = Math.min(...all.filter((box) => box.y + box.h === HEIGHT).map((box) => box.y)) - MARGIN
  const right = Math.min(...all.filter((box) => box.x + box.w === WIDTH && box.w < WIDTH).map((box) => box.x)) - MARGIN / 2
  return { x: MARGIN, y: top, w: right - MARGIN, h: bottom - top }
}

export function splitWords(text: string): string[] {
  return text.split(/\s+/).filter(Boolean)
}

function weight(word: string): number {
  return word.replace(/[^\p{L}\p{N}]/gu, '').length + 3 + (/[.!?]$/.test(word) ? 4 : /[,;:]$/.test(word) ? 2 : 0)
}

export function readingSeconds(text: string): number {
  const words = splitWords(text)
  return Math.max(1.2, words.length / WORDS_PER_SECOND + 0.3)
}

export function timeWords(text: string, start: number, seconds: number): TimedWord[] {
  const words = splitWords(text)
  const total = words.reduce((sum, word) => sum + weight(word), 0)
  let at = start
  return words.map((word) => {
    const length = (weight(word) / total) * seconds
    const timed = { word, start: round(at), end: round(at + length) }
    at += length
    return timed
  })
}

const round = (value: number) => Math.round(value * 1000) / 1000

export function timeScenes(scenes: ReelScene[], voiceSeconds?: (number | null)[]): TimedScene[] {
  let at = 0
  return scenes.map((scene, index) => {
    const seconds = voiceSeconds?.[index] ?? readingSeconds(scene.say)
    const timed = { start: round(at), end: round(at + seconds), words: timeWords(scene.say, at, seconds) }
    at += seconds
    return timed
  })
}

export function totalSeconds(timed: TimedScene[]): number {
  return timed.length ? timed[timed.length - 1].end : 0
}

export function wordAt(scene: TimedScene, t: number): number {
  const index = scene.words.findIndex((word) => t < word.end)
  return index === -1 ? scene.words.length - 1 : index
}

export function sceneAt(timed: TimedScene[], t: number): number {
  const index = timed.findIndex((scene) => t < scene.end)
  return index === -1 ? timed.length - 1 : index
}

export interface Lines {
  size: number
  lines: string[][]
  lineHeight: number
  box: Box
}

export const SIZES = [196, 176, 160, 146, 134, 122, 112, 102, 94, 86]

export function fitText(text: string, box: Box, measure: (text: string, size: number) => number, sizes = SIZES): Lines {
  const words = splitWords(text)
  for (const size of sizes) {
    const lineHeight = Math.round(size * 1.02)
    const lines: string[][] = []
    let line: string[] = []
    let fits = true
    for (const word of words) {
      if (measure([...line, word].join(' '), size) <= box.w) line.push(word)
      else {
        if (measure(word, size) > box.w) fits = false
        if (line.length) lines.push(line)
        line = [word]
      }
    }
    if (line.length) lines.push(line)
    const last = lines[lines.length - 1]
    const before = lines[lines.length - 2]
    if (before && last.length === 1 && before.length >= 3 && measure([before[before.length - 1], ...last].join(' '), size) <= box.w) last.unshift(before.pop()!)
    const height = lines.length * lineHeight
    if (fits && height <= box.h) return { size, lines, lineHeight, box: { x: box.x, y: box.y + box.h - height, w: box.w, h: height } }
  }
  const size = sizes[sizes.length - 1]
  const lineHeight = Math.round(size * 1.02)
  return { size, lines: [words], lineHeight, box: { ...box, y: box.y + box.h - lineHeight, h: lineHeight } }
}

export const PICTURE_HEIGHT = 520

export function frameBoxes(picture?: { w: number; h: number }): { brand: Box; picture: Box | null; words: Box } {
  const safe = safeBox()
  const inset = 30
  const brand = { x: safe.x + inset, y: safe.y, w: safe.w - inset * 2, h: 60 }
  const bottom = safe.y + safe.h - 60
  const card = picture ? contain(picture, { x: safe.x, y: brand.y + brand.h + 60, w: safe.w, h: PICTURE_HEIGHT }) : null
  const top = card ? card.y + card.h + 56 : brand.y + brand.h + 220
  return { brand, picture: card, words: { x: safe.x + inset, y: top, w: safe.w - inset * 2, h: bottom - top } }
}

export function contain(image: { w: number; h: number }, box: Box): Box {
  const scale = Math.min(box.w / image.w, box.h / image.h)
  const w = image.w * scale
  const h = image.h * scale
  return { x: box.x + (box.w - w) / 2, y: box.y, w, h }
}

export const SHOUT_WORDS = 5

export function shown(text: string): string {
  const clean = text.trim()
  if (splitWords(clean).length <= SHOUT_WORDS) return clean.replace(/\S+/g, (word) => (/\w\.\w/.test(word) ? word : word.toUpperCase()))
  return clean.charAt(0).toUpperCase() + clean.slice(1)
}

export const FPS = 30
export const ENTER_SECONDS = 0.3

export function frameTimes(timed: TimedScene[], fps = FPS): number[] {
  const steps = Math.round(ENTER_SECONDS * fps)
  const times = new Set<number>()
  for (const scene of timed) {
    for (let i = 0; i <= steps; i++) {
      const t = round(scene.start + i / fps)
      if (t < scene.end) times.add(t)
    }
    for (const word of scene.words) if (word.start < scene.end) times.add(round(word.start))
  }
  return [...times].sort((a, b) => a - b)
}

export function luminance(hex: string): number {
  const value = hex.replace('#', '')
  const full = value.length === 3 ? [...value].map((c) => c + c).join('') : value.slice(0, 6)
  const [r, g, b] = [0, 2, 4].map((i) => {
    const c = parseInt(full.slice(i, i + 2), 16) / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

export const EMBER = '#ff4a1c'

export function saturation(hex: string): { s: number; l: number } {
  const value = hex.replace('#', '')
  const full = value.length === 3 ? [...value].map((c) => c + c).join('') : value.slice(0, 6)
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16) / 255)
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const l = (max + min) / 2
  const s = max === min ? 0 : (max - min) / (1 - Math.abs(2 * l - 1))
  return { s, l }
}

export function accentFor(hexes: string[]): string {
  return hexes.find((hex) => {
    const { s, l } = saturation(hex)
    return s >= 0.5 && l >= 0.3 && l <= 0.7
  }) ?? EMBER
}

export function inkFor(hex: string): string {
  return luminance(hex) > 0.4 ? '#111111' : '#ffffff'
}

export const REEL_SCHEMA = {
  type: 'object',
  required: ['about', 'scenes'],
  properties: {
    about: { type: 'string', description: 'What the video is about, in at most 8 plain words' },
    scenes: {
      type: 'array',
      minItems: 3,
      maxItems: 7,
      items: {
        type: 'object',
        required: ['say', 'color'],
        properties: {
          say: { type: 'string', description: 'One idea: what the voice says, which is also the big words on screen. At most 10 words; scene 1 at most 6' },
          color: { type: 'string', description: 'The name of one Brand lock colour for the card behind the words' },
        },
      },
    },
  },
}

export function readScene(value: unknown, colors: string[]): ReelScene | null {
  if (!isRecord(value)) return null
  const say = readString(value.say, 160)
  if (!say) return null
  const color = readString(value.color)
  return { say, color: colors.find((name) => name.toLowerCase() === color?.toLowerCase()) ?? null }
}

export function readReel(value: unknown, colors: string[] = []): Reel | null {
  if (!isRecord(value)) return null
  const about = readString(value.about, 120)
  const scenes = readList(value.scenes, (scene) => readScene(scene, colors), 8)
  if (!about || scenes.length < 3) return null
  const spoken = scenes.reduce((sum, scene) => sum + splitWords(scene.say).length, 0)
  if (spoken / WORDS_PER_SECOND > MAX_SECONDS + 5) return null
  return { about, scenes }
}

export function reelText(reel: Reel): string {
  return reel.scenes.map((scene, index) => `Scene ${index + 1}: ${scene.say}`).join('\n')
}

export const CHECK_IDS = ['hookShort', 'hookPain', 'hookPull', 'sceneShort', 'length', 'neverSay', 'voice', 'proof', 'ctaShort', 'ctaAddress', 'ctaGet', 'picture'] as const
export type CheckId = (typeof CHECK_IDS)[number]

type CheckRule = { label: string; fix: string; by: 'lore' | 'you' } & ({ judge: 'code' } | { judge: 'ai'; ask: string })

export const CHECKS = {
  hookShort: { label: 'The first line is short', judge: 'code', fix: 'Cut the first line to 6 words or fewer.', by: 'lore' },
  hookPain: {
    label: 'The first line is about the viewer',
    judge: 'ai',
    ask: 'Does scene 1 name a problem or cost the viewer already has, in their own words, without naming the Brand?',
    fix: 'Open on a problem the viewer has, in their words.',
    by: 'lore',
  },
  hookPull: { label: 'The first line has a number or a question', judge: 'code', fix: 'Put a number in the first line, or end it with a question.', by: 'lore' },
  sceneShort: { label: 'Every line is short', judge: 'code', fix: 'Cut every line to 10 words or fewer.', by: 'lore' },
  length: { label: `It is ${MAX_SECONDS} seconds or less`, judge: 'code', fix: `Cut it to ${MAX_SECONDS} seconds or less.`, by: 'lore' },
  neverSay: { label: 'Nothing from the Never-say list', judge: 'code', fix: 'Take out what is on the Never-say list.', by: 'lore' },
  voice: {
    label: 'It sounds like us',
    judge: 'ai',
    ask: "Is every scene free of what the Brand's Voice rules say not to do (hype, buzzwords, vague claims)? Answer true unless a scene clearly breaks a rule, and name that scene in the fix.",
    fix: "Rewrite the lines that do not sound like the Brand's Voice.",
    by: 'lore',
  },
  proof: {
    label: 'It shows one real example',
    judge: 'ai',
    ask: "Does one middle scene give a concrete example or number that is stated in the Brand's Lore, not made up?",
    fix: 'Add one real example with a number from the Lore.',
    by: 'lore',
  },
  ctaShort: { label: 'The last line is short', judge: 'code', fix: 'Cut the last line to 8 words or fewer.', by: 'lore' },
  ctaAddress: { label: 'The last line has your web address', judge: 'code', fix: 'End with your web address.', by: 'lore' },
  ctaGet: {
    label: 'The last line says what you get',
    judge: 'ai',
    ask: 'Does the last scene say what the viewer gets if they act (like "start free"), not only where to go?',
    fix: 'Say what they get in the last line, like "Start free".',
    by: 'lore',
  },
  picture: { label: 'It shows a real picture', judge: 'code', fix: 'Add a real picture of your product to a middle scene.', by: 'you' },
} as const satisfies Record<CheckId, CheckRule>

type Judged<J> = { [K in CheckId]: (typeof CHECKS)[K]['judge'] extends J ? K : never }[CheckId]
export type CodeCheckId = Judged<'code'>
export type AiCheckId = Judged<'ai'>
export const AI_CHECK_IDS = CHECK_IDS.filter((id): id is AiCheckId => CHECKS[id].judge === 'ai')

export interface Check {
  id: CheckId
  pass: boolean
  fix: string | null
}

export interface Grade {
  score: number
  checks: Check[]
}

export interface CodeFacts {
  seconds: number
  neverSay: string[]
  host: string | null
  pictures: (string | null)[]
}

export function siteHost(site: string | null): string | null {
  return site ? new URL(site).hostname.replace(/^www\./, '').toLowerCase() : null
}

// The writer aims for 10 words a scene and miscounts by one or two, so the check allows 12.
export const SCENE_WORDS = 12

export function codeChecks(reel: Reel, facts: CodeFacts): Check[] {
  const words = reel.scenes.map((scene) => splitWords(scene.say).length)
  const last = reel.scenes[reel.scenes.length - 1].say
  const first = reel.scenes[0].say
  const long = words.findIndex((count) => count > SCENE_WORDS)
  const [said] = findNeverSay(reelText(reel), facts.neverSay)
  const failed: Record<CodeCheckId, string | null> = {
    hookShort: words[0] > 6 ? CHECKS.hookShort.fix : null,
    hookPull: /\d|\?/.test(first) ? null : CHECKS.hookPull.fix,
    sceneShort: long === -1 ? null : `Cut scene ${long + 1} to 10 words or fewer.`,
    length: facts.seconds > MAX_SECONDS ? CHECKS.length.fix : null,
    neverSay: said ? `Take out "${said}".` : null,
    ctaShort: words[words.length - 1] > 8 ? CHECKS.ctaShort.fix : null,
    ctaAddress: facts.host && !last.toLowerCase().includes(facts.host) ? `End with ${facts.host}.` : null,
    picture: facts.pictures.slice(0, reel.scenes.length).some(Boolean) ? null : CHECKS.picture.fix,
  }
  return (Object.keys(failed) as CodeCheckId[]).map((id) => ({ id, pass: failed[id] === null, fix: failed[id] }))
}

export const AI_GRADE_SCHEMA = {
  type: 'object',
  required: [...AI_CHECK_IDS],
  properties: Object.fromEntries(
    AI_CHECK_IDS.map((id) => [
      id,
      {
        type: 'object',
        required: ['pass', 'fix'],
        properties: {
          pass: { type: 'boolean', description: CHECKS[id].ask },
          fix: { type: 'string', description: 'One plain change of at most 14 words that would make it a yes; empty when it passes' },
        },
      },
    ]),
  ),
}

export function readAiChecks(value: unknown): Check[] | null {
  if (!isRecord(value)) return null
  const checks: Check[] = []
  for (const id of AI_CHECK_IDS) {
    const answer = value[id]
    if (!isRecord(answer) || typeof answer.pass !== 'boolean') return null
    checks.push({ id, pass: answer.pass, fix: answer.pass ? null : (readString(answer.fix, 200) ?? CHECKS[id].fix) })
  }
  return checks
}

export function gradeOf(checks: Check[]): Grade {
  const byId = new Map(checks.map((check) => [check.id, check]))
  const all = CHECK_IDS.map((id) => byId.get(id) ?? { id, pass: false, fix: CHECKS[id].fix })
  const passed = all.filter((check) => check.pass).length
  return { score: Math.round((100 * passed) / all.length) / 10, checks: all }
}

export function readGrade(value: unknown): Grade | null {
  if (!isRecord(value) || !Array.isArray(value.checks)) return null
  const checks = readList(value.checks, (check) => {
    if (!isRecord(check)) return null
    const id = readEnum(check.id, CHECK_IDS)
    return id && typeof check.pass === 'boolean' ? { id, pass: check.pass, fix: check.pass ? null : (readString(check.fix, 200) ?? CHECKS[id].fix) } : null
  })
  if (CHECK_IDS.some((id) => !checks.some((check) => check.id === id))) return null
  return gradeOf(checks)
}

export const passedCount = (grade: Grade) => grade.checks.filter((check) => check.pass).length

export const failedChecks = (grade: Grade) => grade.checks.filter((check) => !check.pass)

export function canSend(grade: Grade | null): boolean {
  return grade !== null && grade.score >= PASS
}

export function placePictures(scenes: number, pictures: number): { scene: number; picture: number }[] {
  return Array.from({ length: Math.max(0, Math.min(scenes - 2, pictures)) }, (_, picture) => ({ scene: picture + 1, picture }))
}
