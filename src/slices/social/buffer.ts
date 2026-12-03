import { platform } from '../../platform'
import type { HttpRequest, HttpResponse } from '../../platform/types'
import { isRecord, readJson, readList, readNumber, readString } from '../../core/read'
import { PLACES, type PlaceId } from './places'

export const BUFFER_URL = 'https://api.buffer.com'

export interface BufferChannel {
  id: string
  organizationId: string
  name: string
  service: string
  type: string | null
  usable: boolean
}

export interface BufferPost {
  id: string
  status: 'draft' | 'error' | 'needs_approval' | 'scheduled' | 'sending' | 'sent'
  dueAt: string | null
  sentAt: string | null
  error: string | null
  metrics: Record<string, number>
  metricsUpdatedAt: string | null
}

export type Answer<T> = { ok: true; value: T } | { ok: false; error: string }

export const ORGANIZATIONS_QUERY = `query GetOrganizations {
  account { organizations { id name } }
}`

export const CHANNELS_QUERY = `query GetChannels($input: ChannelsInput!) {
  channels(input: $input) { id name displayName service type organizationId isDisconnected isLocked isQueuePaused }
}`

export const CREATE_POST_MUTATION = `mutation CreatePost($input: CreatePostInput!) {
  createPost(input: $input) {
    ... on PostActionSuccess { post { id dueAt status } }
    ... on MutationError { message }
  }
}`

export const POST_QUERY = `query GetPost($input: PostInput!) {
  post(input: $input) { id status dueAt sentAt error { message } metrics { type value } metricsUpdatedAt }
}`

export function bufferRequest(token: string, query: string, variables: Record<string, unknown> = {}): HttpRequest {
  return {
    url: BUFFER_URL,
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
    body: JSON.stringify({ query, variables }),
    timeoutMs: 30_000,
  }
}

const PLAIN_CODES: Record<string, string> = {
  UNAUTHORIZED: 'Buffer did not take the token. Save a new one in Settings.',
  FORBIDDEN: 'Buffer says this token may not do that.',
  NOT_FOUND: 'Buffer could not find that post.',
  RATE_LIMIT_EXCEEDED: 'Buffer asked us to slow down. Try again in a few minutes.',
  UNEXPECTED: 'Buffer had a problem on its side. Try again soon.',
}

export function readGraphql(response: HttpResponse): Answer<Record<string, unknown>> {
  if (response.status === 401) return { ok: false, error: PLAIN_CODES.UNAUTHORIZED }
  if (response.status === 429) return { ok: false, error: PLAIN_CODES.RATE_LIMIT_EXCEEDED }
  const body = readJson(response.text)
  if (!isRecord(body)) return { ok: false, error: response.ok ? 'Buffer sent back something Lore could not read.' : `Buffer answered with error ${response.status}.` }
  const [first] = readList(body.errors, (e) => (isRecord(e) ? e : null))
  if (first) {
    const code = isRecord(first.extensions) ? readString(first.extensions.code) : null
    return { ok: false, error: (code && PLAIN_CODES[code]) || readString(first.message) || 'Buffer said no.' }
  }
  if (!isRecord(body.data)) return { ok: false, error: `Buffer answered with error ${response.status}.` }
  return { ok: true, value: body.data }
}

export function readOrganizations(data: Record<string, unknown>): string[] {
  const account = isRecord(data.account) ? data.account : null
  return readList(account?.organizations, (org) => (isRecord(org) ? readString(org.id) : null))
}

export function readChannels(data: Record<string, unknown>): BufferChannel[] {
  return readList(data.channels, (c) => {
    if (!isRecord(c)) return null
    const id = readString(c.id)
    const service = readString(c.service)
    if (!id || !service) return null
    return {
      id,
      organizationId: readString(c.organizationId) ?? '',
      name: readString(c.displayName) ?? readString(c.name) ?? service,
      service,
      type: readString(c.type),
      usable: c.isDisconnected !== true && c.isLocked !== true,
    }
  })
}

