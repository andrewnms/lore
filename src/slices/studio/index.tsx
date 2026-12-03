import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { useBrand } from '../../core/brands'
import { takeFor } from '../../core/handoff'
import type { BrandLock } from '../../core/lore'
import { platform } from '../../platform'
import type { ScreenId } from '../types'
import { Ask, Bar, Button, ErrorNote, Helper, Note, PixelBadge, Plate, Scene, Score, Tag, Working } from '../../ui'
import { Stopped, drawFrame, lookFor, renderFrames } from './draw'
import {
  CHANGES,
  brandLock,
  canSendAnyway,
  changeReel,
  createReel,
  dropReel,
  encode,
  fixRequest,
  gradeReel,
  loadPictures,
  makeVoice,
  openReel,
  pictureBlob,
  placeBrandPictures,
  reelDir,
  removePicture,
  savePicture,
  sendToCheck,
  updateReel,
  writeReel,
  type Saved,
} from './make'
import { APP_LABELS, CHECKS, CHECK_IDS, COVERED, ENTER_SECONDS, HEIGHT, PASS, WIDTH, canSend, frameTimes, passedCount, timeScenes, totalSeconds, type AppName, type Reel, type TimedScene } from './reel'
import './studio.css'

type Busy = { text: string; startedAt: number; progress?: [number, number] }
type Failure = { headline: string; detail: string; retry: () => void }
type Shown = { image: HTMLImageElement; auto: boolean } | null

const EMPTY_LOCK: BrandLock = { logo: null, colors: [], fonts: [] }

function toImage(blob: Blob | null): Promise<HTMLImageElement | null> {
  if (!blob) return Promise.resolve(null)
  return new Promise((resolve) => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = () => resolve(null)
    image.src = URL.createObjectURL(blob)
  })
}

async function showPictures(reelId: number): Promise<Shown[]> {
  return Promise.all(
    (await loadPictures(reelId)).map(async (picture) => {
      const image = picture && (await toImage(await pictureBlob(picture.path)))
      return image ? { image, auto: picture.auto } : null
    }),
  )
}

const imagesOf = (shown: Shown[]) => shown.map((picture) => picture?.image ?? null)

const pad = (n: number) => String(n).padStart(2, '0')
const timecode = (seconds: number) => `${pad(Math.floor(Math.round(seconds) / 60))}:${pad(Math.round(seconds) % 60)}`

const isStop = (error: unknown) => error instanceof Stopped || (error instanceof Error && error.message === 'stopped')

function ActiveFrame({ reel, timed, index, look, voice }: { reel: Reel; timed: TimedScene[]; index: number; look: ReturnType<typeof lookFor>; voice: string | null }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const sound = useRef<HTMLAudioElement>(null)
  useEffect(() => {
    const ctx = ref.current?.getContext('2d')
    const scene = timed[index]
    if (!ctx || !scene) return
    let started = performance.now()
    let frame = 0
    const audio = sound.current
    const restart = () => (started = performance.now())
    audio?.addEventListener('play', restart)
    const tick = () => {
      const length = scene.end - scene.start
      const playing = audio && !audio.paused
      const t = scene.start + (playing ? audio.currentTime : ((performance.now() - started) / 1000) % (length + 0.8))
      drawFrame(ctx, reel, timed, Math.min(t, scene.end - 0.001), look)
      frame = requestAnimationFrame(tick)
    }
    tick()
    return () => {
      cancelAnimationFrame(frame)
      audio?.removeEventListener('play', restart)
    }
  }, [reel, timed, index, look])
  return (
    <>
      <canvas ref={ref} className="studio-frame" width={WIDTH} height={HEIGHT} aria-label={`Scene ${index + 1} playing`} />
      {voice && (
        <button type="button" className="studio-play" onClick={() => void sound.current?.play()}>
          Hear it
          <audio ref={sound} src={voice} preload="auto" />
        </button>
      )}
    </>
  )
}

function Video({ src, start }: { src: string; start: number }) {
  const ref = useRef<HTMLVideoElement>(null)
  const [playing, setPlaying] = useState(false)
  useEffect(() => {
    if (ref.current) ref.current.currentTime = start
  }, [start])
  const toggle = () => {
    const video = ref.current
    if (!video) return
    if (video.paused) void video.play()
    else video.pause()
  }
  return (
    <>
      <video
        ref={ref}
        className="studio-frame studio-video"
        src={src}
        playsInline
        preload="auto"
        onClick={toggle}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onLoadedMetadata={(event) => (event.currentTarget.currentTime = start)}
      />
      <button type="button" className="studio-play" onClick={toggle}>
        {playing ? 'Pause' : 'Play'}
      </button>
    </>
  )
}

