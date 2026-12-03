export const schema: string[] = [
  `CREATE TABLE IF NOT EXISTS swipes_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    brand_id INTEGER NOT NULL,
    origin TEXT NOT NULL,
    source TEXT NOT NULL,
    url TEXT,
    name TEXT NOT NULL,
    line TEXT NOT NULL,
    note TEXT,
    picture_path TEXT,
    rival_id INTEGER,
    rival_name TEXT,
    outlier REAL,
    teardown_json TEXT,
    created_at TEXT NOT NULL,
    UNIQUE(brand_id, url)
  )`,
  'CREATE INDEX IF NOT EXISTS swipes_items_brand ON swipes_items (brand_id, origin, created_at)',
]
