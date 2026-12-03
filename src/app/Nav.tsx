import type { ReactNode } from 'react'
import { CalendarBlank, GearSix, Plus } from '@phosphor-icons/react'
import { useBrand } from '../core/brands'
import { SLICES } from '../slices'
import type { ScreenId } from '../slices/types'
import arches from '../assets/art/arches.jpg'

/* The mark and the six screen icons are the original brand kit's own drawings. */

export function LoreMark({ size = 40 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" fill="none" role="img" aria-label="Lore">
      <defs>
        <linearGradient id="lore-folio" x1="16" y1="12" x2="36" y2="48" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="var(--accent-glacial)" stopOpacity="0.5" />
          <stop offset="100%" stopColor="var(--accent-cerulean)" stopOpacity="0.1" />
        </linearGradient>
        <linearGradient id="lore-horizon" x1="6" y1="44" x2="58" y2="44" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="var(--accent-glacial)" stopOpacity="0" />
          <stop offset="44%" stopColor="var(--accent-glacial)" />
          <stop offset="60%" stopColor="var(--accent-cerulean)" />
          <stop offset="100%" stopColor="var(--accent-cerulean)" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d="M40.5 6.5C26.5 11.2 16.2 21.8 16.5 34.2C16.7 40.5 19.6 45.4 23.6 48.2L30.2 44.8C26.2 39.8 25.4 31.8 27.6 22.8C29.6 14.9 34.4 9.5 40.5 6.5Z" fill="url(#lore-folio)" />
      <path
        d="M41.5 6C30.4 10.6 24.4 21.5 23.8 34.4C23.5 41.2 19.6 47.4 12.2 52.8C19.8 49.8 26.8 49.4 33.8 51.4C41.4 53.6 48.6 52.8 53.4 49C46.4 51.6 39.2 50.2 33.4 45.6C28.8 41.9 27.2 34.4 28.4 25.2C29.6 16.2 34.2 10 41.5 6Z"
        fill="var(--ink-primary)"
      />
      <path d="M6 44.6C20.5 42.9 43.5 42.9 58 44.6C43.5 44.5 20.5 44.5 6 44.6Z" fill="url(#lore-horizon)" />
    </svg>
  )
}

const stroke = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.35, strokeLinecap: 'round', strokeLinejoin: 'round' } as const
const dot = { fill: 'currentColor', stroke: 'none' } as const

const DRAWN: Record<string, ReactNode> = {
  briefing: (
    <>
      <rect x="4" y="3.5" width="16" height="17" rx="2.2" />
      <line x1="7.5" y1="8.5" x2="16.5" y2="8.5" />
      <line x1="7.5" y1="12.5" x2="14" y2="12.5" />
      <line x1="7.5" y1="16.5" x2="11.5" y2="16.5" />
      <circle cx="16.5" cy="16.5" r="1.15" {...dot} />
    </>
  ),
  swipes: (
    <>
      <rect x="3.5" y="4.5" width="17" height="4" rx="1.5" />
      <path d="M5 8.5V18C5 18.83 5.67 19.5 6.5 19.5H17.5C18.33 19.5 19 18.83 19 18V8.5" />
      <line x1="9.5" y1="13" x2="14.5" y2="13" />
    </>
  ),
  canvas: (
    <>
      <rect x="3.5" y="4.5" width="6.5" height="6.5" rx="1.75" />
      <rect x="14" y="13" width="6.5" height="6.5" rx="1.75" />
      <path d="M10 7.75C14.5 7.75 11.5 16.25 14 16.25" />
    </>
  ),
  studio: (
    <>
      <rect x="3.5" y="5" width="17" height="10.5" rx="2" />
      <line x1="12" y1="3" x2="12" y2="21" />
      <line x1="3.5" y1="19" x2="9" y2="19" />
      <line x1="15" y1="19" x2="20.5" y2="19" />
    </>
  ),
  ledger: (
    <>
      <path d="M4 4.5V18C4 18.83 4.67 19.5 5.5 19.5H20" />
      <polyline points="6.5 15.5 10.5 11.5 14 13.5 19 7" />
      <circle cx="19" cy="7" r="1.35" {...dot} />
    </>
  ),
  approve: (
    <>
      <rect x="4" y="4" width="16" height="16" rx="3.5" />
      <line x1="12" y1="8.25" x2="12" y2="15.75" />
      <line x1="8.25" y1="12" x2="15.75" y2="12" />
    </>
  ),
  playbooks: (
    <>
      <line x1="7" y1="5.5" x2="7" y2="18.5" />
      <circle cx="7" cy="6" r="1.5" {...dot} />
      <circle cx="7" cy="12" r="1.5" {...dot} />
      <circle cx="7" cy="18" r="1.5" {...dot} />
      <line x1="11.5" y1="6" x2="19.5" y2="6" />
      <line x1="11.5" y1="12" x2="17" y2="12" />
      <line x1="11.5" y1="18" x2="18.5" y2="18" />
    </>
  ),
  lore: (
    <>
      <line x1="4" y1="7.5" x2="20" y2="7.5" strokeDasharray="2 2.4" />
      <line x1="4" y1="10.2" x2="20" y2="4.8" />
      <line x1="4" y1="16.5" x2="16" y2="16.5" />
      <circle cx="19.25" cy="16.5" r="1.35" {...dot} />
    </>
  ),
}

