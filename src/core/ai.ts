import { platform } from '../platform'
import { AI_STOPPED } from '../platform/claude'
import type { AiModel, AiResult, AiTool } from '../platform/types'
import { loreForPrompt } from './lore'
import { addReceipt } from './receipts'

export interface AskJsonRequest<T> {
  brandId: number | null
  slice: string
  task: string
  prompt: string
  schema: object
  read: (value: unknown) => T | null
  system?: string
  tools?: AiTool[]
  images?: string[]
  model?: AiModel
  parentId?: number | null
  timeoutMs?: number
  signal?: AbortSignal
}

export interface AskJsonResult<T> {
  value: T | null
  receiptId: number
  error: string | null
  ms: number
  costUsd: number | null
}

const SYSTEM = 'You do one task for Lore, a Mac app that does growth work for a Brand. Answer only with what the task asks for, in the JSON shape given.'
const LORE_RULE = "The Brand's Lore follows. Write in its Voice and never use anything on its Never-say list."

const summary = (text: string) => (text.length > 300 ? `${text.slice(0, 299)}…` : text)

export async function askJson<T>(request: AskJsonRequest<T>): Promise<AskJsonResult<T>> {
  const system = [request.system ?? SYSTEM, request.brandId != null ? `${LORE_RULE}\n\n${await loreForPrompt(request.brandId)}` : '']
    .filter(Boolean)
    .join('\n\n')
  const model = request.model ?? 'sonnet'
  const ask = () =>
    platform().ai({
      task: request.task,
      prompt: request.prompt,
      system,
      schema: request.schema,
      tools: request.tools,
      images: request.images,
      model,
      timeoutMs: request.timeoutMs,
      signal: request.signal,
    })
  const read = (answer: AiResult) => (answer.ok && answer.json !== null ? request.read(answer.json) : null)
  let result = await ask()
  let value = read(result)
  if (result.ok && value === null && !request.signal?.aborted) {
    // ponytail: one retry, because a garbled answer is usually fine the second time; more tries if it still slips through
    const again = await ask()
    value = read(again)
    result = { ...again, ms: result.ms + again.ms, costUsd: result.costUsd == null && again.costUsd == null ? null : (result.costUsd ?? 0) + (again.costUsd ?? 0) }
  }
  const error = !result.ok ? (result.error ?? 'The AI call failed') : value === null ? 'The answer was not in the expected shape' : null
  const receiptId = await addReceipt({
    brandId: request.brandId,
    slice: request.slice,
    task: request.task,
    model,
    inputSummary: summary(request.prompt),
    outputSummary: error === AI_STOPPED ? 'Stopped' : summary(error ?? JSON.stringify(value)),
    ok: error === null,
    ms: result.ms,
    costUsd: result.costUsd,
    parentId: request.parentId ?? null,
  })
  return { value, receiptId, error, ms: result.ms, costUsd: result.costUsd }
}
