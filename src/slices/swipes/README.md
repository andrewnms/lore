# swipes (Ideas, ⌘2)

Save an ad or post you like, see why it works, and make one like it for the Brand.

## What it does

- **Plates**: a grid of the Brand's saved ideas (newest first), then new things from its Rivals, then the five best Outliers from Dru's Stack app, then people asking for what the Brand sells. Each plate shows its picture at the top when it has one, the line in the serif, then where it came from (TikTok, a web page) in plain sans under it with a verdigris pill for an Outlier (`1,727x`, the full words in its title). Tap a plate, or its "Make one like it", to open it. After Check my rivals or Find people asking the grid scrolls to the first new one.
- **Save it**: paste a link or plain words. Lore reads the page through `platform.http` (oEmbed first for TikTok, YouTube and X, then the page's og tags), keeps the picture in `brands/<id>/ideas/`, and `askJson` (`swipes.teardown`, with `images`) writes the Teardown. A link already saved opens the saved one. A post Lore cannot see (Instagram, TikTok photo posts behind a login) is not kept; the error says to paste its words.
- **Drop a picture**: drop a screenshot or picture (PNG, JPG, WebP, GIF) anywhere on the screen. Lore keeps the file in `brands/<id>/ideas/<id>.<ext>` and runs the same Teardown with the picture in `images`. If the Teardown fails, nothing is kept.
- **Why it works** (a Scene): four plates, each with a short serif heading (Hook, Kind, Why it works, What to take) and the text in the serif; who and where sit under the plates. "Make it" writes one post in the Brand's Voice (`swipes.make`) as a waiting Draft (`kind: post`, payload `fromSwipeId`, `why`) and goes to Check. The helper "Make a video like it" hands Videos one line (`videoIdea`: what we could take, else the hook, never the other brand's name, at most 160 letters) through `core/handoff` and goes to Videos, which starts writing it. The same Scene opens from See them all, so the helper is there too.
- **Check my rivals**: one `askJson` with WebSearch per Rival (`swipes.rival`), run side by side, one plate each while they work. Finds are saved as ideas tagged with the Rival; the panel links to the Rival's ad library.
- **Find people asking**: `askJson` with WebSearch (`swipes.asking`). Opening one offers "Write an answer" (`swipes.answer`), a waiting Draft of kind `reply` with `replyTo`. Nothing is posted.
- **See them all**: a Page with every idea in a Table on a plate, filtered by kind (Tabs) and where it came from (a Select), plus the Rivals' ad library links.
- **Outliers**: read-only from `<files.homeDir()>/Library/Application Support/Stack/library/*/post.json` for posts whose `product` is this Brand's name and whose `outlier` is 3 or more. The Teardown is written when one is opened, from its first slide.

## The table other screens read

`swipes_items`, one row per idea. The Plan screen reads `line`, `rival_name`, `origin` and `teardown_json`, so never rename or remove a column.

| Column | What it holds |
|---|---|
| `id` | INTEGER primary key |
| `brand_id` | the Brand |
| `origin` | `saved`, `rival`, `outlier` or `asking` |
| `source` | `ad_library`, `tiktok`, `instagram`, `x`, `linkedin`, `youtube`, `reddit`, `page`, `text` or `picture` |
| `url` | the normalized link, or null for pasted words and dropped pictures; unique per Brand |
| `name` | who made it (from the Teardown once read) |
| `line` | its main line, or what the person asked |
| `note` | a short extra: "A new ad, Dec 2" for a Rival find, why it fits for someone asking |
| `picture_path` | the kept picture, relative to the data folder, or an absolute path in the Stack library for an Outlier |
| `rival_id`, `rival_name` | the Rival it came from |
| `outlier` | how many times its usual views it got (Outliers only) |
| `teardown_json` | the Teardown, or null until it is read |
| `created_at` | ISO time |

`teardown_json` is one JSON object:

```json
{
  "name": "Linear",
  "line": "Its main line, under 14 words",
  "hook": "The first thing that grabs you",
  "kind": "ugc | founder | carousel | static | demo | meme | testimonial | other",
  "angle": "The idea it sells on",
  "cta": "What it asks you to do next",
  "why": "Why it works, one plain sentence",
  "take": "What our Brand could take from it, in our Voice",
  "seen": true
}
```

## Reads and writes

Reads `rivals`, the Brand's Lore (through `askJson`) and the Stack library. Writes `swipes_items`, `drafts` (waiting only), `receipts` (through `askJson`) and picture files.

## Not done

- "Use" to the Board is not built; Make it goes to Check.
- An Outlier's picture lives in the Stack library, outside the data folder: it is shown by reading its bytes, because `files.url` serves only the data folder.
