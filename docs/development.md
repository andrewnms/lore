# Developer notes

How Lore is put together, for anyone changing it. The build contract is `docs/build.md`, the look is `docs/look.md`, and the app's own words are in `CONTEXT.md`.

## Commands

```bash
pnpm install
pnpm dev                      # http://localhost:1430, data in .dev-data/1430/
pnpm dev --port 1433          # any other port gets its own .dev-data/1433/
pnpm seed -- --port 1433      # adds the "Team Brain" Brand, its Lore, 3 Rivals, 3 waiting Drafts (safe to run again)
pnpm lint                     # tsc --noEmit
pnpm test                     # Vitest; pnpm test src/slices/<id> for one slice
pnpm tauri build --bundles app
```

The app lands in `src-tauri/target/release/bundle/macos/Lore.app`. Its data lives in `~/Library/Application Support/com.dru.lore/` (`lore.db`, `brands/<id>/`), tokens in the Keychain under `com.dru.lore`.

The dev tab is the same app on a Vite bridge (`dev/bridge.ts`): SQLite through `node:sqlite`, `claude` and programs through child processes, `fetch` with no CORS. Open it in a plain browser tab. With no Brand the Start screen fills the window; seed first if your slice needs one.

## The AI call

Every call runs `claude -p` under the login of whoever owns the Mac. No API key exists anywhere. Measured on 2026-12-03, Claude Code 2.1.326, from an empty temp folder:

```bash
claude -p --output-format json --no-session-persistence --strict-mcp-config \
  --setting-sources project --disable-slash-commands --permission-mode dontAsk \
  --model sonnet --system-prompt "<system>" --tools "<listed tools or empty>" \
  [--allowedTools WebFetch,WebSearch,Read(//abs/image.png)] [--json-schema '<schema>'] < prompt.txt
```

| Call | Time | Cost (notional) |
| --- | --- | --- |
| Plain `claude -p --output-format json --model sonnet` (loads your own plugins, CLAUDE.md, MCP) | 7.2 s | $0.18 |
| `--bare` | fails: "Not logged in" (skips the Keychain login) | |
| Chosen flags, tiny prompt, Finder-like clean env | 2.5 to 4.6 s | $0.002 |
| Chosen + `--json-schema` | 2.5 s | $0.005 |
| Chosen + `WebFetch` of team-brain.com + schema | 8.2 s | $0.01 |
| Chosen + one image through `Read` | 3.9 s | $0.006 |
| Seed Lore: WebFetch + WebSearch, six-field schema | 45 s | $0.10 |

No hook ran and no user plugin, skill, MCP server or CLAUDE.md loaded (checked in the `stream-json` init event). The prompt goes in on stdin. The environment is cleared down to HOME, USER, LOGNAME, SHELL, TMPDIR, LANG and the login shell's PATH. Images are copied into the temp folder first, because Claude Code refuses to read paths with a folder name ending in a dot.

`src/platform/claude.ts` builds the flags once for every platform. To run the real call through the Rust command:

```bash
pnpm exec tsx dev/claude-args.ts /tmp/lore-args.json
cd src-tauri && LORE_ARGS_FILE=/tmp/lore-args.json cargo test --lib -- --ignored --nocapture
```

## Platform rules

- Code reaches the outside only through `platform()` from `src/platform`: `sql`, `ai`, `http`, `run` (ffmpeg, gh, git, say), `secrets`, `files` (`readText`, `writeText`, `readBytes`, `writeBytes`, `list`, `url`, `homeDir`, `pickFolder`, `dataDir`), `openUrl`, `reveal`, `copy`, `which('node')`. Never `fetch`, `invoke`, `navigator.clipboard` or `node:*` in a slice. `docs/build.md` has one line on how each is called.
- Stop an AI call by passing `signal` from an `AbortController` to `askJson`; the `claude` child is killed, the result's `error` is `'stopped'`, and the Receipt says "Stopped".
- Show a saved picture, video or voice with `<img src={await platform().files.url(path)}>`. In the dev tab that is `/__lore/file?path=…`, which serves only files in that port's data folder, with Range for video.
- SQL uses `?` placeholders, one statement per call. Booleans are stored as 0/1.
- File paths are relative to the data folder (`brands/3/LORE.md`) unless absolute.
- Every AI call goes through `askJson` (`src/core/ai.ts`) with a `read()` parser; the helpers in `src/core/read.ts` cover most shapes. Every send or spend calls `assertApproved` first. Every outbound link is a `trackedLink`.
- Tests call `startTest({ ai, http })` or `startTestWithBrand()` from `src/core/testing.ts`: in-memory SQLite, a fake `ai` keyed by `task`, fake `http` keyed by URL, files in a temp folder, migrations already run.

## How a slice plugs in

The spine registered all ten slices in `src/slices/index.ts` (title, rail place, shortcut, icon, lazy screen) and `src/slices/schemas.ts`. A slice owns only `src/slices/<id>/`:

- `index.tsx`: the default export is the Screen. It gets `{ go }` to move to another screen (`go('approve')`, `go('briefing')`). Build it from `src/ui` (`Page`, `Button`, `Empty`, `Working`, `ErrorNote`, `Table`…) and read the Brand with `useBrand()`.
- `schema.ts`: `export const schema: string[]`, each statement idempotent (`CREATE TABLE IF NOT EXISTS <id>_…`, `CREATE INDEX IF NOT EXISTS …`). `migrate()` runs it after the core tables on every start.
- `README.md`, `*.test.ts`, and `NEEDS.md` for anything the spine must add.

Social and outbound share the Send screen as two tabs. Studio always shows dark.
