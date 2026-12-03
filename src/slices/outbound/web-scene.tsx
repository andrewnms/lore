import { useCallback, useState } from 'react'
import type { Brand } from '../../core/brands'
import type { Draft } from '../../core/drafts'
import type { ScreenId } from '../types'
import { Button, Empty, Helper, Plate, Scene } from '../../ui'
import type { OutboundView } from './emails-scene'
import { isChecked, ShowFiles, useFolderChoice, StateDock, StatusTag, STATUS_WORDS, useJob, useKept, useRefreshOnFocus } from './shared'
import { buildWebFiles, exportWeb, saveWebFiles, writeFacts, type PagePayload, type WebFile } from './web'

const placeholders = ['llms.txt', 'Who we are', 'What we sell', 'Questions', 'Compare pages', 'Questions page']

function FileCard({ label, path, text, status }: { label: string; path: string; text: string; status: string }) {
  return (
    <Plate className="ob-plate">
      <div className="ob-plate-head">
        <h3 className="ob-plate-title">{label}</h3>
        <StatusTag status={status} />
      </div>
      {path && <code className="ob-path">{path}</code>}
      {text ? <pre className="ob-pre">{text}</pre> : <p className="ob-wait">Writing</p>}
    </Plate>
  )
}

export function WebScene({ brand, go, open, items, reload }: { brand: Brand; go: (id: ScreenId) => void; open: (view: OutboundView) => void; items: { draft: Draft; page: PagePayload }[]; reload: () => void }) {
  const [fresh, setFresh] = useKept<WebFile[]>(`web:${brand.id}`)
  const [again, setAgain] = useState(false)
  const [exported, setExported] = useState<{ folder: string; files: string[] } | null>(null)
  const { job, failure, run, clear } = useJob()
  useRefreshOnFocus(useCallback(() => reload(), [reload]))

  const write = () =>
    run(`Reading the Lore and the Rivals of ${brand.name}`, 'Lore could not write the pages', async (signal) => {
      const result = await writeFacts(brand.id, signal)
      if (!result.value || signal.aborted) return result.error ?? 'No answer came back'
      setFresh(buildWebFiles(brand, result.value))
      setAgain(false)
      return null
    }, () => void write(), true)

  const send = () =>
    run('Putting the files in Check', 'Lore could not save the files', async () => {
      if (!fresh) return null
      await saveWebFiles(brand.id, fresh)
      setFresh(null)
      reload()
      return null
    }, () => void send())

  const folder = useFolderChoice('Where should the website files go?')
  const save = () =>
    void folder.choose((into) =>
      run('Saving the files to a folder', 'Lore could not save the files', async () => {
        setExported(await exportWeb(items, into))
        return null
      }, () => void save()),
    )

  const startOver = () => {
    clear()
    setExported(null)
    setFresh(null)
    setAgain(true)
  }

  if (folder.page) return folder.page

  const showSaved = !again && !fresh && items.length > 0
  const waiting = showSaved ? items.filter((i) => i.draft.status === 'waiting').length : 0
  const checked = showSaved ? items.filter((i) => isChecked(i.draft.status)).length : 0
  const cards = fresh
    ? fresh.map((f) => ({ label: f.label, path: f.path, text: f.text, status: '' }))
    : showSaved
      ? items.map((i) => ({ label: i.page.label, path: i.page.file, text: i.draft.body, status: STATUS_WORDS[i.draft.status] }))
      : []

  let headline = `Help AI search find ${brand.name}`
  let main = <Button variant="primary" size="big" onClick={() => void write()} disabled={!!job}>Write the pages</Button>
  if (fresh) {
    headline = `${fresh.length} files for ${brand.url.replace(/^https?:\/\//, '')}`
    main = <Button variant="primary" size="big" onClick={() => void send()} disabled={!!job}>Send them to Check</Button>
  } else if (showSaved && exported) {
    headline = 'Saved. Copy them into your site'
    main = <Button variant="primary" size="big" onClick={() => open('pr')}>Open a pull request</Button>
  } else if (showSaved && checked) {
    headline = `${checked} files checked${waiting ? `, ${waiting} waiting` : ''}`
    main = <Button variant="primary" size="big" onClick={() => void save()} disabled={!!job}>Save them to a folder</Button>
  } else if (showSaved && waiting) {
    headline = `${waiting} files waiting in Check`
    main = <Button variant="primary" size="big" onClick={() => go('approve')}>Go to Check</Button>
  } else if (showSaved) {
    headline = 'All sent back'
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
              {checked > 0 && <Helper onClick={() => open('pr')}>Open a pull request</Helper>}
              {(fresh || showSaved) && <Helper onClick={startOver}>Write them again</Helper>}
              {exported ? <ShowFiles {...exported} /> : checked > 0 && waiting > 0 && <Helper note={`${waiting}`} onClick={() => go('approve')}>Go to Check</Helper>}
              <Helper onClick={() => open('emails')}>Back to emails</Helper>
            </>
          }
        >
          {main}
        </StateDock>
      }
    >
      {job && !fresh && !showSaved ? (
        <div className="ob-plates">
          {placeholders.map((label) => (
            <FileCard key={label} label={label} path="" text="" status="" />
          ))}
        </div>
      ) : cards.length ? (
        <div className="ob-plates">
          {cards.map((c) => (
            <FileCard key={c.path || c.label} {...c} />
          ))}
        </div>
      ) : (
        <Empty title="No pages yet" />
      )}
    </Scene>
  )
}
