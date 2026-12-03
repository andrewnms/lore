# swipes (⌘2): learn from what works for others

> The screen is already designed: its layout is in this slice's index.tsx with SAMPLE data, and docs/screens.md and docs/look.md say what it shows, in plain words a 12-year-old knows. Where this file describes the screen differently, the designed screen wins. Use this file for what happens behind it: the data, the AI calls, the rules and the tests. Features this file lists that the designed screen does not show yet go behind a helper in the Dock or into a deeper Page, never as a second big thing.

Question: "What is working for others that we can learn from?"
Goal line: save any ad or post in one paste and get its Teardown, follow every Rival's ads, and see Outliers and Buying signals for the Brand.

## Screen (tabs: Library, Rivals, Outliers, Signals)
- Library: a grid of Swipes (picture, hook, format tag). Add by pasting a link (an ad library page, a TikTok, Instagram, X, LinkedIn or YouTube post, a landing page), dropping a screenshot, or pasting text. Read og tags through `platform.http`, keep the picture in files. Then `askJson` (with `images` for a screenshot) writes the Teardown: hook, format (UGC, founder to camera, carousel, static, demo, meme, testimonial, other), angle, call to action, why it works (one sentence), and one line of what this Brand could take from it, in its Voice. Filter by format and source. "Use" sends it to the Board or makes a Draft.
- Rivals: the Brand's Rivals (core `listRivals`) with their ad library links. "Check now" runs `askJson` with WebSearch for each Rival's recent ads, offers and claims, and saves what it finds as Swipes tagged with that Rival.
- Outliers: posts that did at least 3 times better than their account's usual. Import from the owner's Stack app if its data exists (read-only; its library lives under `~/Library/Application Support/Stack/library`, with an `outlier` field per post), and allow pasting a post with its numbers. Show how many times above usual as a drawn bar.
- Signals: `askJson` with WebSearch finds public posts (Reddit, X, G2 reviews, job posts) where someone asks for what the Brand sells, using search words from the Story. Each: link, a short quote, why it is a signal, and "Draft a reply", which adds a waiting Draft of kind reply. Never reply anywhere by itself.
- Empty, working, done and error states for every tab.
- A saved idea's Teardown offers "Make a video like it": it hands Videos one plain line from the Teardown and opens Videos.

## Tests
Link source detection, og parsing, the Teardown `read()`, the outlier ratio math, signal dedupe by URL.