function NavIcon({ id }: { id: string }) {
  if (id === 'send') return <CalendarBlank size={20} weight="light" aria-hidden />
  if (id === 'settings') return <GearSix size={20} weight="light" aria-hidden />
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden {...stroke}>
      {DRAWN[id]}
    </svg>
  )
}

interface NavEntry {
  id: ScreenId
  title: string
  shortcut?: string
}

const ENTRIES: NavEntry[] = [
  ...SLICES.filter((slice) => slice.place === 'rail').map((slice) => ({ id: slice.id as ScreenId, title: slice.title, shortcut: slice.shortcut })),
  { id: 'send', title: 'Calendar' },
  ...SLICES.filter((slice) => slice.place === 'below').map((slice) => ({ id: slice.id as ScreenId, title: slice.title })),
  { id: 'lore', title: 'Lore' },
  { id: 'settings', title: 'Settings', shortcut: ',' },
]

export function Sidebar({ screen, go }: { screen: ScreenId; go: (id: ScreenId) => void }) {
  return (
    <aside className="side">
      <div className="side-brand" data-tauri-drag-region>
        <LoreMark size={44} />
        <span className="side-word">Lore</span>
      </div>
      <nav className="side-nav" aria-label="Screens">
        {ENTRIES.map((entry) => (
          <button key={entry.id} type="button" className="side-item" aria-current={screen === entry.id ? 'page' : undefined} onClick={() => go(entry.id)}>
            <NavIcon id={entry.id} />
            <span className="side-label">{entry.title}</span>
            {entry.shortcut && <span className="side-key">⌘{entry.shortcut}</span>}
          </button>
        ))}
      </nav>
      <img className="side-art" src={arches} alt="" aria-hidden />
    </aside>
  )
}

export function TopBar({ go, children }: { go: (id: ScreenId) => void; children?: ReactNode }) {
  const { brand, brands, setActive } = useBrand()
  return (
    <header className="top" data-tauri-drag-region>
      <div className="top-brands" role="tablist" aria-label="Brands">
        {brands.map((one) => (
          <button key={one.id} type="button" role="tab" className="top-brand" aria-selected={one.id === brand?.id} onClick={() => void setActive(one.id)}>
            {one.name}
          </button>
        ))}
        <button type="button" className="top-add" onClick={() => go('drop')} aria-label="Add a brand" title="Add a brand">
          <Plus size={16} weight="light" aria-hidden />
        </button>
      </div>
      {children}
    </header>
  )
}
