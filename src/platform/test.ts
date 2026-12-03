import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { nodeFiles, sqliteSql } from '../../dev/node-platform'
import { jsonInText, stoppedAi } from './claude'
import type { AiRequest, AiResult, HttpRequest, HttpResponse, Platform, RunProgram, RunResult } from './types'

export type FakeAnswer = unknown | ((request: AiRequest) => AiResult | Promise<AiResult>)
export type FakeHttp = string | Partial<HttpResponse> | ((request: HttpRequest) => Partial<HttpResponse>)

export interface TestOptions {
  ai?: Record<string, FakeAnswer>
  http?: Record<string, FakeHttp>
  run?: (program: RunProgram, args: string[]) => Partial<RunResult>
  secrets?: Record<string, string>
}

export interface TestPlatform extends Platform {
  calls: {
    ai: AiRequest[]
    http: HttpRequest[]
    run: { program: RunProgram; args: string[] }[]
    opened: string[]
    revealed: string[]
    copied: string[]
  }
}

function fakeAi(answer: FakeAnswer | undefined, request: AiRequest): AiResult | Promise<AiResult> {
  if (answer === undefined) return { ok: false, text: '', json: null, ms: 1, costUsd: null, error: `No fake answer for task ${request.task}` }
  if (typeof answer === 'function') return (answer as (request: AiRequest) => AiResult | Promise<AiResult>)(request)
  if (typeof answer === 'string') return { ok: true, text: answer, json: jsonInText(answer), ms: 1, costUsd: 0 }
  return { ok: true, text: JSON.stringify(answer), json: answer, ms: 1, costUsd: 0 }
}

function fakeHttp(fixture: FakeHttp | undefined, request: HttpRequest): HttpResponse {
  const base: HttpResponse = { ok: true, status: 200, url: request.url, headers: {}, text: '', bytes: null }
  if (fixture === undefined) return { ...base, ok: false, status: 404, text: `No fixture for ${request.url}` }
  if (typeof fixture === 'string') return { ...base, text: fixture }
  const response = { ...base, ...(typeof fixture === 'function' ? fixture(request) : fixture) }
  return { ...response, ok: response.status >= 200 && response.status < 300 }
}

export function testPlatform(options: TestOptions = {}): TestPlatform {
  const dataDir = mkdtempSync(join(tmpdir(), 'lore-test-'))
  const home = mkdtempSync(join(tmpdir(), 'lore-test-home-'))
  const secrets = new Map(Object.entries(options.secrets ?? {}))
  const calls: TestPlatform['calls'] = { ai: [], http: [], run: [], opened: [], revealed: [], copied: [] }
  return {
    kind: 'test',
    calls,
    sql: sqliteSql(':memory:'),
    async ai(request) {
      calls.ai.push(request)
      const signal = request.signal
      if (signal?.aborted) return stoppedAi(0)
      if (!signal) return fakeAi(options.ai?.[request.task], request)
      return Promise.race([
        Promise.resolve(fakeAi(options.ai?.[request.task], request)),
        new Promise<AiResult>((resolve) => signal.addEventListener('abort', () => resolve(stoppedAi(1)), { once: true })),
      ])
    },
    aiInfo: async () => ({ path: '/fake/claude', version: 'test' }),
    async http(request) {
      calls.http.push(request)
      return fakeHttp(options.http?.[request.url], request)
    },
    async run(program, args) {
      calls.run.push({ program, args })
      return { code: 0, stdout: '', stderr: '', ms: 1, ...options.run?.(program, args) }
    },
    secrets: {
      get: async (name) => secrets.get(name) ?? null,
      set: async (name, value) => void secrets.set(name, value),
      remove: async (name) => void secrets.delete(name),
    },
    files: { ...nodeFiles(dataDir), homeDir: async () => home },
    async openUrl(url) {
      calls.opened.push(url)
    },
    async reveal(path) {
      calls.revealed.push(path)
    },
    async copy(text) {
      calls.copied.push(text)
    },
    which: async () => '/fake/node',
  }
}