function Covered() {
  return (
    <svg className="studio-covered" viewBox={`0 0 ${WIDTH} ${HEIGHT}`} preserveAspectRatio="none" aria-label="Where app buttons cover the video">
      {(Object.keys(COVERED) as AppName[]).map((app) =>
        COVERED[app].map((box) => <rect key={`${app}-${box.what}`} data-app={app} x={box.x} y={box.y} width={box.w} height={box.h} />),
      )}
    </svg>
  )
}

export default function VideosScreen({ go }: { go: (id: ScreenId) => void }) {
  const { brand } = useBrand()
  const brandId = brand?.id ?? null
  const [idea, setIdea] = useState('')
  const [saved, setSaved] = useState<Saved | null>(null)
  const [lock, setLock] = useState<BrandLock>(EMPTY_LOCK)
  const [pictures, setPictures] = useState<Shown[]>([])
  const [at, setAt] = useState(0)
  const [busy, setBusy] = useState<Busy | null>(null)
  const [failure, setFailure] = useState<Failure | null>(null)
  const [said, setSaid] = useState<string | null>(null)
  const [covered, setCovered] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const [videoUrl, setVideoUrl] = useState<string | null>(null)
  const [voiceUrls, setVoiceUrls] = useState<string[]>([])
  const [handed, setHanded] = useState<string | null>(null)
  const stopper = useRef<AbortController | null>(null)
  const pictureInput = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (brandId === null) return
    let live = true
    setLoaded(false)
    Promise.all([openReel(brandId), brandLock(brandId)]).then(async ([reel, brandLockValue]) => {
      const kept = reel ? await showPictures(reel.id) : []
      if (!live) return
      setSaved(reel)
      setLock(brandLockValue)
      setPictures(kept)
      setAt(0)
      setLoaded(true)
      setHanded(takeFor('studio'))
    })
    return () => {
      live = false
    }
  }, [brandId])

  useEffect(() => {
    let live = true
    const path = saved?.videoPath
    if (path) void platform().files.url(path).then((url) => live && setVideoUrl(url))
    else setVideoUrl(null)
    return () => {
      live = false
    }
  }, [saved?.videoPath])

  useEffect(() => {
    let live = true
    const files = saved?.voice?.files ?? []
    void Promise.all(files.map((file) => platform().files.url(file))).then((urls) => live && setVoiceUrls(urls))
    return () => {
      live = false
    }
  }, [saved?.voice])

  const last = (saved?.reel.scenes.length ?? 1) - 1
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.metaKey || (event.target as HTMLElement).closest('input, textarea, select')) return
      if (event.key === 'ArrowRight') setAt((value) => Math.min(last, value + 1))
      if (event.key === 'ArrowLeft') setAt((value) => Math.max(0, Math.min(last, value) - 1))
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [last])

  const timed = useMemo(() => (saved ? timeScenes(saved.reel.scenes, saved.voice?.seconds) : []), [saved])
  const seconds = totalSeconds(timed)
  const look = useMemo(() => lookFor(lock, brand?.name ?? '', imagesOf(pictures)), [lock, brand?.name, pictures])

  const run = async (text: string, job: (signal: AbortSignal) => Promise<void>, onError: (error: Error) => Failure) => {
    const stop = new AbortController()
    stopper.current = stop
    setFailure(null)
    setSaid(null)
    setBusy({ text, startedAt: Date.now() })
    try {
      await job(stop.signal)
    } catch (error) {
      if (isStop(error) || stop.signal.aborted) setSaid('Stopped. Nothing new was kept.')
      else setFailure(onError(error instanceof Error ? error : new Error(String(error))))
    } finally {
      stopper.current = null
      setBusy(null)
    }
  }

  const keep = async (next: Saved) => {
    await updateReel(next)
    setSaved(next)
  }

  const fresh = async (current: Saved, reel: Reel): Promise<Saved> => {
    const voice = current.voice ? await makeVoice(await reelDir(current.id), reel) : null
    return { ...current, reel, voice, videoPath: null, grade: null }
  }

  const placed = async (current: Saved): Promise<Shown[]> => {
    await placeBrandPictures(current)
    const shown = await showPictures(current.id)
    setPictures(shown)
    return shown
  }

  const answered = <T,>(answer: { value: T | null; error: string | null }, empty: string): T => {
    if (answer.value) return answer.value
    throw new Error(answer.error ?? empty)
  }

  const write = (asked = idea.trim()) => {
    if (brandId === null) return
    run(
      'Writing the script',
      async (signal) => {
        const reel = answered(await writeReel(brandId, asked, lock, signal), 'No script came back')
        const created = await createReel(brandId, asked, reel)
        await placed(created)
        setSaved(created)
        setAt(0)
      },
      (error) => ({ headline: 'The script did not come back', detail: error.message, retry: () => write(asked) }),
    )
  }

  useEffect(() => {
    if (!handed) return
    setHanded(null)
    setIdea(handed)
    if (saved) setSaid(`Start over to make: ${handed}`)
    else write(handed)
  })

  const change = (how: keyof typeof CHANGES, text: string) => {
    if (!saved || brandId === null) return
    const current = saved
    run(
      text,
      async (signal) => {
        const reel = answered(await changeReel(brandId, current.reel, CHANGES[how], lock, signal), 'No new script came back')
        const next = await fresh(current, reel)
        await placed(next)
        await keep(next)
        setAt(0)
      },
      (error) => ({ headline: 'That change did not work', detail: error.message, retry: () => change(how, text) }),
    )
  }

  const toggleVoice = () => {
    if (!saved) return
    const current = saved
    if (current.voice) {
      void keep({ ...current, voice: null, videoPath: null, grade: null })
      return
    }
    run(
      'Recording the voice',
      async () => keep({ ...current, voice: await makeVoice(await reelDir(current.id), current.reel), videoPath: null, grade: null }),
      (error) => ({ headline: 'The voice did not work', detail: error.message, retry: toggleVoice }),
    )
  }

  const render = async (current: Saved, label: string, signal: AbortSignal, frameLook = look): Promise<Saved> => {
    if (brandId === null) throw new Error('No Brand')
    const sceneTimes = timeScenes(current.reel.scenes, current.voice?.seconds)
    const length = totalSeconds(sceneTimes)
    const draw = (ctx: CanvasRenderingContext2D, t: number) => drawFrame(ctx, current.reel, sceneTimes, t, frameLook)
    const startedAt = Date.now()
    const times = frameTimes(sceneTimes)
    const dir = await reelDir(current.id)
    const frames = `${dir}/frames-${startedAt}`
    const files = times.map((_, i) => `${frames}/${String(i + 1).padStart(4, '0')}.png`)
    await renderFrames(draw, times, (i, bytes) => platform().files.writeBytes(files[i], bytes), signal, (done) =>
      setBusy({ text: label, startedAt, progress: [done, times.length] }),
    )
    setBusy({ text: 'Making the MP4', startedAt, progress: [times.length, times.length] })
    const videoPath = await encode(frames, files, times, length, current.voice, dir)
    if (signal.aborted) throw new Stopped()
    setBusy({ text: 'Grading it', startedAt })
    const grade = answered(await gradeReel(current, signal), 'No grade came back')
    return { ...current, videoPath, grade }
  }

  const make = () => {
    if (!saved) return
    const current = saved
    run(
      'Making the video',
      async (signal) => keep(await render(current, 'Making the video', signal)),
      (error) => ({ headline: 'The video did not get made', detail: error.message, retry: make }),
    )
  }

  const fix = () => {
    if (!saved?.grade || brandId === null) return
    const current = saved
    const request = fixRequest(saved.grade)
    if (!request) {
      setAt(1)
      pictureInput.current?.click()
      return
    }
    run(
      'Fixing the script',
      async (signal) => {
        const reel = answered(await changeReel(brandId, current.reel, request, lock, signal), 'No fixed script came back')
        const next = await fresh(current, reel)
        const shown = await placed(next)
        await keep(next)
        setAt(0)
        await keep({ ...(await render(next, 'Making the fixed video', signal, lookFor(lock, brand?.name ?? '', imagesOf(shown)))), fixes: current.fixes + 1 })
      },
      (error) => ({ headline: 'The fix did not work', detail: error.message, retry: fix }),
    )
  }

  const send = (anyway: boolean) => {
    if (!saved) return
    const current = saved
    run(
      'Sending it to Check',
      async () => {
        await sendToCheck(current, anyway)
        setSaved(null)
        go('approve')
      },
      (error) => ({ headline: 'It did not reach Check', detail: error.message, retry: () => send(anyway) }),
    )
  }

  const startOver = async () => {
    if (saved) await dropReel(saved.id)
    setSaved(null)
    setPictures([])
    setFailure(null)
    setSaid(null)
    setCovered(false)
    setAt(0)
  }

  const addPicture = async (index: number, file: File | undefined) => {
    if (!file || !saved) return
    const current = saved
    const image = await toImage(file)
    if (!image) return
    const extension = (file.type.split('/')[1] ?? 'png').replace('jpeg', 'jpg').replace(/[^a-z0-9]/g, '') || 'png'
    await savePicture(current.id, index, new Uint8Array(await file.arrayBuffer()), extension)
    setPictures((list) => {
      const next = [...list]
      next[index] = { image, auto: false }
      return next
    })
    await keep({ ...current, videoPath: null, grade: null })
  }

  const dropPicture = async (index: number) => {
    if (!saved) return
    const current = saved
    await removePicture(current.id, index)
    setPictures((list) => list.map((picture, i) => (i === index ? null : picture)))
    await keep({ ...current, videoPath: null, grade: null })
  }

  const working = busy && (
    <div className="studio-busy">
      <Working text={busy.progress ? `${Math.round((busy.progress[0] / busy.progress[1]) * 100)}%` : 'Working'} startedAt={busy.startedAt} />
      {busy.progress && <Bar value={busy.progress[0]} max={busy.progress[1]} />}
    </div>
  )

  const stopButton = (
    <Button variant="primary" size="big" onClick={() => stopper.current?.abort()}>
      Stop
    </Button>
  )

  if (!loaded && brandId !== null) return <Scene />

  if (!saved)
    return (
      <Scene>
        <div className="studio-start">
          {(busy || failure) && <h2 className="ui-headline">{busy?.text ?? failure?.headline}</h2>}
          {busy ? (
            <div className="studio-start-busy">
              {working}
              {stopButton}
            </div>
          ) : (
            <Ask
              value={idea}
              onChange={setIdea}
              onSubmit={failure ? failure.retry : () => write()}
              placeholder="What is the video about?"
              button={failure ? 'Try again' : 'Write it'}
              disabled={brandId === null}
              autoFocus
            />
          )}
          {!busy && (failure ? <ErrorNote text={failure.detail} /> : said && <Note>{said}</Note>)}
        </div>
      </Scene>
    )

  const grade = saved.grade
  const scenes = saved.reel.scenes
  const index = Math.min(at, scenes.length - 1)
  const videoPath = saved.videoPath
  const passed = canSend(grade)
  const anyway = grade !== null && !passed && canSendAnyway(saved)
  const onlyYou = grade !== null && !passed && fixRequest(grade) === null
  const status = failure
    ? failure.headline
    : busy
      ? busy.text
      : said
        ? said
        : onlyYou
          ? 'Add a real picture to pass'
          : grade && !passed
            ? `${passedCount(grade)} of ${CHECK_IDS.length} passed`
            : null

  const button = busy ? (
    stopButton
  ) : failure ? (
    <Button variant="primary" size="big" onClick={failure.retry}>
      Try again
    </Button>
  ) : grade && passed ? (
    <Button variant="primary" size="big" onClick={() => send(false)}>
      Send it to Check
    </Button>
  ) : grade ? (
    <Button variant="primary" size="big" onClick={fix}>
      {onlyYou ? 'Add a picture' : 'Fix it and grade again'}
    </Button>
  ) : (
    <Button variant="primary" size="big" onClick={make}>
      Make the video
    </Button>
  )

  const idle = busy === null
  const showVideo = videoUrl !== null && idle
  const fromSite = pictures.find((picture) => picture?.auto) ?? null
  const step = seconds > 16 ? 2 : 1
  const ticks = Array.from({ length: Math.floor(seconds / step) + 1 }, (_, i) => i * step)
  const share = (t: number) => `${seconds > 0 ? (t / seconds) * 100 : 0}%`

  return (
    <Scene
      chips={
        <span className="studio-name">
          <span>{saved.reel.about}</span>
          <PixelBadge>{timecode(seconds)}</PixelBadge>
        </span>
      }
    >
      <div className="studio-bay">
        <Plate className="studio-idea">
          <p className="studio-idea-text">{saved.idea || saved.reel.about}</p>
          {fromSite && (
            <figure className="studio-site-picture">
              <img src={fromSite.image.src} alt="" />
              <figcaption>From your website</figcaption>
            </figure>
          )}
        </Plate>

        <div className="studio-stage">
          <div className="studio-phone">
            {showVideo ? (
              <Video src={videoUrl} start={index === 0 ? 0 : timed[index].start + ENTER_SECONDS} />
            ) : (
              <ActiveFrame reel={saved.reel} timed={timed} index={index} look={look} voice={voiceUrls[index] ?? null} />
            )}
            {covered && <Covered />}
          </div>
          <div className="studio-stage-foot">
            <label className="studio-add">
              {pictures[index] ? 'Change picture' : 'Add a picture'}
              <input type="file" accept="image/*" onChange={(event) => void addPicture(index, event.target.files?.[0])} />
            </label>
            {pictures[index] && (
              <button type="button" className="studio-add" disabled={!idle} onClick={() => void dropPicture(index)}>
                Remove picture
              </button>
            )}
            <span className="studio-source">
              Scene {index + 1} · <span className="ui-mono">{(timed[index].end - timed[index].start).toFixed(1)} s</span>
            </span>
          </div>
          <Helper note={covered ? 'On' : 'Off'} onClick={() => setCovered((value) => !value)}>
            App buttons
          </Helper>
          {covered && (
            <p className="studio-legend">
              {(Object.keys(APP_LABELS) as AppName[]).map((app) => (
                <span key={app} data-app={app}>
                  {APP_LABELS[app]}
                </span>
              ))}
            </p>
          )}
        </div>

        <Plate className="studio-check">
          <Score value={grade?.score ?? null} pass={PASS} />
          <ul className="studio-checks" data-graded={grade ? true : undefined}>
            {CHECK_IDS.map((id) => {
              const check = grade?.checks.find((item) => item.id === id)
              return (
                <li key={id}>
                  <span>{CHECKS[id].label}</span>
                  {check && <Tag tone={check.pass ? 'accent' : 'alert'}>{check.pass ? 'Pass' : 'Fix'}</Tag>}
                  {check?.fix && !check.pass && <small>{check.fix}</small>}
                </li>
              )
            })}
          </ul>
          {videoPath && <Helper onClick={() => void platform().reveal(videoPath)}>Show in Finder</Helper>}
          <div className="studio-act">
            {status && <h2 className="studio-status">{status}</h2>}
            {working}
            {failure && <ErrorNote text={failure.detail} />}
            {button}
            <input ref={pictureInput} type="file" accept="image/*" hidden onChange={(event) => void addPicture(1, event.target.files?.[0])} />
          </div>
        </Plate>

        <Plate className="studio-time">
          <div className="studio-helpers">
            {anyway && <Helper onClick={idle ? () => send(true) : undefined}>Send anyway</Helper>}
            <Helper onClick={idle ? () => change('shorter', 'Making it shorter') : undefined}>Make it shorter</Helper>
            {!anyway && <Helper onClick={idle ? () => change('hook', 'Writing a new first line') : undefined}>New first line</Helper>}
            <Helper note={saved.voice ? 'On' : 'Off'} onClick={idle ? toggleVoice : undefined}>
              Voice
            </Helper>
            <Helper onClick={idle ? () => void startOver() : undefined}>Start over</Helper>
          </div>
          <div className="studio-tracks" style={{ '--head': seconds > 0 ? timed[index].start / seconds : 0 } as CSSProperties}>
            <span />
            <div className="studio-ruler ui-mono" aria-hidden>
              {ticks.map((t) => (
                <span key={t} style={{ left: share(t) }}>
                  {timecode(t)}
                </span>
              ))}
            </div>
            <span className="studio-track-name">Scenes</span>
            <div className="studio-track">
              {scenes.map((item, i) => (
                <button
                  key={i}
                  type="button"
                  className="studio-block"
                  aria-pressed={i === index}
                  style={{ flexGrow: timed[i].end - timed[i].start }}
                  onClick={() => setAt(i)}
                >
                  {item.say}
                </button>
              ))}
            </div>
            <span className="studio-track-name">Pictures</span>
            <div className="studio-track" data-thin>
              {scenes.map((_, i) => (
                <span
                  key={i}
                  className="studio-mark"
                  data-on={pictures[i] ? true : undefined}
                  style={{ flexGrow: timed[i].end - timed[i].start, backgroundImage: pictures[i] ? `url(${pictures[i]?.image.src})` : undefined }}
                />
              ))}
            </div>
            <span className="studio-track-name">Voice</span>
            <div className="studio-track" data-thin>
              <span className="studio-voice" data-on={saved.voice ? true : undefined}>
                {saved.voice ? '' : 'Off'}
              </span>
            </div>
          </div>
        </Plate>
      </div>
    </Scene>
  )
}
