import { useCallback, useState } from 'react'
import type { Brand } from '../../core/brands'
import type { Draft } from '../../core/drafts'
import type { ScreenId } from '../types'
import { Ask, Button, Empty, Helper, Plate, Scene, Tag } from '../../ui'
import { adStarts, exportAds, latestAds, PLACE_NAMES, PLACES, saveAds, tooLong, writeAds, type Ad, type AdPayload, type Place } from './ads'
import type { OutboundView } from './emails-scene'
import { isChecked, ShowFiles, useFolderChoice, StateDock, StatusTag, STATUS_WORDS, useJob, useKept, useRefreshOnFocus } from './shared'

function AdCard({ ad, status }: { ad: Ad; status: string }) {
  const misses = PLACES.filter((p) => tooLong(ad, p).length)
  return (
    <Plate className="ob-plate">
      <div className="ob-plate-head">
        <h3 className="ob-plate-title">{ad.hook}</h3>
        <StatusTag status={status} />
      </div>
      <span className="ob-who">{ad.audience}</span>
      <p className="ob-body">{ad.text}</p>
      <p className="ob-headline">{ad.headline}</p>
      <div className="ob-fit">
        <Tag tone="quiet">{ad.button}</Tag>
        {misses.length ? misses.map((p) => <Tag key={p} tone="alert">Too long for {PLACE_NAMES[p]}</Tag>) : <Tag tone="accent">Fits all</Tag>}
      </div>
    </Plate>
  )
}

function Waiting() {
  return (
    <Plate className="ob-plate">
      <p className="ob-wait">Writing</p>
    </Plate>
  )
}

const clip = (text: string) => (text.length > 280 ? `${text.slice(0, 279)}…` : text)

export function AdsScene({ brand, go, open }: { brand: Brand; go: (id: ScreenId) => void; open: (view: OutboundView) => void }) {
  const [idea, setIdea] = useState('')
  const [why, setWhy] = useState('From an idea typed in Emails and ads')
  const [fresh, setFresh] = useKept<{ idea: string; why: string; ads: Ad[] }>(`ads:${brand.id}`)
  const [saved, setSaved] = useState<{ draft: Draft; ad: AdPayload }[]>([])
  const [asking, setAsking] = useState(false)
  const [starts, setStarts] = useState<{ winner: Draft | null; post: Draft | null }>({ winner: null, post: null })
  const [exported, setExported] = useState<{ folder: string; files: string[]; skipped: Partial<Record<Place, number>> } | null>(null)
  const { job, failure, run, clear } = useJob()

  const load = useCallback(() => {
    void latestAds(brand.id).then(setSaved)
    void adStarts(brand.id).then(setStarts)
  }, [brand.id])
  useRefreshOnFocus(load)

  const write = (text: string, source: string) =>
    run('Writing ten ads', 'Lore could not write the ads', async (signal) => {
      const result = await writeAds(brand.id, text, signal)
      if (!result.value || signal.aborted) return result.error ?? 'No answer came back'
      setFresh({ idea: text, why: source, ads: result.value })
      setAsking(false)
      return null
    }, () => void write(text, source), true)

  const send = () =>
    run('Putting the ads in Check', 'Lore could not save the ads', async () => {
      if (!fresh) return null
      await saveAds(brand.id, fresh.idea, fresh.ads, fresh.why)
      setFresh(null)
      load()
      return null
    }, () => void send())

  const folder = useFolderChoice('Where should the ad files go?')
  const getFiles = () =>
    void folder.choose((into) =>
      run('Making one file for each ad place', 'Lore could not make the files', async () => {
        setExported(await exportAds(brand.id, saved, into))
        return null
      }, () => void getFiles()),
    )

  const startFrom = (draft: Draft, source: string) => {
    setIdea(clip(draft.body))
    setWhy(source)
    setAsking(true)
    setFresh(null)
  }
  const startOver = () => {
    clear()
    setFresh(null)
    setExported(null)
    setAsking(true)
    setIdea('')
  }

  if (folder.page) return folder.page

  const showSaved = !asking && !fresh && saved.length > 0
  const waiting = showSaved ? saved.filter((s) => s.draft.status === 'waiting').length : 0
  const checked = showSaved ? saved.filter((s) => isChecked(s.draft.status)).length : 0
  const items = fresh ? fresh.ads.map((ad) => ({ ad, status: '' })) : showSaved ? saved.map((s) => ({ ad: s.ad as Ad, status: STATUS_WORDS[s.draft.status] })) : []

  let headline: string | undefined
  let main = null
  if (fresh) {
    headline = 'Ten ads, one per group'
    main = <Button variant="primary" size="big" onClick={() => void send()} disabled={!!job}>Send them to Check</Button>
  } else if (showSaved && exported) {
    const skipped = PLACES.filter((p) => exported.skipped[p]).map((p) => `${exported.skipped[p]} too long for ${PLACE_NAMES[p]}`)
    headline = `Files ready${skipped.length ? ` (${skipped.join(', ')})` : ''}`
    main = <Button variant="primary" size="big" onClick={startOver}>Make new ads</Button>
  } else if (showSaved && checked) {
    headline = `${checked} ads checked${waiting ? `, ${waiting} waiting` : ''}`
    main = <Button variant="primary" size="big" onClick={() => void getFiles()} disabled={!!job}>Get the files</Button>
  } else if (showSaved && waiting) {
    headline = `${waiting} ads waiting in Check`
    main = <Button variant="primary" size="big" onClick={() => go('approve')}>Go to Check</Button>
  } else if (showSaved) {
    headline = 'All sent back'
    main = <Button variant="primary" size="big" onClick={startOver}>Make new ads</Button>
  } else {
    main = <Ask value={idea} onChange={(v) => { setIdea(v); setWhy('From an idea typed in Emails and ads') }} onSubmit={() => void write(idea.trim(), why)} placeholder="What should the ads be about?" button="Write ten ads" disabled={!!job} autoFocus />
  }

  return (
    <Scene
      dock={
        <StateDock
          job={job}
          failure={failure}
          headline={headline}
          helpers={
            <>
              {!fresh && !showSaved && starts.winner && <Helper onClick={() => startFrom(starts.winner!, `From the post that made money (draft ${starts.winner!.id})`)}>From the money post</Helper>}
              {!fresh && !showSaved && starts.post && <Helper onClick={() => startFrom(starts.post!, `From a checked post (draft ${starts.post!.id})`)}>From a checked post</Helper>}
              {(fresh || showSaved) && <Helper onClick={startOver}>Make new ads</Helper>}
              {exported ? <ShowFiles folder={exported.folder} files={exported.files} /> : checked > 0 && waiting > 0 && <Helper note={`${waiting}`} onClick={() => go('approve')}>Go to Check</Helper>}
              <Helper onClick={() => open('terms')}>Check search terms</Helper>
              <Helper onClick={() => open('emails')}>Back to emails</Helper>
            </>
          }
        >
          {main}
        </StateDock>
      }
    >
      {job && !fresh ? (
        <div className="ob-plates">
          {Array.from({ length: 10 }, (_, i) => (
            <Waiting key={i} />
          ))}
        </div>
      ) : items.length ? (
        <div className="ob-plates">
          {items.map((item, i) => (
            <AdCard key={i} ad={item.ad} status={item.status} />
          ))}
        </div>
      ) : (
        <Empty title="No ads yet" />
      )}
    </Scene>
  )
}
