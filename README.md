# Lore

**Your marketing lives in ten tabs, and none of them know how you sound.**

Lore is a Mac app that reads your website once, learns how you talk, then plans, writes and checks your posts with you. Nothing goes out without your yes.

![Lore's Today screen](docs/shots/clean/01-today.png)

## It's Sunday night and you're doing marketing again

You've got post ideas in one doc and sales in a spreadsheet. A scheduler in a third tab. And a chat window where you explain your brand from scratch, again, because it forgot.

You're not bad at marketing. Your tools just don't talk to each other, so you end up being the glue.

## So I built one place for it

1. **Paste your website.** Lore reads it and writes down your story, your voice and the words you never say.
2. **Save posts you like.** Lore takes each one apart and writes one like it, in your voice.
3. **Say yes or no.** Every post waits for you. Say no with a reason and Lore remembers it next time.
4. **See what made money.** Bring in your sales and Lore ties them to the posts that made them. When it can't tell, it says "Can't trace" and doesn't guess.

<p>
  <img src="docs/shots/clean/06-check.png" width="49%" alt="Check: say yes or no to a post" />
  <img src="docs/shots/clean/05-money.png" width="49%" alt="Money: sales tied to posts" />
</p>
<p>
  <img src="docs/shots/clean/04-videos.png" width="49%" alt="Videos: a short video with its checklist" />
  <img src="docs/shots/clean/12-start.png" width="49%" alt="Start: paste your website" />
</p>

There's more inside: a week planner, short videos graded on a 12-point checklist, cold emails and ads, a posting calendar, and jobs like "watch our rivals". The [list of screens](docs/screens.md) has each one's single job.

## It runs on your Mac, on your own Claude

- **No API key.** Every bit of writing runs through the Claude Code you're already signed in to.
- **Your data stays put.** One SQLite file and a folder of plain text files on your Mac.
- **You approve everything.** Lore never posts or sends on its own.

## Run it

You need a Mac, [Node](https://nodejs.org) 22.5 or newer, [pnpm](https://pnpm.io), and [Claude Code](https://claude.com/claude-code) signed in. Building the Mac app also needs [Rust](https://rustup.rs).

```bash
pnpm install
pnpm dev
```

That opens Lore in a browser tab at `http://localhost:1430`. To build the real app:

```bash
pnpm tauri build --bundles app
```

It lands in `src-tauri/target/release/bundle/macos/Lore.app`.

## Where it stands

This is a V1 that one person uses. All twelve screens are built and walked end to end, with 307 tests. Two things have never been tried against the real service: posting through Buffer and reading sales from Stripe.

## How it's built

Tauri 2, React and TypeScript. Each screen is one folder in `src/slices`, and everything outside the app (files, the database, Claude) goes through one small interface, so the same code runs in the Mac app and in a browser tab.

- [Developer notes](docs/development.md): commands, the Claude call, how a screen plugs in
- [The build contract](docs/build.md)
- [The look](docs/look.md)
- [The glossary](CONTEXT.md)

## Where it came from

Lore started as a friend's idea and brand kit. I built this V1 to see it run. The name, the logo and the paintings are theirs, so please don't reuse them.
