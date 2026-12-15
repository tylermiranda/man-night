-- Allow 'assign' in rotation_overrides action CHECK constraint and repair 2026-W53 (Dec 29) back to Eric

CREATE TABLE IF NOT EXISTS rotation_overrides_new (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  dinner_id INTEGER NOT NULL REFERENCES dinners(id) ON DELETE CASCADE,
  action TEXT NOT NULL CHECK (action IN ('pass', 'swap', 'assign')),
  from_slug TEXT NOT NULL,
  to_slug TEXT NOT NULL,
  actor_slug TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

INSERT INTO rotation_overrides_new (id, dinner_id, action, from_slug, to_slug, actor_slug, created_at)
SELECT id, dinner_id, action, from_slug, to_slug, actor_slug, created_at
FROM rotation_overrides;

DROP TABLE rotation_overrides;

ALTER TABLE rotation_overrides_new RENAME TO rotation_overrides;

CREATE INDEX IF NOT EXISTS idx_rotation_overrides_dinner ON rotation_overrides(dinner_id, created_at DESC);

UPDATE dinners
SET host_slug = 'eric',
    host_label = 'Eric',
    raw_summary = 'Man Night @ Eric''s',
    updated_at = datetime('now')
WHERE week_key = '2026-W53'
  AND dinner_date = '2026-12-29'
  AND host_slug = 'jacob'
  AND status = 'scheduled'
  AND restaurant_id IS NULL;
