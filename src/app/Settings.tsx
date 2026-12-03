import { useEffect, useState, type ReactNode } from 'react'
import { platform } from '../platform'
import type { AiInfo } from '../platform/types'
import { SECRET_NAMES } from '../core/secrets'
import { Button, Field, Page, Plate, Tabs, Tag, Working } from '../ui'
import { saveTheme, savedTheme, type ThemeChoice } from './theme'

function Row({ name, children }: { name: string; children: ReactNode }) {
  return (
    <Plate className="settings-row">
      <div className="settings-name">
        <h2 className="settings-title">{name}</h2>
      </div>
      <div className="settings-control">{children}</div>
    </Plate>
  )
}

type Test = { state: 'idle' } | { state: 'working'; startedAt: number } | { state: 'done'; ms: number; text: string } | { state: 'error'; text: string }

function ClaudeRow() {
  const [info, setInfo] = useState<AiInfo | null>(null)
  const [test, setTest] = useState<Test>({ state: 'idle' })
  useEffect(() => {
    void platform().aiInfo().then(setInfo, () => setInfo({ path: null, version: null }))
  }, [])
  const run = async () => {
    setTest({ state: 'working', startedAt: Date.now() })
    const result = await platform().ai({
      task: 'settings-test',
      prompt: 'Reply with only the word: ready',
      model: 'sonnet',
      timeoutMs: 60_000,
    })
    setTest(result.ok ? { state: 'done', ms: result.ms, text: result.text.trim() } : { state: 'error', text: result.error ?? 'No answer' })
  }
  return (
    <Row name="Claude">
      <div className="settings-claude">
        <div className="settings-facts">
          <code className="settings-path">{info === null ? 'Looking…' : (info.path ?? 'Not found')}</code>
          {info?.version && <code className="settings-path">{info.version}</code>}
        </div>
        <div className="settings-test">
          <Button variant="primary" onClick={run} disabled={test.state === 'working' || info?.path === null}>
            Test
          </Button>
          {test.state === 'done' && (
            <span className="settings-result">
              <Tag tone="accent">Answered “{test.text.slice(0, 40)}”</Tag>
              <span className="settings-seconds">{(test.ms / 1000).toFixed(1)} s</span>
            </span>
          )}
        </div>
        {test.state === 'working' && <Working text="Asking Claude" startedAt={test.startedAt} />}
        {test.state === 'error' && (
          <span className="settings-result">
            <Tag tone="alert">Claude did not answer</Tag>
            <span className="settings-error">{test.text}</span>
          </span>
        )}
      </div>
    </Row>
  )
}

function TokenRow({ name, secret, placeholder }: { name: string; secret: string; placeholder: string }) {
  const [saved, setSaved] = useState<string | null | undefined>(undefined)
  const [draft, setDraft] = useState('')
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    void platform().secrets.get(secret).then(setSaved, (e: unknown) => setError(String(e)))
  }, [secret])
  const save = async () => {
    try {
      await platform().secrets.set(secret, draft.trim())
      setSaved(draft.trim())
      setDraft('')
      setError(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }
  const remove = async () => {
    await platform().secrets.remove(secret)
    setSaved(null)
  }
  return (
    <Row name={name}>
      {saved ? (
        <div className="settings-saved">
          <span>
            Saved, ends in <code className="settings-path">{saved.slice(-4)}</code>
          </span>
          <Button onClick={remove}>Remove</Button>
        </div>
      ) : (
        <form
          className="settings-token"
          onSubmit={(event) => {
            event.preventDefault()
            if (draft.trim()) void save()
          }}
        >
          <Field type="password" value={draft} placeholder={placeholder} onChange={(e) => setDraft(e.target.value)} error={error} autoComplete="off" />
          <Button type="submit" disabled={!draft.trim()}>
            Save
          </Button>
        </form>
      )}
    </Row>
  )
}

function ThemeRow() {
  const [theme, setTheme] = useState<ThemeChoice>(savedTheme)
  return (
    <Row name="Look">
      <Tabs<ThemeChoice>
        tabs={[
          { id: 'light', label: 'Light' },
          { id: 'dark', label: 'Dark' },
          { id: 'system', label: 'Match the Mac' },
        ]}
        value={theme}
        onChange={(choice) => {
          setTheme(choice)
          saveTheme(choice)
        }}
      />
    </Row>
  )
}

export function Settings() {
  return (
    <Page title="Settings">
      <div className="settings">
        <ClaudeRow />
        <TokenRow name="Buffer" secret={SECRET_NAMES.buffer} placeholder="Buffer access token" />
        <TokenRow name="Stripe" secret={SECRET_NAMES.stripe} placeholder="Stripe restricted key, read only" />
        <ThemeRow />
      </div>
    </Page>
  )
}
