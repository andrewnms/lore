# briefing (⌘1): what needs me today

> The screen is already designed: its layout is in this slice's index.tsx with SAMPLE data, and docs/screens.md and docs/look.md say what it shows, in plain words a 12-year-old knows. Where this file describes the screen differently, the designed screen wins. Use this file for what happens behind it: the data, the AI calls, the rules and the tests. Features this file lists that the designed screen does not show yet go behind a helper in the Dock or into a deeper Page, never as a second big thing.

Question: "What needs a decision from me today?"
Goal line: the team opens Lore in the morning and sees every decision waiting, across every Brand, in one list they can clear in minutes.

## Screen
- A Brand filter at the top: All, or one Brand (agencies switch between clients here).
- The list, built by code, never by AI, in this order:
  1. Drafts waiting, grouped by Brand and kind, each with its first line, Channel, Speaker and Critic score; a click opens it in Approve.
  2. Posts going out today (scheduled_for today).
  3. Learned (the plate's heading on screen): Copy diffs from yesterday (struck line, new line, reason, "added to Voice"). Built: one panel after the waiting posts, from `lore_changes` for the Voice and Never-say list since the start of yesterday, newest change big, with a count; the "Open the Voice" helper opens Your Lore on the Voice.
  4. New Buying signals and Outliers if the swipes tables exist (check `sqlite_master` first; the slice may not be built yet).
  5. Money: sales and Winners from `events` since yesterday, drawn as bars. Built as the money plate (it has no heading; the chart says what it is): an area chart per day this week, the three figures, and money by channel.
- A headline line at the top made by code from counts ("4 drafts wait, 2 posts go out today, 1 sale came in"). No AI needed.
- The quiet rail on the right: the latest Receipts (what ran, which slice, time, cost, ok) as a thin list; a click shows its input, output and its parent chain. Built as the "What Lore did" plate (last five) with a link to the full list.
- Empty: a calm "Nothing waits for you" with what goes out next. Error: a failed query names what failed.

## Tests
Feed builder from fixture rows (ordering, grouping, today boundaries in local time, missing optional tables), the headline text, the Receipt chain walk.
