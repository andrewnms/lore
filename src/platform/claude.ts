import type { AiRequest, AiResult, RunResult } from './types'

export const AI_DEFAULT_MODEL = 'sonnet'
export const AI_DEFAULT_TIMEOUT_MS = 120_000
export const AI_STOPPED = 'stopped'
const DEFAULT_SYSTEM = 'You do one task for Lore, a Mac app for growth work. Answer only with what the task asks for.'

export function claudeArgs(request: AiRequest): string[] {
  const images = request.images ?? []
  const tools = [...(request.tools ?? []), ...(images.length ? ['Read'] : [])]
  const allowed = [...(request.tools ?? []), ...images.map((path) => `Read(/${path})`)]
  const args = [
    '-p',
    '--output-format', 'json',
    '--no-session-persistence',
    '--strict-mcp-config',
    '--setting-sources', 'project',
    '--disable-slash-commands',
    '--permission-mode', 'dontAsk',
    '--model', request.model ?? AI_DEFAULT_MODEL,
    '--system-prompt', request.system ?? DEFAULT_SYSTEM,
    '--tools', tools.join(','),
  ]
  if (allowed.length) args.push('--allowedTools', allowed.join(','))
  if (request.schema) args.push('--json-schema', JSON.stringify(request.schema))
  return args
}

export function claudeStdin(request: AiRequest): string {
  const images = request.images ?? []
  if (!images.length) return request.prompt
  return `${request.prompt}\n\nLook at these image files with the Read tool before you answer:\n${images.map((path) => `- ${path}`).join('\n')}`
}

export function jsonInText(text: string): unknown | null {
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  if (start < 0 || end <= start) return null
  try {
    return JSON.parse(text.slice(start, end + 1))
  } catch {
    return null
  }
}

export function readClaudeOutput(run: RunResult): AiResult {
  let parsed: Record<string, unknown> | null = null
  try {
    const value: unknown = JSON.parse(run.stdout)
    if (value && typeof value === 'object') parsed = value as Record<string, unknown>
  } catch {
    parsed = null
  }
  if (!parsed) {
    const error = (run.stderr || run.stdout).trim().slice(0, 500) || `Claude stopped with code ${run.code}`
    return { ok: false, text: '', json: null, ms: run.ms, costUsd: null, error }
  }
  const text = typeof parsed.result === 'string' ? parsed.result : ''
  const costUsd = typeof parsed.total_cost_usd === 'number' ? parsed.total_cost_usd : null
  if (parsed.is_error === true) {
    return { ok: false, text, json: null, ms: run.ms, costUsd, error: text || 'Claude answered with an error' }
  }
  const structured = parsed.structured_output
  return { ok: true, text, json: structured ?? jsonInText(text), ms: run.ms, costUsd }
}

export function failedAi(error: unknown, ms: number): AiResult {
  return { ok: false, text: '', json: null, ms, costUsd: null, error: error instanceof Error ? error.message : String(error) }
}

export function stoppedAi(ms: number): AiResult {
  return failedAi(AI_STOPPED, ms)
}
