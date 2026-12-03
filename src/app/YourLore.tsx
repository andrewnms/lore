import { useCallback, useEffect, useState } from 'react'
import { useBrand } from '../core/brands'
import { LORE_FILES, LORE_PART_NAMES, listLoreChanges, readBrandLock, readLore, writeLoreFile, type Lore, type LoreChange, type LoreFile } from '../core/lore'
import type { ScreenId } from '../slices/types'
import { Button, Empty, ErrorNote, Helper, Note, Page, Plate, Prose, Row, Rows, TextArea, Working } from '../ui'

const CHANGES_SHOWN = 5
type Changes = Record<LoreFile, LoreChange[]>

const day = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })
const when = (iso: string) => new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

function useEsc(onEsc: () => void) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      onEsc()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onEsc])
}

export function YourLore({ part, go, onBack }: { part: LoreFile | null; go: (id: ScreenId) => void; onBack: () => void }) {
  const { brand } = useBrand()
  const brandId = brand?.id
  const [open, setOpen] = useState<LoreFile | null>(part)
  const [lore, setLore] = useState<Lore | null>(null)
  const [changes, setChanges] = useState<Changes | null>(null)
  const [error, setError] = useState<string | null>(null)
  const back = useCallback(() => (open && !part ? setOpen(null) : onBack()), [open, part, onBack])
  useEsc(back)

  const load = useCallback(async () => {
    if (brandId === undefined) return
    try {
      const [texts, lists] = await Promise.all([readLore(brandId), Promise.all(LORE_FILES.map((file) => listLoreChanges(brandId, file, { limit: CHANGES_SHOWN })))])
      setLore(texts)
      setChanges(Object.fromEntries(LORE_FILES.map((file, i) => [file, lists[i]])) as Changes)
      setError(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }, [brandId])
  useEffect(() => void load(), [load])

  if (brandId === undefined)
    return (
      <Page title="Your Lore">
        <Empty
          title="No Brand yet"
          action={
            <Button variant="primary" onClick={() => go('drop')}>
              Start
            </Button>
          }
        />
      </Page>
    )

  if (error)
    return (
      <Page title="Your Lore">
        <ErrorNote title="Could not read your Lore" text={error} action={<Button onClick={() => void load()}>Try again</Button>} />
      </Page>
    )

  if (!lore || !changes)
    return (
      <Page title="Your Lore">
        <Working text="Reading your Lore" />
      </Page>
    )

  if (open)
    return (
      <PartPage key={open} brandId={brandId} file={open} text={lore[open]} changes={changes[open]} onSaved={load} onBack={back} />
    )

  return (
    <Page title="Your Lore">
      <Rows>
        {LORE_FILES.map((file) => (
          <Row key={file} label={LORE_PART_NAMES[file]} code={changes[file][0] && day(changes[file][0].at)} onClick={() => setOpen(file)} />
        ))}
      </Rows>
    </Page>
  )
}

function PartPage({ brandId, file, text, changes, onSaved, onBack }: { brandId: number; file: LoreFile; text: string; changes: LoreChange[]; onSaved: () => Promise<void>; onBack: () => void }) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(text)
  const [note, setNote] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const lock = file === 'BRAND.lock.json'

  const save = async () => {
    setSaving(true)
    try {
      const final = draft.endsWith('\n') ? draft : `${draft}\n`
      const changed = await writeLoreFile(brandId, file, final, 'Edited in Your Lore', 'person')
      setDraft(final)
      setNote(changed === null ? 'Nothing changed' : 'Saved')
      setEditing(false)
      await onSaved()
    } catch (err) {
      setNote(err instanceof Error ? err.message : String(err))
    } finally {
      setSaving(false)
    }
  }

  const cancel = () => {
    setDraft(text)
    setNote(null)
    setEditing(false)
  }

  return (
    <Page
      title={LORE_PART_NAMES[file]}
      actions={
        editing ? (
          <>
            <Button onClick={cancel}>Cancel</Button>
            <Button variant="primary" onClick={() => void save()} disabled={saving || draft === text}>
              Save
            </Button>
          </>
        ) : (
          <Button onClick={onBack} kbd="Esc">
            Back
          </Button>
        )
      }
    >
      <div className="lore-part">
        {lock ? (
          <Plate>
            <BrandLockView text={text} />
          </Plate>
        ) : editing ? (
          <Plate>
            <TextArea
              aria-label={LORE_PART_NAMES[file]}
              rows={16}
              value={draft}
              hint={note}
              autoFocus
              onChange={(event) => {
                setDraft(event.target.value)
                setNote(null)
              }}
            />
          </Plate>
        ) : (
          <Plate>
            <div className="lore-edit">
              {note && <span className="lore-note">{note}</span>}
              <Helper onClick={() => setEditing(true)}>Change it</Helper>
            </div>
            {text.trim() ? <Prose markdown={text} /> : <Note>Nothing here yet.</Note>}
          </Plate>
        )}
        {changes.length > 0 && (
          <Plate>
            <table className="lore-changes" aria-label="Last changes">
              <tbody>
                {changes.map((change) => (
                  <tr key={change.id}>
                    <td className="lore-when">{when(change.at)}</td>
                    <td>{change.reason?.trim() || 'No reason'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Plate>
        )}
      </div>
    </Page>
  )
}

function BrandLockView({ text }: { text: string }) {
  const lock = readBrandLock(text)
  if (!lock || (lock.colors.length === 0 && lock.fonts.length === 0)) return <Note>No colours or fonts yet.</Note>
  return (
    <div className="lore-lock">
      {lock.colors.length > 0 && (
        <div className="lore-swatches">
          {lock.colors.map((color) => (
            <span key={color.hex + color.name} className="lore-swatch-item">
              <span className="lore-swatch" style={{ background: color.hex }} />
              <span className="lore-swatch-name">{color.name}</span>
              <span className="lore-hex">{color.hex}</span>
            </span>
          ))}
        </div>
      )}
      <div className="lore-fonts">
        {lock.fonts.map((font) => (
          <p key={font.role + font.family} className="lore-font">
            {font.family}, for {font.role}
          </p>
        ))}
      </div>
    </div>
  )
}
