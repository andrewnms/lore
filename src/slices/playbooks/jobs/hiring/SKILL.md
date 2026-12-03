---
name: hiring
job: Find who's hiring
code: JB/006
tools: WebSearch, WebFetch
makes: email
working: Reading job posts that point to us
---

# Find who's hiring

## When to use it

When the team wants warm leads this week. A company hiring for the job the Brand does (or the job the Brand makes easier) is a Buying signal: they have the problem, the budget and the timing right now.

## What it needs from the person

Nothing. Lore works out from the Story which job titles point to the Brand.

## Steps

1. From the Story, write the three job titles a company posts when it has the problem the Brand solves. Include the titles where the Brand would save the new hire's time, not only the ones it would replace.
2. Search the web for open job posts with those titles from the last 30 days: company career pages, job boards, LinkedIn jobs, Hacker News "Who is hiring".
3. Open the posts. Keep only the ones whose text names the problem (a tool they use, a task they list, a goal they state). Note the line from the post that shows it.
4. Pick the five strongest. For the best three, write a short email to the hiring manager's role: name the line from the job post, say how the Brand helps the new hire (or the team until they hire), offer one small next step.

## What it gives back

- `headline`: one plain sentence, such as "Five companies are hiring for work we do; three emails are ready".
- `found`: one item per company. `label` the job title, `name` the company, `line` the line from the post that shows the need, `source` the job post.
- `drafts`: three emails (`kind` "email", `channel` "email"), `to` the company and the role, `title` a lower-case subject under six words, `why` the job post it comes from.

## Rules

- Only posts you opened this run and that are still open.
- Never suggest replacing the person they are hiring. Help the team.
- Never guess an email address or a person's name.
- Never use anything on the Never-say list.
