-- Link a lead to the organization created when it was qualified.
-- SQLite has no IF NOT EXISTS for ADD COLUMN: run this once on existing
-- databases. Fresh databases get `organization_id` from schema.sql.
ALTER TABLE leads ADD COLUMN organization_id TEXT;
