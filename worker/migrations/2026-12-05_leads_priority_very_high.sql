-- Leads top priority label: "critical" is now "very high".
-- Keep the stored value in sync with LEAD_PRIORITIES / LEAD_PRIORITY_OPTIONS.
UPDATE leads SET priority = 'very high' WHERE priority = 'critical';
