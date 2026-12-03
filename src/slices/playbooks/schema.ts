export const schema: string[] = [
  `CREATE TABLE IF NOT EXISTS playbooks_runs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    brand_id INTEGER NOT NULL,
    job TEXT NOT NULL,
    job_title TEXT NOT NULL,
    inputs_json TEXT,
    receipt_id INTEGER,
    ok INTEGER NOT NULL,
    answer_json TEXT,
    draft_ids_json TEXT,
    error TEXT,
    ms INTEGER,
    at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  )`,
  'CREATE INDEX IF NOT EXISTS playbooks_runs_brand ON playbooks_runs (brand_id, id)',
]
