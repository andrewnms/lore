# How Lore is built (the contract every build agent follows)

Read `CONTEXT.md` first and use its words in code, UI text and tests. Read `docs/adr/` for the two decisions behind this file.

## Goal

A founder or agency pastes one website link and Lore writes the brand's Lore, finds its rivals and their ads, and drafts the first posts in its Voice. From there the team plans on a Board, makes videos, approves everything in one inbox, schedules posts through Buffer, exports cold email and website files, and sees which posts made money. Claude Code and other agents can work in it through MCP. Nothing goes out without Approve.

The source picture is the friend's six-zone diagram (zones: entry doors, six screens, the brain, the warehouse, the write pipes, the roadmap). V1 builds every zone in the smallest real form. Left out of V1 on purpose: cloud VMs, ClickHouse, Nango or Airbyte syncs, white-label, and anything that fakes engagement (phone farms, bought likes). Never build the last one.

## Stack

- Folder `~/Desktop/system./Lore`, its own git repo. Commit nothing unless Dru asks.
- Tauri 2 + React 18 + TypeScript + Vite, pnpm. Shell copied from Pin Board (`~/Desktop/system./PinBoard`, see its README and `~/.claude/skills/make-tool/references/mac-app.md`). Bundle id `com.dru.lore`, product name `Lore`. Vite port 1430; `pnpm dev --port <N>` for any other.
- Tests: Vitest (`pnpm test`). Types: `pnpm lint` (tsc --noEmit). pnpm 11 (`packageManager` in `package.json`).
- Icons: `@phosphor-icons/react`. No other icon set.

## The spine (built first, by one agent; this section describes what was built)

Read `README.md` for the commands, the measured AI call and the Platform rules.

### Platform (`src/platform/`)

One interface (`src/platform/types.ts`), three implementations, picked once at startup. Code gets it with `platform()` from `src/platform`; tests set it with `startTest()`.

```ts
export interface Platform {
  kind: 'tauri' | 'dev' | 'test'
  sql: {
    select<T = Record<string, unknown>>(query: string, params?: unknown[]): Promise<T[]>
    execute(query: string, params?: unknown[]): Promise<{ rowsAffected: number; lastInsertId: number | null }>
  }
  ai(request: AiRequest): Promise<AiResult>          // runs `claude -p` under the Mac owner's login; request.signal stops it
  aiInfo(): Promise<{ path: string | null; version: string | null }>
  http(request: HttpRequest): Promise<HttpResponse>  // any URL, no CORS: site reading, Buffer, Stripe
  run(program: 'ffmpeg' | 'gh' | 'git' | 'say', args: string[], options?: { cwd?: string; stdin?: string }): Promise<RunResult>
  secrets: { get(name: string): Promise<string | null>; set(name: string, value: string): Promise<void>; remove(name: string): Promise<void> }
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
```

How each newer call is used:

- Stop an AI call: `const stop = new AbortController(); askJson({ ..., signal: stop.signal })`, then `stop.abort()`. The `claude` child is killed and the call resolves `{ ok: false, error: 'stopped' }` (`AI_STOPPED` in `src/platform/claude.ts`); `askJson` returns `error: 'stopped'` and still writes a Receipt (not ok, output "Stopped").
- `await platform().files.readBytes('studio/3/clip.mp4')`: the bytes, or null when the file is missing.
- `<video src={await platform().files.url(path)} />`: a URL an `<img>`, `<video>` or `<audio>` can load. Tauri: the asset protocol (`convertFileSrc`), scoped to the data folder. Dev: `/__lore/file?path=`, which serves only files inside that port's `.dev-data/<port>/`, with the content type and Range (video seeks).
- `await platform().files.homeDir()`: `/Users/<name>`, for paths like `~/Library/Application Support/Stack/library` (read-only in the Mac app).
- `await platform().files.pickFolder()`: a folder the person picked in a dialog, or null (always null in dev; type a path there).
- `await platform().reveal(path)`: shows the file or folder in Finder (dev: `open -R` through the bridge).
- `await platform().openUrl(url)`: http(s) opens in the browser (dev: a new tab); a local path or `file://` URL opens in its Mac app (dev: `open` through the bridge).
- `await platform().copy(text)`: writes the clipboard (Tauri: clipboard-manager plugin; dev: `navigator.clipboard.writeText`). Lore never reads the clipboard.
- `await platform().which('node')`: the full path of `node` on the login shell's PATH, or null.
- Tests: `fake.calls.revealed` and `fake.calls.copied` record `reveal` and `copy`; `files.homeDir()` is a fresh temp folder; `pickFolder()` is null; `which('node')` is `/fake/node`; a fake `ai` answer may be an async function, and an aborted signal resolves it as stopped.

