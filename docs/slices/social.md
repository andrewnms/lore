# social (Send): the calendar and Buffer

> The screen is already designed: its layout is in this slice's index.tsx with SAMPLE data, and docs/screens.md and docs/look.md say what it shows, in plain words a 12-year-old knows. Where this file describes the screen differently, the designed screen wins. Use this file for what happens behind it: the data, the AI calls, the rules and the tests. Features this file lists that the designed screen does not show yet go behind a helper in the Dock or into a deeper Page, never as a second big thing.

Question: "What goes out this week, and where?"
Goal line: one launch turns into posts for each Speaker and Channel, a person approves them, and Lore schedules them through Buffer on a calendar.

## Screen
- A week calendar (and month) of Posts by day and Channel: approved, scheduled, sent, failed. Drag a Post to move its time.
- Speakers: the founder and up to four teammates, each with a name, role, a few notes on how they talk and their Channels.
- Fan-out: pick an approved Draft or write a launch note. `askJson` rewrites it for each Speaker and Channel, keeping each Channel's limits and habits (X 280 characters, LinkedIn, Threads, Instagram caption, TikTok caption, YouTube Shorts title and description, Reddit title and body, Substack note). Every result is a new waiting Draft, so it passes through Approve.
- Buffer: read Buffer's current API documentation (2026) and use it: the connected channels, creating a scheduled post with text and media where the API allows, its id saved as `external_id`, status back to sent or failed, and post numbers back as `events` if the API gives them. Token from `platform.secrets` ("buffer"). Before every send: `assertApproved`, and every link in the text swapped for a `trackedLink`.
- Without a Buffer token: a clear "Connect Buffer" that opens Settings, and a plain fallback that opens the filled-in X or LinkedIn post box.
- States: empty week, sending, done, failed with the reason.

## Tests
Channel limits, the fan-out `read()`, the Buffer request builder and response reader against fixtures shaped like the real docs, link swapping, calendar date math in local time.
