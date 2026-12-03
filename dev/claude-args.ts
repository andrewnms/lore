import { writeFileSync } from 'node:fs'
import { claudeArgs, claudeStdin } from '../src/platform/claude.ts'

const request = { task: 'settings-test', prompt: 'Reply with only the word: ready', model: 'sonnet' as const }
writeFileSync(process.argv[2], JSON.stringify({ args: claudeArgs(request), stdin: claudeStdin(request) }))
