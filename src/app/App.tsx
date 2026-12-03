import { useCallback, useEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { BrandProvider, useBrand } from '../core/brands'
import { migrate } from '../core/db'
import type { LoreFile } from '../core/lore'
import { SLICES, sliceById } from '../slices'
import type { ScreenId } from '../slices/types'
import { ErrorNote, Page, ScreenInfo, Tabs } from '../ui'
import { Kit } from './Kit'
import { Sidebar, TopBar } from './Nav'
import { ScreenFrame } from './ScreenFrame'
import { Settings } from './Settings'
import { YourLore } from './YourLore'
import { applyTheme, savedTheme, themeFor, withThemeFade } from './theme'
import './app.css'

const SCREEN_KEY = 'lore.screen'
const SEND_TABS = SLICES.filter((slice) => slice.place === 'send')

function startScreen(): ScreenId {
  const saved = localStorage.getItem(SCREEN_KEY)
  return saved === 'send' || saved === 'settings' || (saved && sliceById(saved)) ? (saved as ScreenId) : 'briefing'
}

export function App() {
  const [state, setState] = useState<'migrating' | 'ready' | Error>('migrating')
  useEffect(() => {
    migrate().then(
      () => setState('ready'),
      (error: unknown) => setState(error instanceof Error ? error : new Error(String(error))),
    )
  }, [])
  if (state === 'migrating') return null
  if (state instanceof Error)
    return (
      <Page title="Lore">
        <ErrorNote title="Lore could not open its database" text={state.message} />
      </Page>
    )
  return (
    <BrandProvider>
      <Shell />
    </BrandProvider>
  )
}

const INTRO_MS = 600

function Shell() {
  const { ready, brands } = useBrand()
  const [screen, setScreen] = useState<ScreenId>(startScreen)
  const [sendTab, setSendTab] = useState(SEND_TABS[0].id)
  const [dropOpen, setDropOpen] = useState(false)
  const [lorePart, setLorePart] = useState<LoreFile | null>(null)
  const loreFrom = useRef<ScreenId>('briefing')
  useEffect(() => {
    const root = document.documentElement
    root.dataset.motion = 'intro'
    const timer = setTimeout(() => (root.dataset.motion = 'quick'), INTRO_MS)
    const onPointer = () => {
      if (root.dataset.motion === 'keys') root.dataset.motion = 'quick'
    }
    window.addEventListener('pointerdown', onPointer, true)
    return () => {
      clearTimeout(timer)
      window.removeEventListener('pointerdown', onPointer, true)
    }
  }, [])

  const go = useCallback((id: ScreenId, part?: LoreFile) => {
    if (id === 'drop') return setDropOpen(true)
    setDropOpen(false)
    if (id === 'lore') {
      if (screen !== 'lore') loreFrom.current = screen
      setLorePart(part ?? null)
      return setScreen('lore')
    }
    if (id === 'social' || id === 'outbound') {
      setSendTab(id)
      id = 'send'
    }
    localStorage.setItem(SCREEN_KEY, id)
    const target = id
    withThemeFade(themeFor(savedTheme(), sliceById(target)?.dark === true), () => flushSync(() => setScreen(target)))
  }, [screen])

  const showDrop = ready && (dropOpen || (brands.length === 0 && screen !== 'settings' && screen !== 'lore'))
  const current = showDrop ? sliceById('drop') : screen === 'send' ? sliceById(sendTab) : sliceById(screen)
  const kit = location.hash === '#kit'

  useEffect(() => {
    applyTheme(savedTheme(), !showDrop && current?.dark === true)
  }, [current, showDrop])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return
      if (event.key === 'Escape' && dropOpen && brands.length > 0) return setDropOpen(false)
      if (event.key === 'Escape' && screen === 'settings' && brands.length === 0) return go('briefing')
      if (!event.metaKey || event.altKey || event.ctrlKey) return
      const slice = SLICES.find((s) => s.shortcut === event.key)
      if (!slice && event.key !== ',') return
      event.preventDefault()
      document.documentElement.dataset.motion = 'keys'
      go(slice ? slice.id : 'settings')
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [go, dropOpen, brands.length, screen])

  if (!ready) return <div className="app" />

  const Screen = current?.Screen
  const settings = !showDrop && screen === 'settings'
  const lore = !showDrop && screen === 'lore'
  const name = kit ? 'Kit' : settings ? 'Settings' : lore ? 'Your Lore' : (current?.title ?? 'Lore')

  const welcome = showDrop && brands.length === 0

  return (
    <div className="app" data-welcome={welcome || undefined}>
      {!welcome && <Sidebar screen={showDrop ? 'drop' : screen} go={go} />}
      <div className="app-body">
        {!welcome && (
          <TopBar go={go}>
            {!showDrop && screen === 'send' && <Tabs tabs={SEND_TABS.map((s) => ({ id: s.id, label: s.title }))} value={sendTab} onChange={(id) => go(id)} />}
          </TopBar>
        )}
        <main className="app-main">
          <ScreenInfo.Provider value={{ title: name }}>
            <div className="app-screen" key={showDrop ? 'drop' : screen === 'send' ? sendTab : screen}>
              {kit ? (
                <Kit />
              ) : settings ? (
                <Settings />
              ) : lore ? (
                <YourLore key={lorePart ?? 'all'} part={lorePart} go={go} onBack={() => go(loreFrom.current)} />
              ) : (
                Screen && (
                  <ScreenFrame title={name}>
                    <Screen go={go} />
                  </ScreenFrame>
                )
              )}
            </div>
          </ScreenInfo.Provider>
        </main>
      </div>
    </div>
  )
}
