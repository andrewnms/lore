# briefing (Today, ⌘1)

The morning screen, laid out like the original Morning Briefing plate: three plates in one row (46 / 34 / 20 of the column, two then one column on a narrow window), then the Dock.

1. Learned. The newest Voice or Never-say change since the start of yesterday (`whatLoreLearned` over `lore_changes`), drawn as a copy diff by `learnedPair`: the struck line on a drift wash, the new line on a verdigris wash, then only the reason under it (`learnedNote`, "Too long."). Check writes its diffs as `- ~~old~~` then `→ new`; any other change shows its first removed and first added line. Hidden in "All brands" with "Pick one brand to see it." Under it, the first four waiting posts as a strip of small frames (the first words, the channel under the frame); a frame opens Check, "+ N more" when more wait.
2. Money (no heading). A cerulean area chart of money per day, Monday first, drawn up to today (`moneyByDay` over `sale` events), then Posts sent, Money made and Can't trace (drift over 20%), then money by channel (`moneyByChannel`, top four, only sales whose `draftId` names a post). No sales: a flat baseline, "No sales yet" and "Bring in sales" (Money).
3. What Lore did. The last five Receipts on a rail, oldest first, newest ring filled, with the time; "See all" opens the Receipts page (latest 100; a row opens its input, output and the chain that started it; Esc goes back).

The Dock says the one next thing to do, picked by `nextStep` in this order: Drafts wait (Check), approved Drafts not on the calendar (Calendar), the swipes tables exist but hold no idea for this Brand (Ideas), otherwise plan the week (Plan). Weeks start Monday at local midnight. Helpers: "All brands" (two or more Brands) and "Open the Voice" (when something was learned).

Reads: `drafts`, `events` (`sale`), `receipts`, `brands`, `lore_changes`, and `swipes_items` (or any `swipes_*` table) only after checking `sqlite_master`. Writes nothing. No AI call.

Counts come from core `countDrafts`. The screen refreshes quietly every 20 seconds while the window is visible, and on focus.

Not done: money in mixed currencies is summed as one currency (the first sale's).
