import type { Draft, DraftKind } from '../../core/drafts'
import { isRecord, readNumber, readString } from '../../core/read'

const CHANNELS: Record<string, string> = {
  x: 'X',
  twitter: 'X',
  linkedin: 'LinkedIn',
  instagram: 'Instagram',
  tiktok: 'TikTok',
  youtube: 'YouTube',
  reddit: 'Reddit',
  substack: 'Substack',
  email: 'Email',
  website: 'Website',
  web: 'Website',
  facebook: 'Facebook',
  meta: 'Facebook',
}

export function channelName(channel: string | null): string {
  if (!channel) return 'No place yet'
  return CHANNELS[channel.toLowerCase()] ?? channel.charAt(0).toUpperCase() + channel.slice(1)
}

const KINDS: Record<DraftKind, string> = {
  post: 'A post',
  email: 'An email',
  page: 'A page',
  ad: 'An ad',
  video: 'A video',
  reply: 'A reply',
  other: 'Something',
}

export function kindWord(kind: DraftKind): string {
  return KINDS[kind] ?? 'Something'
}

export function speakerLine(speaker: string | null, brandName: string): string {
  if (!speaker) return `As ${brandName}`
  return /^(the )?(founder|ceo|co-?founder)$/i.test(speaker.trim()) ? `As the ${speaker.replace(/^the /i, '').toLowerCase()}` : `As ${speaker}`
}

const SLICE_WHY: Record<string, string> = {
  drop: 'Made from your website',
  swipes: 'Made from an ad you saved',
  canvas: 'Made from your plan',
  studio: 'Made in Videos',
  outbound: 'Made for cold email',
  playbooks: 'Made by a job you gave Lore',
  social: 'Made for the calendar',
  briefing: 'Made for today',
  ledger: 'Made like a post that made money',
  approve: 'Made here in Check',
}

export function payloadText(payload: unknown, key: string): string | null {
  return isRecord(payload) ? readString(payload[key], 2000) : null
}

export function receiptIdOf(draft: Draft): number | null {
  return isRecord(draft.payload) ? readNumber(draft.payload.receiptId) : null
}

export function whyOf(draft: Draft): string {
  return payloadText(draft.payload, 'why') ?? SLICE_WHY[draft.slice] ?? 'Made by Lore'
}

export function whenLine(iso: string | null): string | null {
  if (!iso) return null
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return null
  const day = date.toLocaleDateString('en-US', { weekday: 'short' })
  const time = date.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
  return `Goes out ${day} ${time}`
}
