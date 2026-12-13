CREATE TABLE IF NOT EXISTS listings (
  id          TEXT PRIMARY KEY,          -- "<source>:<source item id>"
  source      TEXT NOT NULL,             -- skelbiu | varle | skytech
  kind        TEXT NOT NULL,             -- used | new
  category    TEXT NOT NULL,             -- gpu | cpu
  part_id     TEXT,                      -- matched part from src/data, NULL if unmatched
  title       TEXT NOT NULL,
  price       REAL NOT NULL,             -- EUR
  city        TEXT,
  url         TEXT NOT NULL,
  image       TEXT,
  posted      TEXT,                      -- source's own "posted" text, e.g. "prieš 3 val."
  in_stock    INTEGER NOT NULL DEFAULT 1,
  flags       TEXT NOT NULL DEFAULT '',  -- comma list: multi, outlier
  first_seen  INTEGER NOT NULL,          -- unix seconds
  last_seen   INTEGER NOT NULL,
  details     TEXT                       -- description snippet (skelbiu), searched by the search box
);
CREATE INDEX IF NOT EXISTS idx_listings_part ON listings(part_id, kind, price);
CREATE INDEX IF NOT EXISTS idx_listings_seen ON listings(last_seen);

CREATE TABLE IF NOT EXISTS meta (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
