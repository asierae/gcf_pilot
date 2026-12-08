-- Richer per-user activity: client IP, free-text detail and the affected
-- entity. The old triggers are dropped because the Worker now writes the
-- contact event together with the lead update, which lets it store context
-- the trigger could not see (IP, whether the request came from staff).
ALTER TABLE user_activity ADD COLUMN ip TEXT;
ALTER TABLE user_activity ADD COLUMN detail TEXT;
ALTER TABLE user_activity ADD COLUMN entity TEXT;

DROP TRIGGER IF EXISTS lead_contact_update;
DROP TRIGGER IF EXISTS lead_contact_insert;

CREATE INDEX IF NOT EXISTS idx_activity_time ON user_activity(occurred_at);
