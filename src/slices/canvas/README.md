# canvas: Plan (⌘3)

Turns a Brand's ideas into a week of posts, three samples first.

- **Rows**: ideas from `canvas_ideas` (typed, or five starters Lore writes from the Lore when there are none), from `swipes_items` (read-only, after checking `sqlite_master`; the label is the teardown's "what we could take" line, else `line`), and from `winner` events. The grey code says where each came from (Mine, Lore, a Rival's name or a word for the Swipe's origin, Best post).
- **Make a week of posts**: `askSamples` writes three; the person says "Yes, make the rest" or "No, try again". Only then `makeRest` saves them and writes the rest two at a time up to seven, each a waiting Draft (`slice: canvas`, `kind: post`, payload `fromIdea`, `why`, `sample`). Stop aborts the running `askJson` (its `claude` child is killed) at any moment. Keep going resumes.
- **Board** (`BoardPage`): idea, Draft and note cards; drag, join from the dot, double-click to write, Delete, ⌘Z, pan, pinch or ⌘ scroll to zoom. "Write from this" on a picked card (`writeFromCard`, `canvas-write-from`) writes one post from that card, every card joined to it and the Lore, and adds it as a waiting Draft card joined to it; Stop cancels it. Saved to `canvas_cards` and `canvas_lines` as you go; a deleted card is kept as `removed = 1` so it does not come back.
- **Table** (`TablePage`): every card as a row, edited in place, paste rows from a spreadsheet (header row optional), draws only the rows on screen.
- Editing an own idea card updates the idea; editing a waiting Draft's text goes through `editDraft` (Copy diff), its title through `editDraftTitle`.

Reads: drafts, events, receipts (through `askJson`), `swipes_*`. Writes: `canvas_*`, drafts, receipts.

Not done: swipe, picture and link cards; the board draws every card (fine for hundreds, slow for thousands of pasted notes).
