# outbound (Send tab: Emails and ads)

Cold email Sequences, ad Cohorts and website files for AI search, written in the Brand's Voice, checked against the Never-say list, sent to Check as waiting Drafts, and exported after Approve in the format the sending tool takes. Lore sends no email and spends no ad money.

## Screens

- **Emails** (`emails-scene.tsx`): type who you write to; one `askJson` (`outbound.sequence`) writes Hello, Proof, Nudge, Bye and two replies (No answer, Not now) with `{{name}}`, `{{company}}`, `{{link}}`. Six waiting Drafts, kind `email`, payload `sequence`, `sequenceStep` 1 to 6. After Check: `instantly-leads.csv`, `instantly-steps.csv`, `smartlead-leads.csv`, `smartlead-steps.csv` in the folder you pick.
- **Ads** (`ads-scene.tsx`): from a typed idea, a checked post or a `winner` event; ten ads (`outbound.ads`), kind `ad`, payload `cohort`. One Tracked link per ad and place (`utm_source` = place, `utm_content` = Cohort). Letter limits in `LIMITS`; an ad too long for a place is left out of that place's CSV. Export: `google-ads.csv` (Ads Editor RSA), `meta-ads.csv`, `linkedin-ads.csv`, `tiktok-ads.csv`.
- **Website pages** (`web-scene.tsx`): one `askJson` (`outbound.web`) gives facts, questions and a fair compare per Rival; code builds `public/llms.txt`, `public/schema/{organization,product,faq}.json`, `content/vs/<rival>.mdx`, `content/questions.mdx`. Kind `page`. After Check: save to a folder, or a pull request (`openPullRequest`): refuses a dirty repo, new `lore/ai-search-*` branch, commit, push, `gh pr create`, then back to the starting branch. Never main.
- **Pages** (`pages.tsx`): Bring my own list (helper "My own list"; CSV, broken rows named), Set up an address to send from (SPF, DKIM, DMARC, warm-up, Copy), Check my search terms (helper "Check search terms"; rules first, `outbound.search-terms` on haiku for the unclear ones), Open a pull request.

## Folders

Get the files and Save them to a folder ask `platform().files.pickFolder()` where the files go; when it gives null (the dev tab, or a closed dialog) a Page asks for the path, filled with Lore's own `exports` folder. Each export lands in a new dated folder there, and "Show the files" reveals it in Finder with `platform().reveal`. The pull request page has "Pick folder" beside the typed path. Set up an address is a Chip; the Dock keeps four helpers.

## Rules in code

- Never-say: quoted phrases from `DO_NOT_SAY.md` (`src/core/never.ts`), whole-word match, one rewrite asked, then an error. Phrases after "beyond" are the allowed form and are skipped.
- Every export and the pull request call `assertApproved` on each Draft first.

## Tables

`outbound_people` (one list per Brand, replaced on import). Reads `drafts`, `links`, `events` (`winner`), `rivals`, the Lore.

## Not done

- The four ad CSVs use each manager's bulk-sheet column names; Meta, LinkedIn and TikTok bulk import was not tried in a live account.
- Google RSA wants 3 headlines: Lore fills Headline 2 with the Brand name and Headline 3 with the button words.
- The pull request was tried up to the commit on a throwaway repo; push and `gh pr create` were not run.
- In the Mac app a typed export folder outside Lore's data folder needs the fs scope to allow it; a folder picked in the dialog is allowed by the dialog.
