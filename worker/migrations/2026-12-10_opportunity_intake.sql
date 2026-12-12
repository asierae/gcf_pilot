CREATE TABLE IF NOT EXISTS opportunity_assessments (
  id TEXT PRIMARY KEY,
  organisation_id TEXT NOT NULL,
  created_by TEXT NOT NULL,
  organisation_snapshot TEXT NOT NULL,
  form_input TEXT NOT NULL,
  field_origins TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1,
  consent_at TEXT,
  consent_text_version TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS opportunity_owner ON opportunity_assessments(organisation_id, created_by, updated_at);
