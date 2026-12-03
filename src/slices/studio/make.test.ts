import { describe, expect, it } from 'vitest'
import { getDraft } from '../../core/drafts'
import { writeLoreFile } from '../../core/lore'
import { startTestWithBrand } from '../../core/testing'
import { migrate } from '../../core/db'
import { platform } from '../../platform'
import { brandLock, concatList, createReel, dropReel, encodeArgs, fixRequest, gradeReel, loadPictures, makeVoice, placeBrandPictures, removePicture, openReel, readDuration, savePicture, sendToCheck, updateReel, writeReel } from './make'
import { CHECK_IDS, gradeOf, type Reel } from './reel'

const reel: Reel = {
  about: 'Why your team never sees your AI work',
  scenes: [
    { say: 'Your AI built it. Who saw?', color: 'Navy' },
    { say: 'Put it where the team works.', color: null },
    { say: 'Start free at team-brain.com.', color: 'Navy' },
  ],
}
const grade = (passed: number) => gradeOf(CHECK_IDS.map((id, i) => ({ id, pass: i < passed, fix: i < passed ? null : `Fix ${id}.` })))
const yes = { pass: true, fix: '' }
const aiYes = { hookPain: yes, voice: yes, proof: yes, ctaGet: yes }

describe('studio making', () => {
  it('asks for the script with the Brand lock colours and reads it', async () => {
    const { fake, brand } = await startTestWithBrand({ ai: { 'studio.script': reel } })
    await writeLoreFile(brand.id, 'BRAND.lock.json', JSON.stringify({ colors: [{ name: 'Navy', hex: '#101828' }], fonts: [] }), 'test', 'test')
    const lock = await brandLock(brand.id)
    const answer = await writeReel(brand.id, 'AI work nobody sees', lock)
    expect(answer.value?.scenes[0].color).toBe('Navy')
    expect(fake.calls.ai[0].prompt).toContain('Navy (#101828)')
    expect(fake.calls.ai[0].prompt).toContain('AI work nobody sees')
  })

  it('grades the script as 12 checks: code counts, the AI answers only the four yes or no questions', async () => {
    const { fake, brand } = await startTestWithBrand({ ai: { 'studio.grade': { ...aiYes, proof: { pass: false, fix: 'Say how many hours it saved.' } } } })
    await writeLoreFile(brand.id, 'DO_NOT_SAY.md', '- "game changer"', 'test', 'test')
    const saved = await createReel(brand.id, 'AI work nobody sees', reel)
    const answer = await gradeReel(saved)
    expect(fake.calls.ai[0].images).toBeUndefined()
    expect(fake.calls.ai[0].prompt).toContain('Scene 3: Start free at team-brain.com.')
    for (const ask of ['- hookPain:', '- voice:', '- proof:', '- ctaGet:']) expect(fake.calls.ai[0].prompt).toContain(ask)
    expect(answer.value?.checks.map((check) => check.id)).toEqual([...CHECK_IDS])
    expect(answer.value?.checks.filter((check) => !check.pass)).toEqual([
      { id: 'proof', pass: false, fix: 'Say how many hours it saved.' },
      { id: 'picture', pass: false, fix: 'Add a real picture of your product to a middle scene.' },
    ])
    expect(answer.value?.score).toBe(8.3)
  })

  it('reads an AI answer missing a question as no grade, after asking twice', async () => {
    const { fake, brand } = await startTestWithBrand({ ai: { 'studio.grade': { ...aiYes, ctaGet: undefined } } })
    const saved = await createReel(brand.id, 'AI work nobody sees', reel)
    const answer = await gradeReel(saved)
    expect(answer.value).toBeNull()
    expect(answer.error).toBe('The answer was not in the expected shape')
    expect(fake.calls.ai).toHaveLength(2)
  })

  it('asks the rewrite only for what Lore can fix, never the picture', () => {
    const graded = gradeOf([
      { id: 'hookShort', pass: false, fix: 'Cut the first line to 6 words or fewer.' },
      { id: 'proof', pass: false, fix: 'Say 40 hours.' },
      { id: 'picture', pass: false, fix: 'Add a real picture of your product to a middle scene.' },
      ...CHECK_IDS.filter((id) => !['hookShort', 'proof', 'picture'].includes(id)).map((id) => ({ id, pass: true, fix: null })),
    ])
    expect(fixRequest(graded)).toBe('Make these fixes: Cut the first line to 6 words or fewer. Say 40 hours.')
    const onlyPicture = gradeOf(CHECK_IDS.map((id) => ({ id, pass: id !== 'picture', fix: id === 'picture' ? 'Add a picture.' : null })))
    expect(fixRequest(onlyPicture)).toBeNull()
  })

  it('records the voice per scene and reads how long each part is', async () => {
    const { fake } = await startTestWithBrand({
      run: (program) => (program === 'ffmpeg' ? { stderr: '  Duration: 00:00:02.13, start: 0' } : {}),
    })
    const voice = await makeVoice('/tmp/x', reel, 1)
    expect(voice.files).toEqual(['/tmp/x/voice-1-1.wav', '/tmp/x/voice-1-2.wav', '/tmp/x/voice-1-3.wav'])
    expect(voice.seconds).toEqual([2.38, 2.38, 2.38])
    expect(fake.calls.run[0]).toEqual({ program: 'say', args: ['-r', '190', '--file-format=WAVE', '--data-format=LEI16@22050', '-o', '/tmp/x/voice-1-1.wav', 'Your AI built it. Who saw?'] })
  })

  it('says why when the voice fails', async () => {
    await startTestWithBrand({ run: (program) => (program === 'say' ? { code: 1, stderr: 'no voice' } : {}) })
    await expect(makeVoice('/tmp/x', reel)).rejects.toThrow('no voice')
  })

  it('reads ffmpeg durations', () => {
    expect(readDuration('Duration: 01:02:03.50, start')).toBe(3723.5)
    expect(readDuration('nothing')).toBeNull()
  })

  it('lists each frame for as long as it holds, then makes an H.264 MP4 with the voice mixed in', () => {
    expect(concatList(['/f/1.png', "/f/it's.png"], [0, 0.5], 2)).toBe("file '/f/1.png'\nduration 0.500\nfile '/f/it'\\''s.png'\nduration 1.500\nfile '/f/it'\\''s.png'\n")
    const plain = encodeArgs('/list.txt', '/out.mp4', 12.345, null)
    expect(plain.slice(2, 8)).toEqual(['-f', 'concat', '-safe', '0', '-i', '/list.txt'])
    expect(plain).toEqual(expect.arrayContaining(['-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-t', '12.35']))
    expect(plain).not.toContain('-c:a')
    const voiced = encodeArgs('/list.txt', '/out.mp4', 4, { files: ['/1.wav', '/2.wav'], seconds: [2, 2] })
    expect(voiced.filter((arg) => arg === '-i')).toHaveLength(3)
    expect(voiced[voiced.indexOf('-filter_complex') + 1]).toBe('[1:a]apad=whole_dur=2[a0];[2:a]apad=whole_dur=2[a1];[a0][a1]concat=n=2:v=0:a=1[voice]')
  })

  it('keeps the reel between visits and sends only a graded 8.5 video to Check', async () => {
    const { brand } = await startTestWithBrand()
    await writeLoreFile(brand.id, 'BRAND.lock.json', JSON.stringify({ colors: [{ name: 'Navy', hex: '#101828' }], fonts: [] }), 'test', 'test')
    const saved = await createReel(brand.id, 'AI work nobody sees', reel)
    await updateReel({ ...saved, videoPath: '/v.mp4', grade: grade(10) })
    const opened = await openReel(brand.id)
    expect(opened?.grade?.score).toBe(8.3)
    await expect(sendToCheck(opened!)).rejects.toThrow('8.5')
    await expect(sendToCheck(opened!, true)).rejects.toThrow('8.5')
    const draftId = await sendToCheck({ ...opened!, grade: grade(11) })
    const draft = await getDraft(draftId)
    expect(draft).toMatchObject({ kind: 'video', slice: 'studio', status: 'waiting', criticScore: 9.2, title: reel.about })
    expect(draft?.payload).toMatchObject({ videoPath: '/v.mp4', grade: { score: 9.2 }, script: reel })
    expect(await openReel(brand.id)).toBeNull()
  })

  it('after one fix, sends a video under 8.5 to Check anyway, with its grade and top fix', async () => {
    const { brand } = await startTestWithBrand()
    const saved = await createReel(brand.id, 'AI work nobody sees', reel)
    const fixed = { ...saved, videoPath: '/v.mp4', grade: grade(9), fixes: 1 }
    const draft = await getDraft(await sendToCheck(fixed, true))
    expect(draft?.criticScore).toBe(7.5)
    expect(draft?.payload).toMatchObject({ grade: { score: 7.5 } })
    const why = String((draft?.payload as { why?: string }).why)
    expect(why).toContain('7.5')
    expect(why).toContain('Its top fix: Fix ctaAddress.')
  })

  it('opens a video graded in the old way as not graded yet', async () => {
    const { brand } = await startTestWithBrand()
    const saved = await createReel(brand.id, 'AI work nobody sees', reel)
    const old = JSON.stringify({ score: 8.6, parts: { hook: 9, read: 8, safe: 10, voice: 8.5, cta: 7 }, fixes: ['Say the price.'] })
    await platform().sql.execute('UPDATE studio_reels SET grade_json = ? WHERE id = ?', [old, saved.id])
    const opened = await openReel(brand.id)
    expect(opened?.reel.about).toBe(reel.about)
    expect(opened?.grade).toBeNull()
  })
})

