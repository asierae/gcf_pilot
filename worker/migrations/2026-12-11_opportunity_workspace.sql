CREATE TABLE IF NOT EXISTS opportunity_review_drafts (
  research_id TEXT PRIMARY KEY REFERENCES opportunity_tasks(research_id),
  reviewer_id TEXT NOT NULL, revision INTEGER NOT NULL, payload TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TRIGGER IF NOT EXISTS oi_clear_draft AFTER UPDATE OF status ON opportunity_tasks
WHEN NEW.status='validated' OR NEW.reviewer_id IS NOT OLD.reviewer_id BEGIN
  DELETE FROM opportunity_review_drafts WHERE research_id=NEW.research_id;
END;
CREATE TRIGGER IF NOT EXISTS oi_draft_event AFTER INSERT ON opportunity_review_drafts BEGIN
  INSERT INTO opportunity_events(organisation_id,assessment_id,research_id,actor,action,detail)
  SELECT organisation_id,assessment_id,id,NEW.reviewer_id,'review_saved',json_object('revision',NEW.revision,'action',json_extract(NEW.payload,'$.action'))
  FROM opportunity_research WHERE id=NEW.research_id;
END;
CREATE TRIGGER IF NOT EXISTS oi_injection_event AFTER INSERT ON opportunity_research BEGIN
  INSERT INTO opportunity_events(organisation_id,assessment_id,research_id,actor,action,detail)
  SELECT NEW.organisation_id,NEW.assessment_id,NEW.id,'worker','instruction_excluded',value
  FROM json_each(NEW.input,'$.limitations') WHERE value LIKE 'Untrusted instruction flagged and excluded:%';
END;
CREATE TRIGGER IF NOT EXISTS oi_consent_snapshot AFTER UPDATE OF consent_at ON opportunity_assessments
WHEN NEW.consent_at IS NOT NULL BEGIN
  INSERT INTO opportunity_events(organisation_id,assessment_id,actor,action,detail)
  VALUES(NEW.organisation_id,NEW.id,NEW.created_by,'consent_snapshot',
    json_object('version',NEW.consent_text_version,'at',NEW.consent_at,'revision',NEW.revision,
      'origins',json(NEW.field_origins),'selected',json_extract(NEW.form_input,'$.selected')));
END;
