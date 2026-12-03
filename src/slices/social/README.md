# social (Calendar)

The week of Posts, today in the middle, and Buffer as the pipe that posts them.

- **Days.** Approved Posts with no day get one by themselves (`planApproved`): at most two a day, Monday to Friday first, at 9:00 and 11:00 local, never in the past. Drag a Post onto another day, or use "Move to tomorrow". A Post already in Buffer stays on its day.
- **Send them on time.** For each approved (or failed) Post with a day: `assertApproved`, every link swapped for a `trackedLink` (`utm_source` = place, `utm_medium=social`, `utm_campaign=calendar`), then Buffer's GraphQL `createPost` (`mode: customScheduled`, `dueAt`) on the first usable Buffer channel of that service; Buffer's post id goes to `markScheduled`. On open and focus, `refreshPosts` reads each Buffer post back: sent → `markSent`, error → `markFailed` with Buffer's reason, and new metrics → a `post_stats` event (`views` = views or impressions, `likes` = reactions, `clicks`).
- **No token.** The black button says "Connect Buffer first" and opens Settings; a second chip, "Open it in X / LinkedIn", opens the filled-in post box (links tracked). It does not mark the Post sent: the Dock then asks "Did you post it?", and only "Yes, I posted it" calls `markSent`.
- **Moving.** A Post already in Buffer can be dragged, but it stays, and the Dock says why in plain words (`whyItStays`).
- **The Dock** holds at most four helpers: Next week, Move to tomorrow, Turn into many, Speakers. No facts.
- **Who is speaking** (helper "Speakers"). A Page to add the founder and up to four teammates (`social_speakers`). It also counts this week's Posts per Speaker.
- **Turn one post into many** (helper "Turn into many"). `askJson` task `social.fanout` rewrites an approved Post or a launch note for each Speaker and each of their places; `readFanout` drops anything over a place's limit. Every result is a new waiting Draft (`slice: social`), so it goes through Check.

Reads: `drafts`, `secrets.buffer_token`. Writes: `drafts` (through core), `links`, `events` (`post_stats`), `receipts`, `social_plan`, `social_speakers`.

Buffer API: https://developers.buffer.com (GraphQL at `https://api.buffer.com`, Bearer key), read 2026-12-03. Tested only against fixtures shaped like those docs, plus one live call that confirmed a wrong token comes back as `UNAUTHORIZED`. Never tried with a real Buffer account.

Not done: Reddit is not a Buffer service, so Reddit Posts fail with a plain reason; Instagram, TikTok and YouTube need a hosted video link in `payload.videoUrl`, which no slice writes yet; moving a Post that is already in Buffer (Buffer's `editPost`) is not built; month view is not built.
