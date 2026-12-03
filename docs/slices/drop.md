# drop: paste one link, get the Brand's first Lore

> The screen is already designed: its layout is in this slice's index.tsx with SAMPLE data, and docs/screens.md and docs/look.md say what it shows, in plain words a 12-year-old knows. Where this file describes the screen differently, the designed screen wins. Use this file for what happens behind it: the data, the AI calls, the rules and the tests. Features this file lists that the designed screen does not show yet go behind a helper in the Dock or into a deeper Page, never as a second big thing.

Question the screen answers: "Who is this brand, and what do we post first?"
Goal line: a founder or agency pastes one website link and in under 2 minutes gets the Brand's Lore, three Rivals with their ads, and a first Copy diff.

## Screen
- Empty: one big field ("Paste a website") and one button. A quiet two-way choice under it: "My company" or "A client" (agency mode). Nothing else.
- Working: three calm progress lines, one per worker, each saying in plain words what it is doing right now. Target under 2 minutes; the workers run at the same time.
- Done: the Lore page. Story, Voice and Never-say list as editable text (editing writes through `writeLoreFile` with a reason), the Brand lock (logo, colours, fonts) drawn as swatches, the three Rivals with links to their ads, what the site has (pixels, llms.txt, schema) as drawn marks, and the first Copy diff (the site's hero line struck, the line in Voice under it, the reason). One button: Start. It sets the Brand active and opens Briefing.
- Error: unreachable link, a site that is all JavaScript (fall back to the AI's WebFetch), the same link twice (open the existing Brand instead of making a second).

## The three workers
1. Site: fetch the home page and up to 8 inner pages (about, pricing, product, features, customers, blog index) through `platform.http`; turn HTML into clean text; collect title, meta description, og tags, theme colour, logo, colours and fonts from CSS.
2. Rivals and ads: `askJson` with WebSearch finds 3 real Rivals (name, url, why). For each, the ad library links (Meta: `https://www.facebook.com/ads/library/?active_status=active&ad_type=all&q=<name>`, Google Ads Transparency, LinkedIn Ad Library, TikTok Creative Center) and their homepage headline as a "control". Save them with `addRival`.
3. Tracking and AI search: detect pixels and tags in the fetched HTML (Meta pixel, GA4, GTM, TikTok, LinkedIn Insight, PostHog, Segment, Hotjar), robots.txt, sitemap.xml, llms.txt, JSON-LD. Then `askJson` with WebSearch: three questions a buyer would ask, and whether the Brand shows up in the results for each.

Then the writer: `askJson` writes LORE.md, VOICE.md (with a "Learned from edits" section at the end, left empty), DO_NOT_SAY.md and BRAND.lock.json from the site text, then the first Copy diff, then three first Drafts (two X posts, one LinkedIn post) in Voice with status waiting, so Approve has real work on day one.

## Tests
HTML to text, pixel detection, link normalising and the same-link check, and a `read()` test for every AI answer shape (good, missing fields, junk).
