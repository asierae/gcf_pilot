CREATE TABLE IF NOT EXISTS opportunity_policy_search (
  country TEXT PRIMARY KEY,
  lease TEXT, lease_until INTEGER NOT NULL DEFAULT 0,
  checked_at TEXT, retry_at INTEGER NOT NULL DEFAULT 0,
  result TEXT
);
