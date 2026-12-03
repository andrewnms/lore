import { askJson } from '../../core/ai'
import { isRecord, readEnum, readList, readString } from '../../core/read'

export const SLICE = 'canvas'
export const WEEK = 7
export const SAMPLES = 3
export const CHANNELS = ['x', 'linkedin', 'instagram', 'threads'] as const
export type Channel = (typeof CHANNELS)[number]

const CHANNEL_NAMES: Record<Channel, string> = { x: 'X', linkedin: 'LinkedIn', instagram: 'Instagram', threads: 'Threads' }

export const channelLabel = (channel: string | null | undefined) => {
  const name = channel?.trim() ?? ''
  return CHANNEL_NAMES[name.toLowerCase() as Channel] ?? (name || 'Any channel')
}

export interface Post {
  idea: string
  channel: Channel
  title: string
  body: string
  why: string
}

export function shortLabel(text: string, words = 6): string {
  const parts = text.replace(/\s+/g, ' ').trim().replace(/[.!?:;,]+$/, '').split(' ')
  return parts.length > words ? `${parts.slice(0, words).join(' ')}…` : parts.join(' ')
}

const IDEAS_SCHEMA = {
  type: 'object',
  properties: { ideas: { type: 'array', minItems: 5, maxItems: 5, items: { type: 'string' } } },
  required: ['ideas'],
}

export function readStarterIdeas(value: unknown): string[] | null {
  if (!isRecord(value)) return null
  const ideas = readList(value.ideas, (entry) => {
    const text = readString(entry, 200)
    return text ? text.replace(/[.!]+$/, '') : null
  }, 5)
  return ideas.length ? [...new Set(ideas)] : null
}

export async function askStarterIdeas(brandId: number) {
  return askJson({
    brandId,
    slice: SLICE,
    task: 'canvas-starter-ideas',
    prompt: [
      "Give five ideas for this Brand's social posts this week, drawn from its Story and Voice.",
      'Each idea is a short headline of three to six plain words a 12-year-old knows (count them), no hashtags, no emoji, no ending full stop.',
      'Make the five different from each other: a story, a how-to, an opinion, a behind-the-scenes moment, a customer problem.',
    ].join('\n'),
    schema: IDEAS_SCHEMA,
    read: readStarterIdeas,
  })
}

const POSTS_SCHEMA = (count: number) => ({
  type: 'object',
  properties: {
    posts: {
      type: 'array',
      minItems: count,
      maxItems: count,
      items: {
        type: 'object',
        properties: {
          idea: { type: 'string', description: 'The idea this post comes from, copied exactly from the list' },
          channel: { type: 'string', enum: [...CHANNELS] },
          title: { type: 'string', description: 'A short name for the post, at most six words' },
          body: { type: 'string', description: 'The full post, ready to go out' },
          why: { type: 'string', description: 'One plain sentence a 12-year-old understands on why this post is worth sending. Do not mention the Lore, Story, Voice or these instructions.' },
        },
        required: ['idea', 'channel', 'title', 'body', 'why'],
      },
    },
  },
  required: ['posts'],
})

export function readPosts(value: unknown, ideas: string[], count: number): Post[] | null {
  if (!isRecord(value)) return null
  const posts = readList(value.posts, (entry) => {
    if (!isRecord(entry)) return null
    const body = readString(entry.body, 4000)
    const channel = readEnum(typeof entry.channel === 'string' ? entry.channel.toLowerCase() : entry.channel, CHANNELS)
    if (!body || !channel) return null
    const said = readString(entry.idea, 300) ?? ''
    const idea = ideas.find((one) => one.toLowerCase() === said.toLowerCase()) ?? ideas.find((one) => said.toLowerCase().includes(one.toLowerCase())) ?? ideas[0]
    return {
      idea,
      channel,
      title: shortLabel(readString(entry.title, 200) ?? body),
      body,
      why: readString(entry.why, 300) ?? `Written from the idea "${idea}".`,
    }
  }, count)
  return posts.length ? posts : null
}

const POST_RULES = [
  'Write in the Voice. Never use anything on the Never-say list.',
  'x posts stay under 280 characters. linkedin posts are 60 to 160 words, written as the founder. instagram and threads posts are short captions.',
  'No hashtags unless the Voice asks for them. No emoji unless the Voice uses them.',
]

export async function askSamples(brandId: number, ideas: string[], avoid: string[] = [], signal?: AbortSignal) {
  return askJson({
    brandId,
    slice: SLICE,
    task: 'canvas-samples',
    prompt: [
      `Write ${SAMPLES} sample posts for this week from these picked ideas. Spread them over the ideas and over different channels.`,
      ...POST_RULES,
      avoid.length ? `The person said no to these earlier samples, so write something clearly different:\n${avoid.map((t) => `- ${t}`).join('\n')}` : '',
      `Ideas:\n${ideas.map((idea) => `- ${idea}`).join('\n')}`,
    ]
      .filter(Boolean)
      .join('\n\n'),
    schema: POSTS_SCHEMA(SAMPLES),
    read: (value) => readPosts(value, ideas, SAMPLES),
    signal,
  })
}

export async function askMore(brandId: number, ideas: string[], liked: Post[], made: Post[], count: number, signal?: AbortSignal) {
  return askJson({
    brandId,
    slice: SLICE,
    task: 'canvas-more',
    prompt: [
      `Write ${count} more posts for this week from these picked ideas. The person said these samples look right, so match how they read:`,
      liked.map((post) => `[${post.channel}] ${post.body}`).join('\n---\n'),
      ...POST_RULES,
      `Do not repeat a post already made. Already made: ${made.map((post) => `"${post.title}"`).join(', ')}.`,
      `Ideas:\n${ideas.map((idea) => `- ${idea}`).join('\n')}`,
    ].join('\n\n'),
    schema: POSTS_SCHEMA(count),
    read: (value) => readPosts(value, ideas, count),
    signal,
  })
}

export async function askFromCard(brandId: number, card: { kind: string; title: string; body: string }, joined: { kind: string; title: string; body: string }[], signal?: AbortSignal) {
  const say = (c: { kind: string; title: string; body: string }) => `[${c.kind}] ${[c.title, c.body].filter((t) => t.trim()).join(': ')}`
  const idea = card.title.trim() || shortLabel(card.body)
  return askJson({
    brandId,
    slice: SLICE,
    task: 'canvas-write-from',
    prompt: [
      'Write one post from this card on the planning board. Use what the cards joined to it say, too.',
      ...POST_RULES,
      `The card:\n${say(card)}`,
      joined.length ? `Cards joined to it:\n${joined.map((c) => `- ${say(c)}`).join('\n')}` : 'No cards are joined to it.',
      `Use this exact idea text: ${idea}`,
    ].join('\n\n'),
    schema: POSTS_SCHEMA(1),
    read: (value) => readPosts(value, [idea], 1),
    signal,
  })
}
