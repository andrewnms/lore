export type AiTool = 'WebSearch' | 'WebFetch'
export type AiModel = 'haiku' | 'sonnet' | 'opus'

export interface AiRequest {
  task: string
  prompt: string
  system?: string
  schema?: object
  tools?: AiTool[]
  images?: string[]
  model?: AiModel
  timeoutMs?: number
  signal?: AbortSignal
}

export interface AiResult {
  ok: boolean
  text: string
  json: unknown | null
  ms: number
  costUsd: number | null
  error?: string
}

export interface AiInfo {
  path: string | null
  version: string | null
}

export interface HttpRequest {
  url: string
  method?: string
  headers?: Record<string, string>
  body?: string
  responseType?: 'text' | 'bytes'
  timeoutMs?: number
}

export interface HttpResponse {
  ok: boolean
  status: number
  url: string
  headers: Record<string, string>
  text: string
  bytes: Uint8Array | null
}

export type RunProgram = 'ffmpeg' | 'gh' | 'git' | 'say'

export interface RunResult {
  code: number
  stdout: string
  stderr: string
  ms: number
}

export interface SqlResult {
  rowsAffected: number
  lastInsertId: number | null
}

export interface Platform {
  kind: 'tauri' | 'dev' | 'test'
  sql: {
    select<T = Record<string, unknown>>(query: string, params?: unknown[]): Promise<T[]>
    execute(query: string, params?: unknown[]): Promise<SqlResult>
  }
  ai(request: AiRequest): Promise<AiResult>
  aiInfo(): Promise<AiInfo>
  http(request: HttpRequest): Promise<HttpResponse>
  run(program: RunProgram, args: string[], options?: { cwd?: string; stdin?: string }): Promise<RunResult>
  secrets: {
    get(name: string): Promise<string | null>
    set(name: string, value: string): Promise<void>
    remove(name: string): Promise<void>
  }
  files: {
    dataDir(): Promise<string>
    readText(path: string): Promise<string | null>
    writeText(path: string, text: string): Promise<void>
    writeBytes(path: string, bytes: Uint8Array): Promise<void>
    list(dir: string): Promise<string[]>
    readBytes(path: string): Promise<Uint8Array | null>
    url(path: string): Promise<string>
    homeDir(): Promise<string>
    pickFolder(): Promise<string | null>
  }
  openUrl(url: string): Promise<void>
  reveal(path: string): Promise<void>
  copy(text: string): Promise<void>
  which(program: 'node'): Promise<string | null>
}
