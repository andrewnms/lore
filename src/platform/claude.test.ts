import { describe, expect, it } from 'vitest'
import { claudeArgs, claudeStdin, readClaudeOutput } from './claude'

describe('claude call', () => {
  it('allows only the listed tools and the listed image files', () => {
    const args = claudeArgs({ task: 't', prompt: 'p', tools: ['WebFetch'], images: ['/tmp/a.png'], schema: { type: 'object' } })
    expect(args[args.indexOf('--tools') + 1]).toBe('WebFetch,Read')
    expect(args[args.indexOf('--allowedTools') + 1]).toBe('WebFetch,Read(//tmp/a.png)')
    expect(args).toContain('--json-schema')
    expect(args[args.indexOf('--permission-mode') + 1]).toBe('dontAsk')
    expect(claudeStdin({ task: 't', prompt: 'p', images: ['/tmp/a.png'] })).toContain('- /tmp/a.png')
  })

  it('reads structured output, or the JSON inside the text', () => {
    const run = (stdout: string) => ({ code: 0, stdout, stderr: '', ms: 5 })
    expect(readClaudeOutput(run(JSON.stringify({ is_error: false, result: 'x', structured_output: { a: 1 }, total_cost_usd: 0.01 })))).toMatchObject({ ok: true, json: { a: 1 }, costUsd: 0.01 })
    expect(readClaudeOutput(run(JSON.stringify({ is_error: false, result: 'Here: {"a": 2} done' })))).toMatchObject({ ok: true, json: { a: 2 } })
    expect(readClaudeOutput(run(JSON.stringify({ is_error: true, result: 'Not logged in' })))).toMatchObject({ ok: false, error: 'Not logged in' })
    expect(readClaudeOutput({ code: 1, stdout: '', stderr: 'boom', ms: 1 })).toMatchObject({ ok: false, error: 'boom' })
  })
})
