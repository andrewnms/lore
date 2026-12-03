export const schema: string[] = [
  `CREATE TABLE IF NOT EXISTS social_plan (
    draft_id INTEGER PRIMARY KEY,
    brand_id INTEGER NOT NULL,
    at TEXT NOT NULL,
    stats_at TEXT
  )`,
  'CREATE INDEX IF NOT EXISTS social_plan_by_brand ON social_plan (brand_id, at)',
  `CREATE TABLE IF NOT EXISTS social_speakers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    brand_id INTEGER NOT NULL,
    name TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT '',
    notes TEXT NOT NULL DEFAULT '',
    places TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  )`,
]
