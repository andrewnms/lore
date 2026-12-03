import { askJson } from '../../core/ai'
import { editDraft, getDraft, type Draft } from '../../core/drafts'
import { isRecord, readString } from '../../core/read'
import { channelName, kindWord } from './words'

export const REWRITES = {
  shorter: {
    label: 'Make it shorter',
    working: 'Making it shorter',
    reason: 'Made it shorter',
    asked: 'You asked for shorter',
    ask: 'Make it clearly shorter: about half its length or less. Cut the weakest lines first and keep the strongest one.',
  },
  friendlier: {
    label: 'Make it friendlier',
    working: 'Making it friendlier',
    reason: 'Made it friendlier',
    asked: 'You asked for friendlier',
    ask: 'Make it warmer and friendlier, like a person talking to someone they like. Keep it about the same length.',
  },
  plain: {
    label: 'Less like an ad',
    working: 'Making it sound less like an ad',
    reason: 'Made it sound less like an ad',
    asked: 'You asked for less like an ad',
    ask: 'Make it sound less like an ad: no hype, no sales push, no exclamation marks. Say it the way a person shares something useful with a friend. Keep it about the same length.',
  },
} as const

export type RewriteKind = keyof typeof REWRITES

export interface Rewrite {
  body: string
  change: string | null
}

export const REWRITE_SCHEMA = {
  type: 'object',
  properties: {
    body: { type: 'string', description: 'The whole new text, ready to go out' },
    change: { type: 'string', description: 'One short plain sentence on what changed' },
  },
  required: ['body', 'change'],
}

export function readRewrite(value: unknown): Rewrite | null {
  if (!isRecord(value)) return null
  const body = readString(value.body)
  if (!body) return null
  const clean = body.replace(/^```[a-z]*\n?|\n?```$/g, '').replace(/^"([\s\S]*)"$/, '$1').trim()
  if (!clean) return null
  return { body: clean, change: readString(value.change, 300) }
}

export function rewritePrompt(draft: Draft, how: RewriteKind): string {
  const what = [kindWord(draft.kind).toLowerCase(), draft.channel ? `for ${channelName(draft.channel)}` : ''].filter(Boolean).join(' ')
  return [
    `Rewrite this ${what}. ${REWRITES[how].ask}`,
    'Keep it true: keep every fact, number, price, name and link that stays in, and add no claim that is not in the draft or the Lore. Keep placeholders such as [First name] exactly as they are.',
    "Write in the Brand's Voice and never use anything on its Never-say list.",
    'Put the whole new text in "body" as plain text with the same kind of line breaks, no Markdown, no quotes around it. Put one short plain sentence on what you changed in "change".',
    draft.title ? `Its title, for context only (do not rewrite it): ${draft.title}` : '',
    `<draft>\n${draft.body}\n</draft>`,
  ]
    .filter(Boolean)
    .join('\n\n')
}

export async function rewriteDraft(id: number, how: RewriteKind): Promise<{ draft: Draft; change: string | null }> {
  const draft = await getDraft(id)
  if (!draft) throw new Error('That one is gone')
  const result = await askJson({
    brandId: draft.brandId,
    slice: 'approve',
    task: `rewrite-${how}`,
    prompt: rewritePrompt(draft, how),
    schema: REWRITE_SCHEMA,
    read: readRewrite,
  })
  if (!result.value) throw new Error(result.error ?? 'Lore gave back nothing to use')
  await editDraft(id, result.value.body, REWRITES[how].reason)
  return { draft: { ...draft, body: result.value.body }, change: result.value.change }
}
