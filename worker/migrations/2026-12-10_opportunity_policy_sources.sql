CREATE TABLE IF NOT EXISTS opportunity_policy_sources (
  id TEXT PRIMARY KEY, country TEXT NOT NULL, title TEXT NOT NULL, issuer TEXT NOT NULL,
  url TEXT NOT NULL, section TEXT NOT NULL, excerpt TEXT NOT NULL, effective_from TEXT NOT NULL,
  effective_to TEXT NOT NULL, status TEXT NOT NULL, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS opportunity_policy_country ON opportunity_policy_sources(country, updated_at);