- `HttpRequest`: `{ url; method?; headers?; body?: string; responseType?: 'text' | 'bytes'; timeoutMs? }`. `HttpResponse`: `{ ok; status; url; headers; text; bytes: Uint8Array | null }`. `RunResult`: `{ code; stdout; stderr; ms }`.
- SQL: `?` placeholders, one statement per call, booleans as 0/1. File paths are relative to the data folder unless absolute.
- `tauri.ts`: the real app. SQL through `tauri-plugin-sql` (`lore.db` in `~/Library/Application Support/com.dru.lore/`, the same folder as `dataDir()`). `ai`, `run`, `which` and secrets are Rust commands (`src-tauri/src/lib.rs`); each `ai` call carries an id, and `claude_stop(id)` kills that child. Capabilities: `http` reaches any http or https address; `fs` reads and writes the data folder and temp, and only reads `$HOME/Library/Application Support/Stack/**`; the asset protocol serves `$APPDATA/**`; `opener` opens URLs and paths under `$HOME`, and reveals; `dialog`; clipboard write only. The Rust commands borrow the login shell's PATH like Pin Board's `engine.rs`. Secrets live in the Keychain (service `com.dru.lore`). The Rust crates are pinned to versions that build on rustc 1.93 (`src-tauri/.cargo/config.toml`); keep the `@tauri-apps/*` npm packages on the same minor versions.
- `dev.ts`: a plain browser tab at `http://localhost:<port>`. Every call goes to `/__lore/<op>` (Vite middleware in `dev/bridge.ts`, implemented by `dev/node-platform.ts` with `node:sqlite`, child processes and `fetch`). Data lives in `.dev-data/<port>/` (gitignored): `lore.db`, `brands/`, `secrets.json`. The bridge also serves `GET /__lore/file?path=` and kills a running `claude` when its request is aborted or its connection closes. `pnpm dev` passes `--bypass-lock`, because Vite 8.4 otherwise allows only one dev server per project.
- `test.ts`: Vitest. In-memory `node:sqlite`, a fake `ai` that answers by `task` (an object is the JSON answer, a string is raw text, a function returns a full `AiResult`), a fake `http` keyed by URL (string body, partial response, or function), a fake `run`, files in a temp folder. `fake.calls` records every ai, http and run call.

`AiRequest`: `{ task: string; prompt: string; system?: string; schema?: object; tools?: ('WebSearch' | 'WebFetch')[]; images?: string[]; model?: 'haiku' | 'sonnet' | 'opus'; timeoutMs?: number; signal?: AbortSignal }`. `images` are absolute paths of pictures the model may look at: each is copied into the AI temp folder, the `Read` tool is allowed for exactly those copies, and the prompt lists them. `AiResult`: `{ ok: boolean; text: string; json: unknown | null; ms: number; costUsd: number | null; error?: string }`; `json` is the schema's structured output, or the JSON found in the text.

The call (measured, `README.md` has the timings): `claude -p --output-format json --no-session-persistence --strict-mcp-config --setting-sources project --disable-slash-commands --permission-mode dontAsk --model <model> --system-prompt <system> --tools <tools> [--allowedTools <tools and image reads>] [--json-schema <schema>]`, prompt on stdin, from an empty `lore-ai` folder in the system temp dir, with the environment cleared to HOME, USER, LOGNAME, SHELL, TMPDIR, LANG and the login PATH. `--bare` was tested and fails ("Not logged in"). Default model `sonnet`, default timeout 120 s. A tiny call takes 2.5 to 4.6 s; with WebFetch about 8 s.

