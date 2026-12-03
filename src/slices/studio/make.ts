import { platform } from '../../platform'
import { askJson } from '../../core/ai'
import { addDraft } from '../../core/drafts'
import { brandSite, getBrand } from '../../core/brands'
import { ensureBrandPictures } from '../../core/pictures'
import { readBrandLock, readLore, type BrandLock } from '../../core/lore'
import { neverSayPhrases } from '../../core/never'
import { isRecord, readJson, readList, readNumber, readString } from '../../core/read'
import {
  AI_CHECK_IDS,
  AI_GRADE_SCHEMA,
  CHECKS,
  HOOK_SECONDS,
  MAX_SECONDS,
  PASS,
  REEL_SCHEMA,
  canSend,
  codeChecks,
  failedChecks,
  gradeOf,
  placePictures,
  readAiChecks,
  readGrade,
  readReel,
  reelText,
  siteHost,
  timeScenes,
  totalSeconds,
  type Grade,
  type Reel,
} from './reel'

export const SLICE = 'studio'

export interface Voice {
  files: string[]
  seconds: number[]
}

export interface Saved {
  id: number
  brandId: number
  idea: string
  reel: Reel
  voice: Voice | null
  videoPath: string | null
  grade: Grade | null
  fixes: number
  draftId: number | null
}

const RULES = `Rules for the video:
- It is a 9:16 short video for TikTok, Instagram Reels and YouTube Shorts, at most ${MAX_SECONDS} seconds spoken (about 60 words in all).
- Scene 1 is the hook: it must stop the scroll in the first ${HOOK_SECONDS} seconds, so it says at most 6 words. Open on a number or a named thing the viewer already knows (a count, a price, a tool they use), then the twist. Name a problem or cost the viewer already has, in their words, like a punch. Do not name the Brand in scene 1. It has a number in it or ends with a question, so only scene 2 answers it. Use a number in scene 1 only when it is true of the viewer; a number from the Brand's own story belongs in the proof scene.
- Scene 2 answers it with what the Brand does about it. No second scene that only repeats the pain.
- One middle scene is the proof: one real example with its numbers, word for word from the Lore (what was asked, what came back).
- The last scene is the call to action: what they get and the web address, at most 8 words, like "Start free at example.com".
- 4 or 5 scenes, one idea each. "say" is what the voice says, and the same words fill the screen in very big letters, lit up word by word as they are said. So each scene is at most 10 words, no hashtags, emoji or web links except in the last scene.
- Use only numbers and names that are in the Lore. Never make one up. Never use anything on the Never-say list.
- Write in the Brand's Voice, in plain words a 12-year-old knows.`

export async function brandLock(brandId: number): Promise<BrandLock> {
  const lore = await readLore(brandId)
  return readBrandLock(lore['BRAND.lock.json']) ?? { logo: null, colors: [], fonts: [] }
}

function colorRule(lock: BrandLock): string {
  return lock.colors.length
    ? `For "color" pick one of the Brand lock colours by name, so the words stay easy to read: ${lock.colors.map((c) => `${c.name} (${c.hex})`).join(', ')}.`
    : 'For "color" write "none".'
}

export async function writeReel(brandId: number, idea: string, lock: BrandLock, signal?: AbortSignal) {
  return askJson({
    brandId,
    slice: SLICE,
    task: 'studio.script',
    prompt: `Write a short video about this: ${idea}\n\n${RULES}\n${colorRule(lock)}`,
    schema: REEL_SCHEMA,
    read: (value) => readReel(value, lock.colors.map((c) => c.name)),
    signal,
  })
}

export const CHANGES = {
  shorter: 'Make it shorter: cut it to about two thirds of the spoken words and at most 4 scenes. Keep the hook and the call to action.',
  hook: 'Write a new first scene: a different, stronger hook that stops the scroll in 2 seconds. Keep the other scenes as they are.',
} as const

