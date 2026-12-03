# drop (Start)

Paste a website, or tell Lore what you sell, and get the Brand's first Lore.

## What happens

1. Same-link check (`existingBrand`): a link that matches a Brand's site (with or without www, https, slash) opens that Brand instead of making a second.
2. Four helpers, shown as four small plates in a row while they work:
   - The site reader (`readSite`): home page plus up to 8 inner pages (about, pricing, product, features, customers, blog) through `platform().http`, HTML to text, title, description, og tags, theme colour, icons, colours and fonts from the CSS. A page with almost no words (all JavaScript) is read by the AI with WebFetch (`drop-read-site`).
   - The rival finder (`findRivals`, `drop-rivals`, WebSearch): three Rivals; their home page headline is read in code as the "control". Ad library links (Meta, Google, LinkedIn, TikTok) come from `adLibraries`.
   - The search check (`checkSearch`): tags in the HTML (Meta pixel, GA4, GTM, TikTok, LinkedIn Insight, PostHog, Segment, Hotjar), JSON-LD, robots.txt, sitemap.xml, llms.txt, then `drop-ai-search` (WebSearch): three buyer questions and whether the Brand shows up.
   - The writer (`writeLore`, `drop-write-lore`): Story, Voice, Never-say list, Brand lock, the first Copy diff and three Drafts, all in one call so the posts match the Voice. It starts as soon as the site is read.
3. Each helper has 90 seconds (`WORKER_LIMIT_MS`). One that runs out shows "Could not finish in time" on its plate; the run goes on without Rivals or the search check, but a site reader or writer that runs out is an error. Stop aborts every helper's `askJson` through one `AbortSignal` and goes back to the Start line with what was typed; nothing is saved.
4. `saveDrop`: `addBrand` with `activate: false` (a Brand with no website gets `url: null`), the four Lore files through `writeLoreFile`, three Rivals through `addRival` (Meta Ad Library link stored), three waiting Drafts (two X posts, one LinkedIn post as Founder) with `payload.why`.
5. "Is this you?": plates for Who you are (colour swatches; font names on hover), How you talk, What you never say, Your rivals (headline + ad library links), Your site (tags and files as marks, a missed buyer question) and the first Copy diff (headed "Your headline, rewritten"). "Yes, that's us" sets the Brand active and opens Today. "Fix a line" opens a Page to edit and save each Lore file.

## Reads and writes

Writes `brands`, `lore_changes` and the Lore files, `rivals`, `drafts` (slice `drop`, status waiting) and `receipts` through core functions. No tables of its own.

## Not done

- The first Copy diff goes into `VOICE.md` under the core `## Copy diffs` heading (the heading `editDraft` appends to), not a separate "Learned from edits" section, so there is one place the Voice learns from.
- "My company" or "A client" from the old spec is left out: the designed frame has one type-in line and no mode choice.
