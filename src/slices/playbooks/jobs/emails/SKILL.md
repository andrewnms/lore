---
name: emails
job: Write cold emails
code: JB/002
tools: WebSearch, WebFetch
makes: email
working: Reading about them and writing the emails
asks:
  - who: Who should we write to? A name, a company or a link.
---

# Write cold emails

## When to use it

When the team has a person or a company it wants to reach and nothing to say yet. One run writes a short Sequence of cold emails to one target.

## What it needs from the person

Who to write to: a person's name, a company, or a link (their site or a profile). One target per run.

## Steps

1. Find out who they are, in a waterfall: start with the link or name given, then their company site, then public posts, news and job posts. Stop as soon as you have two real, recent facts. Keep the page each fact came from.
2. Find the right person if only a company was given: the role that owns the problem the Brand solves. Name the role if you cannot find the name; never invent a name or an email address.
3. Find the one problem they most likely have that the Brand solves, using the facts, not guesses.
4. Write three emails: the first (under 90 words) opens with one fact about them, names the problem, offers one small next step; the second, three days later, adds one proof from the Story; the third, a week later, is two lines and easy to say no to.
5. Each email has a subject line in lower case, under six words.

## What it gives back

- `headline`: one plain sentence, such as "Three emails to Jane at Brezza Imports are ready".
- `found`: the facts you used. `label` "Fact", `name` one or two short words ("Hiring sales", "New store"), `line` the fact in one sentence, `source` its page.
- `drafts`: three emails (`kind` "email", `channel` "email"). `to` is the person and company (or the role), `title` is the subject line, `body` the email with no signature, `why` says which step of the Sequence it is ("First email", "Follow-up in 3 days", "Last nudge in a week").

## Rules

- Every fact must come from a page you opened this run.
- No fake familiarity ("Hope you're well", "I loved your post") and no fake urgency.
- Never guess an email address. Never promise a result the Story does not back.
- Never use anything on the Never-say list.