export async function changeReel(brandId: number, reel: Reel, how: string, lock: BrandLock, signal?: AbortSignal) {
  return askJson({
    brandId,
    slice: SLICE,
    task: 'studio.rewrite',
    prompt: `Here is a short video script.\n\nAbout: ${reel.about}\n\n${reelText(reel)}\n\nChange it like this: ${how}\n\nGive back the whole video.\n\n${RULES}\n${colorRule(lock)}`,
    schema: REEL_SCHEMA,
    read: (value) => readReel(value, lock.colors.map((c) => c.name)),
    signal,
  })
}

export async function gradeReel(saved: Pick<Saved, 'id' | 'brandId' | 'reel' | 'voice'>, signal?: AbortSignal) {
  const { brandId, reel, voice } = saved
  const [lore, brand, pictures] = await Promise.all([readLore(brandId), getBrand(brandId), loadPictures(saved.id)])
  const code = codeChecks(reel, {
    seconds: totalSeconds(timeScenes(reel.scenes, voice?.seconds)),
    neverSay: neverSayPhrases(lore['DO_NOT_SAY.md']),
    host: siteHost(brand && brandSite(brand)),
    pictures: pictures.map((picture) => picture?.path ?? null),
  })
  const answer = await askJson({
    brandId,
    slice: SLICE,
    task: 'studio.grade',
    model: 'sonnet',
    prompt: `Check this short video script like a strict short-video editor. Answer each question with true or false. Say true only when it is clearly true; when in doubt, say false. For each false, "fix" is one plain change of at most 14 words that would make it true. For each true, "fix" is empty. A fix must keep these limits: scene 1 at most 6 words with a number or a question in it, every scene at most 10 words, the last scene at most 8 words. Write each fix so every question would be true after it: scene 1 stays about the viewer's own problem, and a number from the Brand's own story is never turned into a claim about the viewer.

${reelText(reel)}

${AI_CHECK_IDS.map((id) => `- ${id}: ${CHECKS[id].ask}`).join('\n')}`,
    schema: AI_GRADE_SCHEMA,
    read: readAiChecks,
    signal,
  })
  return { ...answer, value: answer.value && gradeOf([...code, ...answer.value]) }
}

export function fixRequest(grade: Grade): string | null {
  const fixes = failedChecks(grade).filter((check) => CHECKS[check.id].by === 'lore')
  return fixes.length ? `Make these fixes: ${fixes.map((check) => check.fix).join(' ')}` : null
}

export function readDuration(ffmpegOutput: string): number | null {
  const match = /Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(ffmpegOutput)
  if (!match) return null
  return Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3])
}

export async function reelDir(id: number): Promise<string> {
  const dir = `${await platform().files.dataDir()}/studio/${id}`
  await platform().files.writeText(`${dir}/keep`, '')
  return dir
}

export async function makeVoice(dir: string, reel: Reel, stamp = Date.now()): Promise<Voice> {
  const files: string[] = []
  const seconds: number[] = []
  for (const [index, scene] of reel.scenes.entries()) {
    const file = `${dir}/voice-${stamp}-${index + 1}.wav`
    const said = await platform().run('say', ['-r', '190', '--file-format=WAVE', '--data-format=LEI16@22050', '-o', file, scene.say])
    if (said.code !== 0) throw new Error(`The Mac voice did not work: ${said.stderr.trim() || `code ${said.code}`}`)
    const probe = await platform().run('ffmpeg', ['-hide_banner', '-i', file])
    const length = readDuration(probe.stderr)
    if (length === null) throw new Error('Could not tell how long the voice is')
    files.push(file)
    seconds.push(Math.round((length + 0.25) * 1000) / 1000)
  }
  return { files, seconds }
}

export function concatList(files: string[], times: number[], seconds: number): string {
  const lines = files.flatMap((file, i) => [`file '${file.replace(/'/g, "'\\''")}'`, `duration ${((times[i + 1] ?? seconds) - times[i]).toFixed(3)}`])
  return [...lines, `file '${files[files.length - 1].replace(/'/g, "'\\''")}'`, ''].join('\n')
}

