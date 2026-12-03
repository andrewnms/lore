# ledger (⌘5): which posts made money

> The screen is already designed: its layout is in this slice's index.tsx with SAMPLE data, and docs/screens.md and docs/look.md say what it shows, in plain words a 12-year-old knows. Where this file describes the screen differently, the designed screen wins. Use this file for what happens behind it: the data, the AI calls, the rules and the tests. Features this file lists that the designed screen does not show yet go behind a helper in the Dock or into a deeper Page, never as a second big thing.

Question: "Which posts made money?"
Goal line: tie every sale to the Post that brought it through Tracked links, draw it as bars, and answer any money question with a number and its receipt, or say Unknown.

## Money in
- Stripe: with a restricted key from `platform.secrets` ("stripe"), read charges or checkout sessions through `platform.http` and the UTM tags or metadata they carry. Find out from Stripe's docs which objects carry UTM data for Payment Links and Checkout, and use that.
- A CSV of orders from anywhere (Stripe, Shopify, WooCommerce, Gumroad): map the columns once (amount, date, email, UTM fields or landing page) and import.
- `events` rows other slices write (clicks, post numbers).

## Matching (code rules, never AI)
1. utm_content or utm_campaign names a Draft or Tracked link: that Post gets the sale.
2. Else the landing page matches a Tracked link's URL: that Post.
3. Else Unknown, shown as its own grey bar, never hidden.
Click any number to see the exact rows behind it.

## Screen
- Bars: money per Post, per Channel, per Speaker, this week and last. LTV per customer. Winners (the top Posts) get a mark and are written as Winner events, which feed the next work.
- Ask: type a question. `askJson` writes one SQL SELECT over an allow-list of ledger tables and core tables. A guard checks it (one statement, SELECT only, no PRAGMA or ATTACH, only allowed tables, a LIMIT added), runs it and shows the answer with the SQL as its receipt. If the guard says no or nothing matches: Unknown.
- States: empty (how to bring money in), importing, done, error.

## Tests
CSV parsing with odd files, each matching rule, the SQL guard against many bad queries, LTV math.
