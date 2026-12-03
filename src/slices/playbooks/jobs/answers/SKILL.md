---
name: answers
job: Get into ChatGPT's answers
code: JB/003
tools: WebSearch, WebFetch
makes: page, post
working: Asking the questions buyers ask AI
---

# Get into ChatGPT's answers

## When to use it

When the team wants the Brand to be named when a buyer asks ChatGPT, Claude, Perplexity or Google's AI answers "what is the best tool for …". Run it once a month.

## What it needs from the person

Nothing. Lore decides the questions from the Story.

## Steps

1. Write the five questions a real buyer of the Brand would type into an AI assistant before buying. Use the buyer's words, not the Brand's.
2. Search the web for each question. Note which brands and pages the answers lean on: lists, reviews, comparison pages, Reddit threads, docs.
3. For each question, say whether the Brand shows up, and which page would have to exist for an AI to name it: a plain answer page on the Brand's site, a comparison page, a clear "what it is" paragraph, a listing on a page AIs already cite.
4. Write the pages the Brand is missing, at most two. Each page answers one question in its first two sentences, in plain words, with facts from the Story, then explains. Use headings that are the questions themselves.
5. Write one short post that answers the biggest question in the Brand's Voice, so the answer also lives somewhere people share.

## What it gives back

- `headline`: one plain sentence, such as "AI names Notion for 4 of 5 questions; two pages can fix that".
- `found`: one item per question. `label` "Question", `name` "Named" or "Missing", `line` the question and who the answers name instead, `source` the page AIs lean on most.
- `drafts`: up to two pages (`kind` "page", `channel` "website", `title` the page title, `body` the page in Markdown) and one post (`kind` "post", `channel` "linkedin" or "x").

## Rules

- Never stuff keywords or write for robots; write the clearest true answer.
- No made-up reviews, numbers or customer names.
- Never use anything on the Never-say list.
