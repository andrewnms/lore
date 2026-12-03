# playbooks: growth jobs, and Lore for other agents

> The screen is already designed: its layout is in this slice's index.tsx with SAMPLE data, and docs/screens.md and docs/look.md say what it shows, in plain words a 12-year-old knows. Where this file describes the screen differently, the designed screen wins. Use this file for what happens behind it: the data, the AI calls, the rules and the tests. Features this file lists that the designed screen does not show yet go behind a helper in the Dock or into a deeper Page, never as a second big thing.

Question: "Which growth job should run now?"
Goal line: run any growth job as a Playbook with the Brand's Lore in one click, and let Claude Code or Cursor read Lore and add Drafts through MCP.

## Playbooks
- A Playbook is a folder with a `SKILL.md` (when to use, inputs, steps, the JSON it returns, rules). Ship six real ones in the slice: Cold email with waterfall enrichment, Show up in ChatGPT and Google answers, Rival watch, Closed-won DNA, Job radar (hiring posts as Buying signals), Launch fan-out. The person can add their own in the app data folder.
- Runner: pick a Playbook and a Brand, fill its inputs, run. `askJson` gets the SKILL.md and the Lore (and WebSearch or WebFetch when the Playbook asks). Show the result; anything meant to go out becomes a waiting Draft. Every run has its Receipt.

## For other agents (MCP and CLI)
- A small MCP server over stdio, written by hand with no new libraries (JSON-RPC: initialize, tools/list, tools/call), in this slice's folder. It opens the same SQLite file the app uses (find the real path the app writes to) with `node:sqlite`, read-only except for adding Drafts.
- Tools: `lore_list_brands`, `lore_get` (a Brand's Lore files), `lore_add_draft` (always lands waiting in Approve, never sends), `lore_list_swipes` (when the table exists), `lore_list_receipts`, `lore_get_playbook` (returns the SKILL.md and the Lore so the calling agent runs it itself).
- A `lore` CLI with the same reads and `lore draft <brand> --channel x "text"`.
- In the screen: "Connect Claude Code" with the exact `claude mcp add` command and the Cursor JSON, each with a Copy button.

## Tests
SKILL.md parsing, the runner's `read()`, and the MCP server end to end: spawn it on a temp database, send initialize, tools/list and a tools/call, and check the answers.
