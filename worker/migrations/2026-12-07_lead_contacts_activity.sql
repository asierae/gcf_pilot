ALTER TABLE leads ADD COLUMN contacts TEXT;
ALTER TABLE leads ADD COLUMN contacted_by TEXT;
ALTER TABLE leads ADD COLUMN contacted_by_id TEXT;
ALTER TABLE users ADD COLUMN invited_until TEXT;

-- Preserve order and put the legacy role on the first address only.
WITH RECURSIVE parts(id, rest, email, position) AS (
  SELECT id, contact_email || ';', '', 0 FROM leads WHERE trim(contact_email) <> ''
  UNION ALL
  SELECT id, substr(rest, instr(rest, ';') + 1),
         trim(substr(rest, 1, instr(rest, ';') - 1)), position + 1
  FROM parts WHERE rest <> ''
), grouped AS (
  SELECT id, json_group_array(json_object('email', email, 'role',
         CASE WHEN position = 1 THEN coalesce(contact_role, '') ELSE '' END)) AS items
  FROM (SELECT p.*, l.contact_role FROM parts p JOIN leads l USING(id)
        WHERE email <> '' ORDER BY p.id, position) GROUP BY id
)
UPDATE leads SET contacts = grouped.items, contact_email = json_extract(grouped.items, '$[0].email')
FROM grouped WHERE leads.id = grouped.id;

UPDATE users SET invited_until = (
  SELECT max(expires_at) FROM user_tokens
  WHERE user_id = users.id AND kind = 'invite' AND used_at IS NULL
) WHERE password_hash IS NULL;

CREATE TABLE IF NOT EXISTS staff_sessions (
  digest TEXT PRIMARY KEY, user_id TEXT NOT NULL, legacy_name TEXT, expires_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS user_activity (
  user_id TEXT NOT NULL, username TEXT NOT NULL, kind TEXT NOT NULL,
  lead_id TEXT, occurred_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_activity_user_time ON user_activity(user_id, occurred_at);
CREATE TRIGGER IF NOT EXISTS revoke_staff_access AFTER UPDATE OF role,status,email,password_hash ON users
WHEN OLD.role IS NOT NEW.role OR OLD.status IS NOT NEW.status OR OLD.email IS NOT NEW.email OR OLD.password_hash IS NOT NEW.password_hash
BEGIN
  DELETE FROM staff_sessions WHERE user_id = NEW.id;
  DELETE FROM user_tokens WHERE user_id = NEW.id AND (OLD.role IS NOT NEW.role OR OLD.email IS NOT NEW.email);
END;
CREATE TRIGGER IF NOT EXISTS lead_contact_update AFTER UPDATE OF status ON leads
WHEN NEW.status = 'Contacted' AND OLD.status IS NOT 'Contacted' AND NEW.contacted_by_id IS NOT NULL
BEGIN
  INSERT INTO user_activity(user_id,username,kind,lead_id)
  VALUES (NEW.contacted_by_id,NEW.contacted_by,'contact',NEW.id);
END;
CREATE TRIGGER IF NOT EXISTS lead_contact_insert AFTER INSERT ON leads
WHEN NEW.status = 'Contacted' AND NEW.contacted_by_id IS NOT NULL
BEGIN
  INSERT INTO user_activity(user_id,username,kind,lead_id)
  VALUES (NEW.contacted_by_id,NEW.contacted_by,'contact',NEW.id);
END;
