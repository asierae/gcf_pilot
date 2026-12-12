CREATE TABLE IF NOT EXISTS opportunity_research (
  id TEXT PRIMARY KEY, assessment_id TEXT NOT NULL, organisation_id TEXT NOT NULL, created_by TEXT NOT NULL,
  revision INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'queued', input TEXT NOT NULL,
  output TEXT, error TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, started_at TEXT,
  model TEXT NOT NULL, prompt_version TEXT NOT NULL, UNIQUE(assessment_id, revision)
);
CREATE INDEX IF NOT EXISTS opportunity_research_queue ON opportunity_research(status, created_at);
