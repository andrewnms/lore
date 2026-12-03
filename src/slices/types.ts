import type { Icon } from '@phosphor-icons/react'
import type { ComponentType, LazyExoticComponent } from 'react'
import type { LoreFile } from '../core/lore'

export type SliceId = 'drop' | 'briefing' | 'swipes' | 'canvas' | 'studio' | 'ledger' | 'approve' | 'social' | 'outbound' | 'playbooks'
export type ScreenId = SliceId | 'send' | 'settings' | 'lore'

export interface ScreenProps {
  go(id: ScreenId, part?: LoreFile): void
}

export interface Slice {
  id: SliceId
  title: string
  job: string
  place: 'full' | 'rail' | 'send' | 'below'
  shortcut?: string
  icon: Icon
  dark?: boolean
  Screen: LazyExoticComponent<ComponentType<ScreenProps>>
}
