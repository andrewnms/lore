export const schema: string[] = [
  `CREATE TABLE IF NOT EXISTS studio_reels (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    brand_id INTEGER NOT NULL,
    idea TEXT NOT NULL,
    reel_json TEXT NOT NULL,
    voice_json TEXT,
    video_path TEXT,
    grade_json TEXT,
    fixes INTEGER NOT NULL DEFAULT 0,
    draft_id INTEGER,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  )`,
  `CREATE INDEX IF NOT EXISTS studio_reels_brand ON studio_reels (brand_id, id)`,
  `CREATE TABLE IF NOT EXISTS studio_pictures (
    reel_id INTEGER NOT NULL,
    scene INTEGER NOT NULL,
    path TEXT NOT NULL,
    PRIMARY KEY (reel_id, scene)
  )`,
  `ALTER TABLE studio_pictures ADD COLUMN auto INTEGER NOT NULL DEFAULT 0`,
]