describe('pictures', () => {
  it('keeps a picture per scene as a real file between visits and forgets them on start over', async () => {
    const { brand } = await startTestWithBrand()
    const saved = await createReel(brand.id, 'idea', reel)
    await savePicture(saved.id, 1, new Uint8Array([1, 2, 3]), 'png')
    const path = await savePicture(saved.id, 1, new Uint8Array([4, 5]), 'jpg')
    expect(await loadPictures(saved.id)).toEqual([null, { path, auto: false }])
    expect(path).toMatch(/^studio\/\d+\/picture-2-\d+\.jpg$/)
    expect(await platform().files.readBytes(path)).toEqual(new Uint8Array([4, 5]))
    await dropReel(saved.id)
    expect(await loadPictures(saved.id)).toEqual([])
  })

  const fiveScenes: Reel = { about: 'x', scenes: [0, 1, 2, 3, 4].map((i) => ({ say: `Scene ${i}`, color: null })) }

  async function withBrandPictures(count: number) {
    const { brand } = await startTestWithBrand()
    for (let i = 1; i <= count; i++) await platform().files.writeBytes(`brands/${brand.id}/pictures/picture-${i}.jpg`, new Uint8Array([i]))
    return brand
  }

  it('puts the Brand pictures on the middle scenes by itself, and the person can take one off', async () => {
    const brand = await withBrandPictures(2)
    const saved = await createReel(brand.id, 'idea', fiveScenes)
    await placeBrandPictures(saved)
    const placed = await loadPictures(saved.id)
    expect(placed.map((picture) => picture?.auto ?? null)).toEqual([null, true, true])
    expect(await platform().files.readBytes(placed[1]!.path)).toEqual(new Uint8Array([1]))
    expect(await platform().files.readBytes(placed[2]!.path)).toEqual(new Uint8Array([2]))
    await removePicture(saved.id, 1)
    expect((await loadPictures(saved.id)).map((picture) => picture?.auto ?? null)).toEqual([null, null, true])
  })

  it("places them again after a rewrite only while every picture is Lore's own", async () => {
    const brand = await withBrandPictures(3)
    const saved = await createReel(brand.id, 'idea', fiveScenes)
    await placeBrandPictures(saved)
    await placeBrandPictures({ ...saved, reel: { ...fiveScenes, scenes: fiveScenes.scenes.slice(0, 4) } })
    expect((await loadPictures(saved.id)).map((picture) => picture?.auto ?? null)).toEqual([null, true, true])
    await savePicture(saved.id, 1, new Uint8Array([9]), 'png')
    await placeBrandPictures(saved)
    expect((await loadPictures(saved.id)).map((picture) => picture?.auto ?? null)).toEqual([null, false, true])
  })

  it('adds the picture column to a database made before it, more than once without failing', async () => {
    await startTestWithBrand()
    await expect(migrate()).resolves.toBeUndefined()
  })
})
