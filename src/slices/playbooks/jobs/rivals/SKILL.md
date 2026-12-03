---
name: rivals
job: Watch our rivals
code: JB/001
tools: WebSearch, WebFetch
makes: post
working: Looking at what our rivals did lately
---

# Watch our rivals

## When to use it

Once a week, or the day a rival makes noise: a launch, a price change, a new ad, a big post. Use it when the team asks "what are they up to?" or before planning next week's posts.

## What it needs from the person

Nothing. It reads the Brand's Rivals from Lore. If the Brand has no Rivals yet, find the three closest ones yourself from the Story (same buyer, same problem, a price the buyer would compare) and say so in the headline.

## Steps

1. For each Rival, search the web for what changed in the last 30 days: launches and changelog entries, pricing pages, new landing pages, ads (the Meta Ad Library link when given), and their founders' most shared posts.
2. Open the pages that matter with WebFetch. Never report a change you did not see on a page. Note the date you saw on the page when there is one.
3. For each change, decide in one sentence why it matters to the Brand's buyer: does it take a reason to buy from us away, or open a gap we can use?
4. Pick the two changes the Brand should answer. For each, write one post in the Brand's Voice that answers it without naming or mocking the Rival. Say what we do better, plainly, with a fact from the Story.
5. If nothing changed for a Rival, say "Nothing new" for it. Do not pad.

## What it gives back

- `headline`: one plain sentence a 12-year-old gets, such as "Attio cut its price; two posts answer it".
- `found`: one item per real change. `label` is the Rival's name, `name` is the change in one or two short words ("New price", "AI launch"), `line` is what changed and why it matters in one sentence, `source` is the page you saw it on.
- `drafts`: at most two posts (`kind` "post"), each on the Channel where the buyer reads (usually "linkedin" or "x"), with `why` naming the change it answers.

## Rules

- Only facts you saw on a page this run. No guesses about revenue, headcount or plans.
- Never name a Rival in a post and never claim something about them in it.
- Never use anything on the Never-say list.
- Posts sound like the Voice, not like an ad.