export function encodeArgs(list: string, output: string, seconds: number, voice: Voice | null): string[] {
  const args = ['-y', '-hide_banner', '-f', 'concat', '-safe', '0', '-i', list]
  if (voice) {
    for (const file of voice.files) args.push('-i', file)
    const pads = voice.files.map((_, i) => `[${i + 1}:a]apad=whole_dur=${voice.seconds[i]}[a${i}]`).join(';')
    const joined = voice.files.map((_, i) => `[a${i}]`).join('')
    args.push('-filter_complex', `${pads};${joined}concat=n=${voice.files.length}:v=0:a=1[voice]`, '-map', '0:v', '-map', '[voice]', '-c:a', 'aac', '-b:a', '160k')
  } else args.push('-map', '0:v')
  args.push('-t', seconds.toFixed(2), '-r', '30', '-fps_mode', 'cfr', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', output)
  return args
}

export async function encode(frames: string, files: string[], times: number[], seconds: number, voice: Voice | null, dir: string): Promise<string> {
  const list = `${frames}/list.txt`
  const output = `${dir}/video-${Date.now()}.mp4`
  await platform().files.writeText(list, concatList(files, times, seconds))
  const result = await platform().run('ffmpeg', encodeArgs(list, output, seconds, voice))
  if (result.code !== 0) throw new Error(`ffmpeg could not make the MP4: ${result.stderr.trim().split('\n').slice(-2).join(' ')}`)
  return output
}

export function canSendAnyway(saved: Saved): boolean {
  return saved.videoPath !== null && saved.grade !== null && saved.fixes >= 1
}

export async function sendToCheck(saved: Saved, anyway = false): Promise<number> {
  if (!saved.videoPath || !(canSend(saved.grade) || (anyway && canSendAnyway(saved)))) throw new Error('Only a video graded 8.5 or more, or one fixed once already, can go to Check')
  const grade = saved.grade!
  const under = !canSend(grade)
  const topFix = failedChecks(grade)[0]?.fix
  const draftId = await addDraft({
    brandId: saved.brandId,
    slice: SLICE,
    kind: 'video',
    title: saved.reel.about,
    body: reelText(saved.reel),
    criticScore: grade.score,
    payload: {
      why: under
        ? `A short video made in Videos from the idea "${saved.idea}". Lore graded it ${grade.score.toFixed(1)}, under ${PASS}.${topFix ? ` Its top fix: ${topFix}` : ''}`
        : `A short video made in Videos from the idea "${saved.idea}".`,
      fromIdea: saved.idea,
      videoPath: saved.videoPath,
      script: saved.reel,
      seconds: totalSeconds(timeScenes(saved.reel.scenes, saved.voice?.seconds)),
      voice: saved.voice !== null,
      grade,
    },
  })
  await platform().sql.execute(`UPDATE studio_reels SET draft_id = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`, [draftId, saved.id])
  return draftId
}

export async function createReel(brandId: number, idea: string, reel: Reel): Promise<Saved> {
  const { lastInsertId } = await platform().sql.execute(`INSERT INTO studio_reels (brand_id, idea, reel_json) VALUES (?, ?, ?)`, [brandId, idea, JSON.stringify(reel)])
  return { id: Number(lastInsertId), brandId, idea, reel, voice: null, videoPath: null, grade: null, fixes: 0, draftId: null }
}

export async function updateReel(saved: Saved): Promise<void> {
  await platform().sql.execute(
    `UPDATE studio_reels SET reel_json = ?, voice_json = ?, video_path = ?, grade_json = ?, fixes = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`,
    [JSON.stringify(saved.reel), saved.voice ? JSON.stringify(saved.voice) : null, saved.videoPath, saved.grade ? JSON.stringify(saved.grade) : null, saved.fixes, saved.id],
  )
}

export async function dropReel(id: number): Promise<void> {
  await platform().sql.execute(`DELETE FROM studio_reels WHERE id = ? AND draft_id IS NULL`, [id])
  await platform().sql.execute(`DELETE FROM studio_pictures WHERE reel_id = ?`, [id])
}

export interface ScenePicture {
  path: string
  auto: boolean
}

export async function savePicture(reelId: number, scene: number, bytes: Uint8Array, extension: string, auto = false): Promise<string> {
  const path = `studio/${reelId}/picture-${scene + 1}-${Date.now()}.${extension}`
  await platform().files.writeBytes(path, bytes)
  await platform().sql.execute(
    `INSERT INTO studio_pictures (reel_id, scene, path, auto) VALUES (?, ?, ?, ?) ON CONFLICT (reel_id, scene) DO UPDATE SET path = excluded.path, auto = excluded.auto`,
    [reelId, scene, path, auto ? 1 : 0],
  )
  return path
}

export async function removePicture(reelId: number, scene: number): Promise<void> {
  await platform().sql.execute(`DELETE FROM studio_pictures WHERE reel_id = ? AND scene = ?`, [reelId, scene])
}

export async function loadPictures(reelId: number): Promise<(ScenePicture | null)[]> {
  const rows = await platform().sql.select<{ scene: number; path: string; auto: number }>(`SELECT scene, path, auto FROM studio_pictures WHERE reel_id = ? ORDER BY scene`, [reelId])
  const out: (ScenePicture | null)[] = []
  for (const row of rows) out[Number(row.scene)] = { path: row.path, auto: Boolean(row.auto) }
  return Array.from(out, (value) => value ?? null)
}

const BRAND_PICTURES_WAIT_MS = 5_000

export async function placeBrandPictures(saved: Pick<Saved, 'id' | 'brandId' | 'reel'>, waitMs = BRAND_PICTURES_WAIT_MS): Promise<void> {
  const current = await loadPictures(saved.id)
  if (current.some((picture) => picture && !picture.auto)) return
  const brand = await getBrand(saved.brandId)
  if (!brand) return
  const paths = await Promise.race([ensureBrandPictures(brand), new Promise<string[]>((resolve) => setTimeout(() => resolve([]), waitMs))])
  await platform().sql.execute(`DELETE FROM studio_pictures WHERE reel_id = ?`, [saved.id])
  for (const { scene, picture } of placePictures(saved.reel.scenes.length, paths.length)) {
    const bytes = await platform().files.readBytes(paths[picture])
    if (bytes) await savePicture(saved.id, scene, bytes, paths[picture].split('.').pop() ?? 'jpg', true)
  }
}

export async function pictureBlob(path: string): Promise<Blob | null> {
  const bytes = await platform().files.readBytes(path)
  return bytes ? new Blob([bytes as BlobPart]) : null
}

function readVoice(value: unknown): Voice | null {
  if (!isRecord(value)) return null
  const files = readList(value.files, (file) => readString(file))
  const seconds = readList(value.seconds, readNumber)
  return files.length && files.length === seconds.length ? { files, seconds } : null
}

export async function openReel(brandId: number): Promise<Saved | null> {
  const [row] = await platform().sql.select<Record<string, unknown>>(
    `SELECT * FROM studio_reels WHERE brand_id = ? AND draft_id IS NULL ORDER BY id DESC LIMIT 1`,
    [brandId],
  )
  if (!row) return null
  const lock = await brandLock(brandId)
  const reel = readReel(readJson(row.reel_json as string), lock.colors.map((c) => c.name))
  if (!reel) return null
  const voice = readVoice(readJson(row.voice_json as string | null))
  return {
    id: Number(row.id),
    brandId,
    idea: String(row.idea),
    reel,
    voice: voice && voice.files.length === reel.scenes.length ? voice : null,
    videoPath: (row.video_path as string | null) ?? null,
    grade: readGrade(readJson(row.grade_json as string | null)),
    fixes: Number(row.fixes ?? 0),
    draftId: null,
  }
}
