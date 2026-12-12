CREATE TABLE IF NOT EXISTS opportunity_reviews (
  research_id TEXT NOT NULL REFERENCES opportunity_research(id), version INTEGER NOT NULL,
  reviewer TEXT NOT NULL, published_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  decision TEXT NOT NULL, rationale TEXT NOT NULL, assessment TEXT NOT NULL,
  PRIMARY KEY (research_id, version)
);
