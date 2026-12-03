# studio (⌘4, dark): make a 9:16 reel

> The screen is already designed: its layout is in this slice's index.tsx with SAMPLE data, and docs/screens.md and docs/look.md say what it shows, in plain words a 12-year-old knows. Where this file describes the screen differently, the designed screen wins. Use this file for what happens behind it: the data, the AI calls, the rules and the tests. Features this file lists that the designed screen does not show yet go behind a helper in the Dock or into a deeper Page, never as a second big thing.

Question: "Is this reel ready to post?"
Goal line: turn an idea, a Draft or a Swipe into a 9:16 reel with a script in the Brand's Voice, captions and safe zones, scored by the Critic, saved as an MP4.

## Screen (dark)
- Start: type an idea, or pick a Draft or Swipe. A Swipe comes from Ideas' "Make a video like it", and Videos starts writing it at once.
- `askJson` writes the reel: a hook (first 2 seconds), a script of at most 30 seconds in Voice, scenes (on-screen words, caption words with times, a visual: a Brand lock colour card, a picture the person adds, or a screenshot), and a call to action.
- Pictures from the Brand's website: right after writing, Lore puts the Brand's own pictures (`ensureBrandPictures` in `src/core/pictures.ts`, saved once per Brand in `brands/<id>/pictures/`) on the middle scenes by rule: scene 2 gets the first picture, scene 3 the next, until they run out; the first and last scene get none. It waits at most 5 seconds for a site it has not read yet. The line under the phone and the idea plate say "From your website" for those, and the person can change or remove any of them. After "Make it shorter", "New first line" or "Fix it and grade again", Lore places them again only if every picture on the video is still its own; once the person adds or changes one by hand, all pictures stay as they are. Never a made-up or generated picture.
- Preview: the reel plays at 9:16 in the window with word-by-word captions. A toggle shows the safe zones that TikTok, Instagram Reels and YouTube Shorts cover with their buttons and captions.
- Voice-over (optional): macOS `say` through `platform.run` to an audio file, captions timed to it; without it, captions are timed by reading speed.
- Render: draw each frame on a 1080x1920 canvas, record it (canvas stream and MediaRecorder), save the bytes, and turn them into an H.264 MP4 with `ffmpeg` through `platform.run` (mixing in the voice-over if there is one).
- Critic score: a checklist of 12 checks. Code counts eight (short hook, a number or a question in the hook, no scene over 12 words, 30 seconds or less, nothing from the Never-say list, short last line, the Brand's web address in it, at least one picture); a text-only `askJson` answers four yes or no questions (the hook names the viewer's problem, nothing breaks the Voice rules, one real example from the Lore, the last line says what you get), each with a fix line when it fails. The score is the share passed, 0 to 10. Under 8.5: show the failed checks and offer one "Fix it and grade again" pass, which sends only the fix lines of failed checks Lore can fix itself (a missing picture is the person's to add when the Brand's website gave none). At 8.5 or more: "Send it to Check" makes a waiting Draft of kind video with the MP4 path, script and grade.
- States: empty, writing, rendering (with a progress bar), scored, error.
- Later, not V1: AI avatars and paid creators.

## Tests
Caption timing, which scene gets which Brand picture (`placePictures`), safe-zone rectangles per platform, the script `read()`, scene layout math, the code checks, the AI checks `read()`, the score and the 8.5 rule.
