# approve (⌘6): the one inbox

> The screen is already designed: its layout is in this slice's index.tsx with SAMPLE data, and docs/screens.md and docs/look.md say what it shows, in plain words a 12-year-old knows. Where this file describes the screen differently, the designed screen wins. Use this file for what happens behind it: the data, the AI calls, the rules and the tests. Features this file lists that the designed screen does not show yet go behind a helper in the Dock or into a deeper Page, never as a second big thing.

Question: "Can this go out?"
Goal line: every Draft from every part of Lore waits in one inbox, and a person clears it with the keyboard; nothing goes out without them.

## Screen
- The list of waiting Drafts (filter by Brand, kind, Channel), the selected one open beside it: its full text or preview (a video plays), Channel, Speaker, when it would go out, Critic score, where it came from, and the Receipt chain of why it was made.
- Keys: J and K move, E edits in place (saving records a Copy diff through core), ⌘Enter approves, X rejects with a one-line reason, U undoes the last decision. Every key also has a button.
- Approved Drafts move on to Send; rejected ones keep their reason, which teaches the Voice: a No's reason becomes a line under "Do not do this again" in `VOICE.md`, and undo takes it out. A No offers four ready reasons ("Too long", "Sounds like an ad", "Not true", "Wrong tone"), free text, or skip.
- Every rewrite or hand fix shows its Copy diff on the card: the old text struck through, the new text, and the reason. A hand fix asks why, and the person may skip it.
- The black button says "Yes, it can go". Saying yes or no shows a short stamp over the card that never slows the next one.
- Client review: "Send for review" exports one self-contained HTML page with the week's Drafts for a Client. Each item has Approve and Change buttons that build an email reply (mailto) with a short code. Pasting that reply into Lore applies the Client's decisions. A small "Made with Lore" line at the bottom.
- Empty: "Nothing waits" and what was approved today. Error states for a failed save.

## Tests
The keyboard reducer (moves, approve, reject, undo, edge of list), the review-reply code parser, the exported HTML (escapes text, works offline).
