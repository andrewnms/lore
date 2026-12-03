export const schema: string[] = [
  `CREATE TABLE IF NOT EXISTS outbound_people (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    brand_id INTEGER NOT NULL,
    email TEXT NOT NULL,
    name TEXT,
    company TEXT,
    role TEXT,
    notes TEXT,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    UNIQUE (brand_id, email)
  )`,
]
