# playbooks (the Jobs screen)

Give the AI a job. Six built-in Playbooks, each a folder with a `SKILL.md`, run with the Brand's Lore, and a `lore` tool so Claude Code, Cursor or a shell can read Lore and add Drafts.

## Files

- `jobs/<name>/SKILL.md`: the six jobs (rivals, emails, answers, launch, buyers, hiring). Frontmatter: `name`, `job` (the plain name shown), `code`, `tools` (WebSearch, WebFetch), `makes` (Draft kinds it may add), `working` (the Dock line while it runs), `asks` (`- key: question`, asked one at a time). The body has When to use it, What it needs, Steps, What it gives back, Rules.
- `jobs.ts`: parsing, loading (built-in plus `<dataDir>/jobs/<folder>/SKILL.md` made by the person; one with a built-in's name replaces it), the answer schema and `readJobAnswer(job)`, `runJob` (one `askJson` with the SKILL.md as system and the Lore, Rivals, recent sales and the person's answers; Drafts land waiting), runs, and the Connect commands.
- `lore.mjs`: plain Node 22.5+, no dependencies. `node lore.mjs mcp` is the MCP server (JSON-RPC over stdio: initialize, ping, tools/list, tools/call); the other commands are the `lore` CLI. It opens `lore.db` read-only and writes only one thing: a waiting Draft.
- `index.tsx`: the Jobs screen. Rows of jobs, the Dock asks for inputs one at a time, works (Stop aborts the `askJson` and goes back to the list; nothing is saved), then a result Scene (found and made as plates, "Check them" goes to Check). "Last jobs" is a Page of past runs with time and cost from each Receipt; a row reopens its result.

## Reads and writes

- Writes: `playbooks_runs` (one row per run with its answer, Draft ids and Receipt id), Drafts (`slice` "playbooks", payload `why`, `job`, `to`), Receipts (through `askJson`), and `<dataDir>/lore-tools/` (the script and the built-in jobs, written when a Connect helper is pressed).
- Reads: brands, Lore files, rivals, `sale` events, receipts, and `swipes_items` when it exists (MCP only).

## For other AI tools

The data folder is `~/Library/Application Support/com.dru.lore` in the app and `.dev-data/<port>` in dev. "Connect Claude Code" copies:

```bash
claude mcp add lore --scope user -- '<full path of node>' '<dataDir>/lore-tools/lore.mjs' mcp --data '<dataDir>'
```

"Connect Cursor" copies the same as `mcpServers` JSON for `~/.cursor/mcp.json`. Tools: `lore_list_brands`, `lore_get`, `lore_add_draft`, `lore_list_ideas`, `lore_list_receipts`, `lore_list_jobs`, `lore_get_job`. The command line: `alias lore="node '<dataDir>/lore-tools/lore.mjs'"`, then `lore brands`, `lore get <brand>`, `lore job rivals <brand>`, `lore draft <brand> --channel x "text"`.

## Not done

- Results are one `askJson` call; long web jobs take 30 s to a few minutes.
- The Connect commands carry the full path from `platform().which('node')` and copy with `platform().copy`. With no Node found, the helper says Node is needed. The Node version is not checked.
