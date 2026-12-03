# Lore's screens, as a 12-year-old would use them

Every screen has one job, one center, one main button and a few helpers. The center is a set of plates, the middle panel of a Carousel, or a picked Row. The headline, the helpers and the main button sit together in the Dock at the bottom. Lore picks the path; the person says yes. The designed frames live in each slice's `index.tsx` with sample data: keep the layout, swap `SAMPLE` for real data, and add the working, empty and error states.

The plain names below are what the app shows. `CONTEXT.md` keeps the exact meaning of each word.

| Screen | Slice | What a kid would say it is for | The center | The Dock's headline | The one button | Helpers in the Dock | Then |
|---|---|---|---|---|---|---|---|
| Start | `drop` | "Tell it who we are." | "Who are you?" in the tall serif over the type-in plate; then four helper plates while it works, six finding plates for "Is this you?" | (the type-in line: "Paste your website") | Go | A note on what happens | "Is this you?", then Today |
| Today ⌘1 | `briefing` | "What do I do now?" | The posts waiting, one per panel, then the "Learned" plate when the Voice or Never-say list changed since yesterday | "14 posts are waiting for your OK" | Check them | Posts sent, money made, can't trace; "Open the Voice" when Lore learned something | Check |
| Ideas ⌘2 | `swipes` | "Save a good ad and get one like it." | New ads from rivals and people asking, one per panel | (the type-in line: "Paste an ad you like") | Save it | A note on what happens | Why it works, "Make one for us", then Check |
| Plan ⌘3 | `canvas` | "Turn ideas into a week of posts." | The ideas as big rows; tap to pick | "Pick the ideas you like" | Make a week of posts | How many are picked; three samples first | Three samples, "Looks right", then Check |
| Videos ⌘4 | `studio` | "Make one short video." | The idea, the phone, and the check list with Lore's grade; the scenes as a strip below | What the video is about | Make the video | Make it shorter, New first line, Voice, Start over | Send it to Check |
| Money ⌘5 | `ledger` | "Which post made money?" | The posts that made money, biggest first, with the amount huge | "$1,480 made this week. One post made most of it" | Make more like it | This week, last week, can't trace | Plan |
| Check ⌘6 | `approve` | "Say yes or no to each post." | The post being judged, with the next one beside it | "Can this one go out?" | Yes, it can go (No beside it) | Make it shorter, friendlier, less like an ad, fix it myself; a chip with why this post | The next post; at the end, the calendar |
| Calendar | `social` | "See what goes out when." | The seven days, one per panel, today in the middle | "9 posts go out this week" | Send them on time | Who is speaking; a chip for Buffer | Done |
| Emails | `outbound` | "Write to people who don't know us." | The four emails, one per panel | (the type-in line: "Who are you writing to?") | Write the emails | Try an example, bring my own list, ads, pages | Check |
| Jobs | `playbooks` | "Give the AI a job." | Six jobs as big rows; tap one | "What should Lore do next?" | Do it | Connect Claude Code, connect Cursor | Check |
| Your Lore (rail item "Lore") | app page | "See and fix what Lore knows about us." | Story, Voice, Never-say list and Brand lock as a plate list; tap one to read it, "Change it" to edit, with its last five changes under it | (a Page, no Dock) | Save (Cancel; Back or Esc) | None; the Brand lock shows colours and fonts only | Back where you came from |

## Rules these frames follow

1. **One center.** If a second big thing appears, it moves into the Dock as a helper or to its own screen.
2. **The app decides.** No "choose a mode" before the job. Lore proposes; the person approves or fixes.
3. **Helpers serve the job on screen.** While checking a post, the helpers rewrite that post.
4. **Every end leads somewhere.** The last state of a screen names the next step and has its button.
5. **Plain words.** "Check", not "Approve". "Can't trace", not "Unknown attribution".
6. **At most seven things** on a screen besides the rail and the top bar.
