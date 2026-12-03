export type PlaceId = 'x' | 'linkedin' | 'threads' | 'instagram' | 'tiktok' | 'youtube' | 'reddit' | 'substack'

export interface Place {
  label: string
  limit: number
  titleLimit?: number
  buffer: string | null
  video?: boolean
  habit: string
}

export const PLACES: Record<PlaceId, Place> = {
  x: { label: 'X', limit: 280, buffer: 'twitter', habit: 'One sharp thought in at most 280 letters, counting spaces and links. No hashtags.' },
  linkedin: { label: 'LinkedIn', limit: 3000, buffer: 'linkedin', habit: 'A short story from work with a plain lesson, short lines, at most 3000 letters.' },
  threads: { label: 'Threads', limit: 500, buffer: 'threads', habit: 'Casual and quick, like talking to a friend, at most 500 letters.' },
  instagram: { label: 'Instagram', limit: 2196, buffer: 'instagram', video: true, habit: 'A caption for a picture or reel: a strong first line, at most 2196 letters, a few hashtags at the end are fine.' },
  tiktok: { label: 'TikTok', limit: 2200, buffer: 'tiktok', video: true, habit: 'A caption for a short video: one hook line, at most 2200 letters.' },
  youtube: {
    label: 'YouTube Shorts',
    limit: 5000,
    titleLimit: 100,
    buffer: 'youtube',
    video: true,
    habit: 'A Shorts title of at most 100 letters and a description of at most 5000 letters. Never use the < or > signs.',
  },
  reddit: { label: 'Reddit', limit: 40000, titleLimit: 300, buffer: null, habit: 'A plain title of at most 300 letters and an honest body that helps first and sells last, like a member of the community.' },
  substack: { label: 'Substack', limit: 10000, buffer: 'substack', habit: 'A Substack note: a few warm sentences to readers, at most 10000 letters.' },
}

export const PLACE_IDS = Object.keys(PLACES) as PlaceId[]

const ALIASES: Record<string, PlaceId> = { twitter: 'x', 'youtube shorts': 'youtube', shorts: 'youtube' }

export function placeOf(channel: string | null | undefined): PlaceId | null {
  const key = (channel ?? '').trim().toLowerCase()
  if (key in PLACES) return key as PlaceId
  return ALIASES[key] ?? null
}

export const placeLabel = (channel: string | null | undefined) => {
  const place = placeOf(channel)
  return place ? PLACES[place].label : (channel ?? 'Post')
}

export function fitProblem(placeId: PlaceId, post: { title?: string | null; body: string }): string | null {
  const place = PLACES[placeId]
  const title = post.title?.trim() ?? ''
  if (!post.body.trim()) return `The ${place.label} post is empty`
  if (post.body.length > place.limit) return `The ${place.label} post is ${post.body.length} letters; the most is ${place.limit}`
  if (place.titleLimit) {
    if (!title) return `The ${place.label} post needs a title`
    if (title.length > place.titleLimit) return `The ${place.label} title is ${title.length} letters; the most is ${place.titleLimit}`
  }
  if (placeId === 'youtube' && /[<>]/.test(`${title}${post.body}`)) return 'YouTube does not allow the < or > signs'
  return null
}
