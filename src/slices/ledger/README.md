# ledger (Money, ⌘5)

Ties each sale to the Post that brought it, shows this week's money per Post biggest first, and answers money questions with a number and the SQL behind it.

## The screen

One plate with no heading: a cerulean area chart of money per day (`moneyByDay` in `sales.ts`, the headline currency only), the three figures in mono with a sans label under each (This week, Last week, Can't trace as a share, in drift above 20%), then a table of every Post with money: channel, the Post's first words in the serif, sales and money. Each money figure is a proof pill that opens the sales behind it; the Can't trace row is always there and always in drift. The top Post carries a verdigris "Made the most" tag.

## What it does

- **Bring in sales** (a Page): a file of orders from any shop (`orders.ts` reads commas, semicolons, tabs, quotes, BOMs, `$1,234.50` and `1.234,50`, US and ISO dates, skips refunded or unpaid rows), with the columns guessed and the choice remembered per header set (`ledger_mappings`). Or Stripe: with `stripe_token` saved in Settings, `stripe.ts` pages through `GET /v1/checkout/sessions?status=complete` and reads `amount_total`, `currency`, `created`, `customer_details.email`, `client_reference_id` and `metadata.utm_*`.
- **Matching** (`match.ts`, code rules only): utm_content, then utm_campaign, names a Draft (`draft-12`) or one Tracked link; else the landing page matches one Tracked link's address; else can't trace. A campaign or page shared by two Posts is can't trace, never a guess.
- Every new sale is one `ledger_sales` row (unique per Brand, source and order id, so nothing comes in twice) and one `sale` event in the shared shape. "Make more like it" writes a `winner` event for the top Post and goes to Plan.
- **Ask about your money** (a Page): `askJson` writes one SELECT; `guardSql` (`ask.ts`) allows one SELECT only, no comments, PRAGMA, ATTACH, WITH or schema prefixes, only the allow-listed tables, then wraps it so each table is this Brand's rows only and adds `LIMIT 50`. No query, a refused query or no rows: "Lore can't tell from what it has". The page also lists money per customer.

## Currencies

Sales are never added across currencies. Each currency is totalled by itself; the one with the most money this week is the headline, This week, Last week and Can't trace; the others are named under This week ("plus 240 EUR") and have their own rows in the table. Each panel, sale and customer row shows its own currency. There is no exchange rate, so "most money" compares the plain numbers.

## Reads and writes

Reads `drafts`, `links`, `events` (and the tables above for questions). Writes `ledger_sales`, `ledger_mappings`, `events` (`sale`, `winner`), `receipts` (through `askJson`).

## Not done

- Stripe was built against its documented shapes and tested with fixtures only; there is no Stripe key on this Mac (a fake key against the real API gives the 401 path). Stripe keeps Payment Link UTM codes only in the redirect URL, not on the Checkout Session, so a Stripe sale is tied by `client_reference_id=draft-12` on the Payment Link or by `metadata.utm_*`.
- "This week" is the last 7 days, "last week" the 7 before.
