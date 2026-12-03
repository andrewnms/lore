export const schema: string[] = [
  `CREATE TABLE IF NOT EXISTS canvas_ideas (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    brand_id INTEGER NOT NULL,
    text TEXT NOT NULL,
    source TEXT NOT NULL DEFAULT 'mine',
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    UNIQUE(brand_id, text)
  )`,
  `CREATE TABLE IF NOT EXISTS canvas_cards (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    brand_id INTEGER NOT NULL,
    ref TEXT,
    kind TEXT NOT NULL,
    title TEXT NOT NULL DEFAULT '',
    body TEXT NOT NULL DEFAULT '',
    channel TEXT,
    speaker TEXT,
    status TEXT,
    x REAL NOT NULL DEFAULT 0,
    y REAL NOT NULL DEFAULT 0,
    removed INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    UNIQUE(brand_id, ref)
  )`,
  'CREATE INDEX IF NOT EXISTS canvas_cards_brand ON canvas_cards (brand_id, removed)',
  `CREATE TABLE IF NOT EXISTS canvas_lines (
    brand_id INTEGER NOT NULL,
    from_card INTEGER NOT NULL,
    to_card INTEGER NOT NULL,
    PRIMARY KEY (from_card, to_card)
  )`,
]