### Core (`src/core/`)

- `db.ts`: `migrate()` runs the core tables, then every slice's `schema.ts` (imported in `src/slices/schemas.ts`, which the spine owns). Each statement must be idempotent (`CREATE TABLE IF NOT EXISTS`, `CREATE INDEX IF NOT EXISTS`); a new column on a live table is its own `ALTER TABLE ... ADD COLUMN` line, and `migrate()` skips it once the column exists. `whereSql()` builds optional filters.
- Core tables (every slice may read them, write them only through core functions). Ids are integers, times are ISO strings in UTC.
  - `brands(id, name, url UNIQUE, created_at, active)`
  - `lore_changes(id, brand_id, file, before, after, reason, source, at)`: the Copy diff history
  - `drafts(id, brand_id, slice, kind, channel, speaker, title, body, payload_json, status, reason, critic_score, created_at, decided_at, scheduled_for, sent_at, external_id)`. `kind`: post, email, page, ad, video, reply, other. `status`: waiting, approved, rejected, scheduled, sent, failed.
  - `receipts(id, brand_id, slice, task, model, input_summary, output_summary, ok, ms, cost_usd, parent_id, at)`
  - `links(id, brand_id, draft_id, url, utm_source, utm_medium, utm_campaign, utm_content, created_at)`
  - `events(id, brand_id, kind, data_json, at)`: anything that happened outside (a click, a sale, a reply, a post's numbers), the closed loop.
  - `rivals(id, brand_id, name, url, why, ad_library_url, created_at, UNIQUE(brand_id, url))`: Drop writes them; Swipes, Outbound and Briefing read them.
- `lore.ts`: a Brand's Lore is four files in `<dataDir>/brands/<brandId>/`: `LORE.md` (Story), `VOICE.md`, `DO_NOT_SAY.md`, `BRAND.lock.json` (`{ logo, colors: [{ name, hex }], fonts: [{ role, family }] }`, read with `readBrandLock`). `readLore(brandId)`, `writeLoreFile(brandId, file, text, reason, source)` (also writes `lore_changes`; returns null when nothing changed), `listLoreChanges`, `loreForPrompt(brandId)`.
- `pictures.ts`: a Brand's own pictures from its website, kept as files `picture-1..4.(png|jpg|webp)` in `<dataDir>/brands/<brandId>/pictures/` (the folder is the record; `none.txt` holds the date a site last had none). `ensureBrandPictures(brand)` reads the home page and two inner pages once, keeps pictures at least 600 by 300, never throws; `brandPictures(brandId)` lists them. The Drop starts it for a new Brand; Videos places them.
- `html.ts`: the pure HTML helpers the Drop and `pictures.ts` share (`tagsNamed`, `absolute`, `innerLinks`, `decodeEntities`, `BROWSER_HEADERS`).
- `ai.ts`: `askJson<T>({ brandId, slice, task, prompt, schema, read, system?, tools?, images?, model?, parentId?, timeoutMs?, signal? })`. Puts the Brand's Lore in the system prompt, calls `platform().ai`, parses with `read(value: unknown): T | null`, writes a Receipt, returns `{ value: T | null, receiptId, error, ms, costUsd }`. Every AI call in every slice goes through it. `read.ts` has `isRecord`, `readString`, `readNumber`, `readEnum`, `readList`, `readJson` for writing `read()`.
- `drafts.ts`: `addDraft`, `getDraft`, `listDrafts({ brandId?, status?, slice?, kind?, channel? })`, `editDraft(id, body, reason?)` (only while waiting; appends the Copy diff under `## Copy diffs` in the Brand's `VOICE.md` and returns the line pairs), `decide(id, 'approved' | 'rejected', reason?)`, `reopenDraft(id)` (an approved or rejected Draft goes back to waiting, its reason and decided time cleared; throws for any other status), `editDraftTitle(id, title: string | null)` (only while waiting; blank becomes null), `countDrafts({ brandId?, status, since? }): Promise<number>` (`since` is an ISO time, matched against the Draft's latest step: sent, else decided, else created), `markScheduled(id, when, externalId?)`, `markSent(id, externalId?)`, `markFailed(id, reason)`. `assertApproved(id)` returns the Draft or throws unless its status is approved, scheduled or failed (a retry): every send or spend calls it first, and the mark functions call it too.
- `links.ts`: `trackedLink(brandId, draftId, url, { source, medium, campaign, content? })` returns the URL with UTM tags and stores it; `content` defaults to `draft-<draftId>` so the Ledger can tie a sale to its Draft. `listLinks`.
- `events.ts` (`addEvent(brandId, kind, data, at?)`, `listEvents`), `receipts.ts` (`addReceipt`, `getReceipt`, `listReceipts`), `rivals.ts` (`addRival` idempotent per Brand and URL, `listRivals`, `removeRival`).
- `brands.tsx`: `listBrands`, `getBrand`, `addBrand({ name, url: string | null, activate?: boolean })` (idempotent per URL; `url: null` is a Brand with no website, stored under an internal key `lore://no-site/<random>`, so never idempotent; `activate` defaults to true), `brandSite(brand): string | null` (the website, or null for a Brand without one: show this, never `brand.url`), `setActiveBrand`, `activeBrand`, `renameBrand`, and `useBrand()` → `{ ready, brand, brands, setActive, refresh }` under `BrandProvider`.
- `diff.ts`: `lineDiff(before, after)` → `{ before, after }` line pairs. `url.ts`: `normalizeUrl`. `secrets.ts`: `SECRET_NAMES.buffer` (`buffer_token`) and `SECRET_NAMES.stripe` (`stripe_token`). `testing.ts`: `startTest(options)`, `startTestWithBrand(options)`.

### App shell (`src/app/`)

- One window with an overlaid title bar. A labelled left rail with the crescent mark and the spaced wordmark at the top, the screens (Today, Ideas, Plan, Videos, Money, Check with ⌘1 to ⌘6, then Calendar, Jobs, Lore, Settings) with a kinetic pill on the active one, and the arches painting faint at its foot. A top bar holds the Brand pills, a "+" pill to add a Brand, and the date. The shell is `src/app/App.tsx` and `src/app/Nav.tsx`; `docs/look.md` describes the look.
- Screens come from `src/slices/index.ts`: `{ id, title, job, place: 'full' | 'rail' | 'send' | 'below', shortcut?, icon, dark?, Screen }`, `Screen` lazy, its props `{ go(id: ScreenId) }`. Each Screen sits in an error boundary, so one broken slice does not take the app down. The Send screen is two tabs: Calendar (`social`) and Outbound (`outbound`). Studio is always dark.
- The Start screen (`drop`) fills the window, with no rail and no top bar, when there is no Brand yet: the mark and wordmark on top, "Who are you?" in the tall serif, the type-in plate, and the arches and citadel paintings low at the sides. From the "+" pill it opens inside the normal frame without the large paintings (Esc closes it when a Brand exists). ⌘, still reaches Settings.
- Settings (spine owns): the `claude` path and version found, a Test button that runs a real tiny call and shows its time, the Buffer and Stripe tokens (saved to secrets, shown only by their last four characters), and Light, Dark or Match the Mac.
- The window remembers its size (`tauri-plugin-window-state`). The last screen is remembered in `localStorage`.

### UI kit (`src/ui/`)

`tokens.css`, `ui.css` and `index.tsx`. Open `http://localhost:<port>/#kit` to see the small pieces; the designed screens themselves are the best guide.

Layout: `Scene` (a full screen: the serif page header from `ScreenInfo` with the citadel in its right margin, its children as the body, `dock` the plate at the bottom, `chips` the top right), `Plate` (the white card every block sits on, with an optional icon, a sentence-case heading and a quiet control), `Carousel` (a row of panels, one in the middle; arrow keys, the wheel and a click move it; `shape="phone"` for tall panels), `Card` (what a panel shows), `Dock` (`side` for helpers or facts, `headline`, and the buttons as children), `Meta` (facts as a label over a value), `Helpers` and `Helper` (small text actions), `Rows` and `Row` (a plate list of names to pick from), `List`, `Ask` (the type-in plate with its Seal button), `Note`, `Chip`, and `Page` (a plain scrolling page with a serif title, for Settings-like screens).

Pieces: `Button` (primary is the Seal button: dark with a glowing dot and a short sans label; quiet is white with a hairline; danger is drift red; `size="big"` for the main button; optional `icon` and `kbd`), `Field`, `TextArea`, `Select`, `Panel`, `Sheet`, `Square`, `Tag`, `Empty`, `Working`, `ErrorNote`, `Diff` (the Copy diff), `Kbd`, `Table`, `Tabs`, `Score`, `Sparkline`, `Bar`, `BigNumber`, `Prose` (Markdown), `PixelBadge`, `Receipt` (the proof pill).

Slices do not restyle the kit; they compose it and add layout CSS in their own folder. Colours, type sizes and space are CSS variables in `tokens.css`; use them, never raw values.

### The look

Read `docs/look.md` and `docs/screens.md` before you touch a screen. They are short and they win over anything older in this file. In brief:

- The look is the product's original brand (the kit is kept outside this repo): warm ivory ground, content on white plates, two fonts only (the clean sans for everything read or pressed, the serif for the one page title; `docs/look.md` rule 2), no eyebrows, a colour budget of 88 / 8 / 4, and one Seal button per screen. The rail, the top bar and the plates are already built.
- Every screen must pass the 12-year-old test: they can say what it is for, do its one job, and know where to go next.
- One center, one headline, one Seal button, helpers small beside them. Sentence case everywhere; nothing is uppercase but the LORE wordmark.
- Lore decides the path; the person says yes. Every end state names the next step.
- Each designed screen is already in its slice's `index.tsx` with `SAMPLE` data. Keep its layout; wire real data into it; add the working, empty and error states in the same shape.

Read once before styling: `~/.claude/skills/therapy-design/SKILL.md` (layout and calm), `~/.claude/skills/emil-design-eng/SKILL.md` (feel and states), `~/.claude/skills/design-taste-frontend/SKILL.md` (last pass, look at the screenshot and fix).

### Test data

`pnpm seed -- --port <your port>` creates the "Team Brain" Brand (https://team-brain.com) in that port's dev database with a real starter Lore, 3 Rivals (Notion, Attio, Superhuman Docs) with Meta Ad Library links, and 3 waiting Drafts from the `drop` slice (an X post, a LinkedIn post as the Founder, a cold email). It is safe to run again. The files are in `dev/seed/team-brain/`, written by one real `askJson` call (`dev/write-seed-lore.ts`).

## Slices (built in parallel after the spine)

Each slice owns `src/slices/<id>/` and nothing else. Inside it: `index.tsx` (the Screen), `schema.ts`, its logic files, `*.test.ts`, and a short `README.md` (what it does, what it reads and writes, what is not done). Table names start with the slice id (`swipes_items`).

| id | Screen | Diagram card | One-line job |
|---|---|---|---|
| `drop` | Drop (full window) | 10-second onboarding, 1-URL drop | Paste a link; get the Brand's first Lore, three Rivals with their ads, and a first Copy diff |
| `briefing` | Briefing ⌘1 | Morning Briefing | One list of what needs a decision today, across Brands, plus the quiet rail of what the agents ran |
| `swipes` | Swipes ⌘2 | Ad & Creator Swipe Library | Save Swipes, read their Teardown, follow Rivals' ads, find Outliers and Buying signals |
| `canvas` | Board ⌘3 | Canvas <-> Bulk Tables | A Board of cards and lines that flips into a Table; Sample-of-3 before making many |
| `studio` | Studio ⌘4 | Video & Ad Studio | Turn an idea into a 9:16 reel: script in Voice, scenes, captions, safe zones, a Critic score, an MP4 |
| `ledger` | Ledger ⌘5 | Revenue Attribution | Tie sales to Posts through Tracked links; ask a question and get a number with its receipt, or Unknown |
| `approve` | Approve ⌘6 | Approve & Portals | The one inbox: J/K to move, E to edit, ⌘Enter to approve; a Client review page export |
| `social` | Send | 13-network multi-voice scheduler | The calendar; one launch fanned out per Speaker and Channel; approved Posts scheduled through Buffer |
| `outbound` | Send (tabs) | Paid cohorts, cold email, CMS & AI search | Cold email Sequences (export for Instantly), ad Cohorts (export for the ad managers), website and AI-search files (llms.txt, JSON-LD, MDX, an optional GitHub PR through `gh`) |
| `playbooks` | Playbooks | Skill packs, headless agents | Playbooks as SKILL.md packs run with the Brand's Lore; a `lore` MCP server and CLI so Claude Code can read Lore and add Drafts |

## The four states of every screen, in this look

Build each one from the kit, in the same frame as the designed screen. Do not invent a new layout for a state.

- **Done** (the designed frame): `Scene` with plates, a `Carousel` or `Rows` in the middle and a `Dock` with one headline and one Seal button.
- **Empty**: the same `Scene`; the middle is `Empty` (a short sans line, such as "All checked"); the Dock's headline says the next step and its button goes there.
- **Working**: keep the frame. The Dock's headline says in plain words what Lore is doing right now ("Reading team-brain.com"), `Working` sits in the Dock's side, and the main button is disabled or becomes Stop. When there are several workers, each gets a small plate with its own line of progress.
- **Error**: keep the frame. The Dock's headline says what went wrong in plain words; the main button tries again; an `ErrorNote` with the detail sits in the Dock's side.
- **A deeper view** (editing one thing, a long list, a table, settings for the screen): a `Page` (a plain scrolling page with a big title) opened from a helper or from the middle panel, with Back in its actions and Esc going back. Never a pop-up, never a second big thing beside the center.
- **A choice the person must make** (the three samples, "is this you?"): its own `Scene`, with the things to judge as plates or panels and Yes and No in the Dock, like Check.

A 12-year-old test for each state: can they say what is happening, and what to press?

## Keeping the Dock light

- At most four helpers in a Dock. Count them.
- Facts (`Meta`) or helpers in the Dock's side, not both, once there are more than two of either.
- An action that is not about the thing in the middle (another Brand, a Client, a setting) is a `Chip` at the top right, at most two Chips, or it lives on a `Page`.
- Esc inside a screen: listen on `document` (not `window`) and call `event.preventDefault()` when you handle it, so the shell does not also act on it.

## What slices share (so ten agents agree without talking)

Slices never import each other. They meet only in the core tables.

- **Drafts** are the hand-off. Anything a slice makes that should go out is `addDraft` with status waiting, the slice id, a `kind`, and in `payload_json` whatever the owning slice needs later. Check (`approve`) decides. Calendar (`social`) sends approved posts. Emails (`outbound`) exports approved emails and ads.
- **Draft payload fields other slices may read** (all optional): `why` (one plain sentence on where it came from), `fromSwipeId`, `fromIdea`, `videoPath`, `sequenceStep`, `cohort`.
- **Events** (`addEvent(brandId, kind, data)`):
  - `sale`: `{ amount: number (dollars), currency: string, draftId: number | null, source: "stripe" | "csv", externalId: string }`. Written by `ledger`. `draftId` null means "can't trace".
  - `winner`: `{ draftId: number, amount: number }`. Written by `ledger`. Read by `canvas` and `briefing`.
  - `post_stats`: `{ draftId: number, views?: number, likes?: number, clicks?: number }`. Written by `social` when Buffer gives numbers.
- **Another slice's tables**: read-only, and only after checking `sqlite_master` that the table exists (that slice may not be built yet, or may be empty). Never write to them.
- **Esc inside a screen**: the shell skips Escape when `event.defaultPrevented`. A Page that handles Esc listens on `document` (it runs before the shell's `window` listener) and calls `event.preventDefault()`.
- **Going to another screen**: `go(id)` from the screen props (`briefing`, `swipes`, `canvas`, `studio`, `ledger`, `approve`, `send`, `playbooks`, `settings`, `drop`).

## Rules for every build agent

1. Edit only your own folder. The spine owns `src/app`, `src/core`, `src/platform`, `src/ui`, `dev/`, `src-tauri/`, `package.json` and every config file. If you need something there (a core function, a dependency, a Rust command), do not add it: write it in `src/slices/<id>/NEEDS.md` and say it in your report.
2. Every AI call goes through `askJson` with a `read()` parser. Every send or spend calls `assertApproved` first. Every outbound link is a `trackedLink`.
3. Test the hard part first, alone: run the real AI prompt through the dev bridge (or a tiny script) on the real test input and read what comes back, before the screen exists.
4. Run your screen in your own dev server, `pnpm dev --port <your port>` in the background (ports below; `pnpm seed -- --port <your port>` gives you the Team Brain Brand), and drive it with ego lite (`ego-browser skill`, then follow it). Use a real input from start to finish. Save screenshots of the empty, working, done and error states to `docs/shots/<id>/`. Stop your dev server when done.
5. `pnpm lint` must show no errors in your folder (other slices may be mid-build; grep for your path). `pnpm test src/slices/<id>` must pass.
6. Test Brand: `https://team-brain.com`. A second, smaller one when a slice needs variety: pick a real small business site.
7. No API keys in code. Tokens come from `platform.secrets`. If a real account is needed to finish (Buffer, Stripe), build it fully, test it against the real API's documented shapes with fixtures, and say plainly in the report what could not be tried live.
8. Plain words in the UI. Use the CONTEXT.md terms. Client code carries no prose comments.
9. Report back in under 200 words: what works (with the screenshot paths), what does not, NEEDS, and the exact commands you ran to check it.

Dev ports: drop 1431, briefing 1432, swipes 1433, canvas 1434, studio 1435, ledger 1436, approve 1437, social 1438, outbound 1439, playbooks 1440. The spine uses 1430.

## What the browser preview hides (found on 2026-12-03, try these in the built app)

- The Mac app refuses hidden files (a name that starts with a dot) inside its data folder. Never write one; `studio` once wrote `.keep` and no video could be made.
- Claude's structured answers sometimes come back garbled: a stray character before a heading, or a whole long field as one word. `askJson` asks once more when `read()` returns null, so every `read()` must reject an answer that only looks right by type (see `readLoreFile` in `src/slices/drop/drop.ts`).
- A column list that is centred with `justify-content: center` cuts off its top rows when it overflows. `.ui-list` centres with `margin-block: auto` on the child instead.
- A check in the browser preview is not a check of the Mac app. After a change to files, programs or network, run `pnpm tauri build --bundles app` and try it in `/Applications/Lore.app`.
- A blank Mac app window is not always the app's fault. On 2026-12-03 every web-view app on the Mac (Lore, Stack, Lean) opened blank: macOS kept ending the page's drawing helper as "unresponsive", so the page reloaded for ever. The helper was waiting on the Mac's sound service, which had become slow. Check before you debug the code: `/usr/bin/log show --last 20s --predicate 'process == "lore" AND eventMessage CONTAINS "became unresponsive"'` (write `/usr/bin/log`, because `log` alone is a zsh word), then `time osascript -e 'output volume of (get volume settings)'`. Over 3 seconds means the sound service needs a restart (`killall coreaudiod` with admin rights); after that the app draws at once.
