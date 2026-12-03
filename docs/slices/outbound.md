# outbound (Send tabs: Email, Ads, Web)

> The screen is already designed: its layout is in this slice's index.tsx with SAMPLE data, and docs/screens.md and docs/look.md say what it shows, in plain words a 12-year-old knows. Where this file describes the screen differently, the designed screen wins. Use this file for what happens behind it: the data, the AI calls, the rules and the tests. Features this file lists that the designed screen does not show yet go behind a helper in the Dock or into a deeper Page, never as a second big thing.

Question per tab: "What do we send to this list?", "Which ad tests do we run?", "What goes on the site so AI search finds us?"
Goal line: Lore writes cold email Sequences, ad Cohorts and website files in the Brand's Voice; after Approve they export in the exact format the sending tool takes.

## Email
- Import a list (CSV: email, name, company, role, notes). `askJson` writes a 3 to 4 step Sequence in Voice with merge fields, plus follow-ups for "no reply" and "replied, not now". A code check rejects any text with a Never-say word and retries once.
- Each step is a waiting Draft of kind email. After Approve: export CSV for Instantly and for Smartlead (check their current import columns).
- Sending domains: type a domain and get the DNS records to add (SPF, DMARC, and where DKIM comes from) as copyable text, plus a warm-up checklist.

## Ads
- From a Winner, a Post or an idea: `askJson` writes 10 to 30 Cohorts (audience, hook, primary text, headline, call to action), each with its own Tracked link (utm_content = the Cohort).
- Code enforces each platform's limits (Google responsive search ad headlines 30 characters and descriptions 90, Meta, LinkedIn, TikTok). After Approve: export one CSV per platform.
- Search terms check: paste a Google Ads search terms CSV; code and AI mark which terms show buying intent and which waste money.

## Web
- From the Lore and the site: `llms.txt`, JSON-LD (Organization, Product, FAQPage), a "<Brand> vs <Rival>" MDX page for each Rival, and FAQ pages for buyer questions. Preview, then export to a folder.
- Optional GitHub PR: pick a local repo folder, and after Approve Lore makes a branch, writes the files, commits and opens a PR with `gh` through `platform.run`. Never pushes to main.
- Webflow, Framer, Shopify, WordPress and Sanity get the exported files in V1.

## Tests
Every CSV export, the length limits, the Never-say check, the llms.txt and JSON-LD builders, the DNS record builder.