const STATUSES = ['draft', 'error', 'needs_approval', 'scheduled', 'sending', 'sent'] as const

function readPostNode(node: unknown): BufferPost | null {
  if (!isRecord(node)) return null
  const id = readString(node.id)
  const status = STATUSES.find((s) => s === node.status)
  if (!id || !status) return null
  const metrics: Record<string, number> = {}
  for (const metric of readList(node.metrics, (m) => (isRecord(m) ? m : null))) {
    const type = readString(metric.type)
    const value = readNumber(metric.value)
    if (type && value !== null) metrics[type] = value
  }
  return {
    id,
    status,
    dueAt: readString(node.dueAt),
    sentAt: readString(node.sentAt),
    error: isRecord(node.error) ? readString(node.error.message) : null,
    metrics,
    metricsUpdatedAt: readString(node.metricsUpdatedAt),
  }
}

export function readCreatePost(data: Record<string, unknown>): Answer<BufferPost> {
  const result = isRecord(data.createPost) ? data.createPost : null
  if (!result) return { ok: false, error: 'Buffer sent back something Lore could not read.' }
  const post = readPostNode(isRecord(result.post) ? { status: 'scheduled', ...result.post } : null)
  if (post) return { ok: true, value: post }
  return { ok: false, error: readString(result.message) ?? 'Buffer would not take this post.' }
}

export function readPost(data: Record<string, unknown>): BufferPost | null {
  return readPostNode(data.post)
}

export function schedulingType(channel: BufferChannel): 'automatic' | 'notification' {
  const notificationOnly = (channel.service === 'instagram' && channel.type === 'profile') || (channel.service === 'facebook' && channel.type === 'group')
  return notificationOnly ? 'notification' : 'automatic'
}

export function createPostInput(post: { channel: BufferChannel; place: PlaceId; text: string; title?: string | null; dueAt: string; videoUrl?: string | null }) {
  const input: Record<string, unknown> = {
    channelId: post.channel.id,
    text: post.text,
    schedulingType: schedulingType(post.channel),
    mode: 'customScheduled',
    dueAt: post.dueAt,
    assets: post.videoUrl ? [{ video: { url: post.videoUrl } }] : [],
  }
  if (post.place === 'youtube') input.metadata = { youtube: { title: post.title ?? post.text.slice(0, PLACES.youtube.titleLimit), categoryId: '22' } }
  return input
}

export function postStats(post: BufferPost): { views?: number; likes?: number; clicks?: number } {
  const stats: { views?: number; likes?: number; clicks?: number } = {}
  const views = post.metrics.views ?? post.metrics.impressions
  if (views !== undefined) stats.views = views
  if (post.metrics.reactions !== undefined) stats.likes = post.metrics.reactions
  if (post.metrics.clicks !== undefined) stats.clicks = post.metrics.clicks
  return stats
}

export async function askBuffer(token: string, query: string, variables?: Record<string, unknown>): Promise<Answer<Record<string, unknown>>> {
  try {
    return readGraphql(await platform().http(bufferRequest(token, query, variables)))
  } catch (error) {
    return { ok: false, error: `Lore could not reach Buffer: ${error instanceof Error ? error.message : String(error)}` }
  }
}

export async function findChannels(token: string): Promise<Answer<BufferChannel[]>> {
  const orgs = await askBuffer(token, ORGANIZATIONS_QUERY)
  if (!orgs.ok) return orgs
  const channels: BufferChannel[] = []
  for (const organizationId of readOrganizations(orgs.value)) {
    const answer = await askBuffer(token, CHANNELS_QUERY, { input: { organizationId } })
    if (!answer.ok) return answer
    channels.push(...readChannels(answer.value).map((c) => ({ ...c, organizationId: c.organizationId || organizationId })))
  }
  return { ok: true, value: channels }
}
