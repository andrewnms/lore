export const schema: string[] = [
  `CREATE TABLE IF NOT EXISTS ledger_sales (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    brand_id INTEGER NOT NULL,
    source TEXT NOT NULL CHECK (source IN ('stripe', 'csv')),
    external_id TEXT NOT NULL,
    amount REAL NOT NULL,
    currency TEXT NOT NULL DEFAULT 'usd',
    email TEXT,
    at TEXT NOT NULL,
    utm_source TEXT,
    utm_medium TEXT,
    utm_campaign TEXT,
    utm_content TEXT,
    landing_page TEXT,
    draft_id INTEGER,
    link_id INTEGER,
    rule TEXT NOT NULL,
    event_id INTEGER,
    file_name TEXT,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    UNIQUE (brand_id, source, external_id)
  )`,
  'CREATE INDEX IF NOT EXISTS ledger_sales_by_time ON ledger_sales (brand_id, at)',
  `CREATE TABLE IF NOT EXISTS ledger_mappings (
    brand_id INTEGER NOT NULL,
    header_key TEXT NOT NULL,
    mapping_json TEXT NOT NULL,
    PRIMARY KEY (brand_id, header_key)
  )`,
]
