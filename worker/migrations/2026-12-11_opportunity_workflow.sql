CREATE TABLE IF NOT EXISTS opportunity_tasks (
  research_id TEXT PRIMARY KEY REFERENCES opportunity_research(id),
  organisation_id TEXT NOT NULL, created_by TEXT NOT NULL, reviewer_id TEXT,
  status TEXT NOT NULL CHECK(status IN ('requested','assigned','in_review','information_required','validated')),
  scope TEXT NOT NULL, attachments TEXT NOT NULL DEFAULT '[]', fee TEXT,
  consent_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  question TEXT, reply TEXT, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS opportunity_assignee ON opportunity_tasks(reviewer_id,status);
CREATE TABLE IF NOT EXISTS opportunity_events (
  id INTEGER PRIMARY KEY, organisation_id TEXT NOT NULL, assessment_id TEXT NOT NULL,
  research_id TEXT, actor TEXT NOT NULL, action TEXT NOT NULL, detail TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS opportunity_timeline ON opportunity_events(research_id,id);
CREATE TABLE IF NOT EXISTS opportunity_catalog (
  version INTEGER PRIMARY KEY, routes TEXT NOT NULL, author TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TRIGGER IF NOT EXISTS oi_created AFTER INSERT ON opportunity_assessments BEGIN
  INSERT INTO opportunity_events(organisation_id,assessment_id,actor,action,detail)
  VALUES(NEW.organisation_id,NEW.id,NEW.created_by,'created',NEW.field_origins);
END;
CREATE TRIGGER IF NOT EXISTS oi_saved AFTER UPDATE OF revision ON opportunity_assessments BEGIN
  INSERT INTO opportunity_events(organisation_id,assessment_id,actor,action,detail)
  VALUES(NEW.organisation_id,NEW.id,NEW.created_by,CASE WHEN NEW.consent_at IS NULL THEN 'saved' ELSE 'consent' END,
    json_object('revision',NEW.revision,'selected',json_extract(NEW.form_input,'$.selected')));
END;
CREATE TRIGGER IF NOT EXISTS oi_queued AFTER INSERT ON opportunity_research BEGIN
  INSERT INTO opportunity_events(organisation_id,assessment_id,research_id,actor,action,detail)
  VALUES(NEW.organisation_id,NEW.assessment_id,NEW.id,NEW.created_by,'queued',NEW.prompt_version);
END;
CREATE TRIGGER IF NOT EXISTS oi_progress AFTER UPDATE OF status ON opportunity_research BEGIN
  INSERT INTO opportunity_events(organisation_id,assessment_id,research_id,actor,action,detail)
  VALUES(NEW.organisation_id,NEW.assessment_id,NEW.id,'worker',NEW.status,coalesce(json_extract(OLD.input,'$.phase'),'institution'));
END;
CREATE TRIGGER IF NOT EXISTS oi_requested AFTER INSERT ON opportunity_tasks BEGIN
  INSERT INTO opportunity_events(organisation_id,assessment_id,research_id,actor,action)
  SELECT NEW.organisation_id,assessment_id,NEW.research_id,NEW.created_by,'requested' FROM opportunity_research WHERE id=NEW.research_id;
  INSERT INTO opportunity_events(organisation_id,assessment_id,research_id,actor,action)
  SELECT NEW.organisation_id,assessment_id,NEW.research_id,'dispatcher','assigned' FROM opportunity_research WHERE id=NEW.research_id AND NEW.reviewer_id IS NOT NULL;
END;
CREATE TRIGGER IF NOT EXISTS oi_transition AFTER UPDATE OF status ON opportunity_tasks BEGIN
  INSERT INTO opportunity_events(organisation_id,assessment_id,research_id,actor,action,detail)
  SELECT NEW.organisation_id,assessment_id,NEW.research_id,
    CASE WHEN OLD.status='information_required' AND NEW.status='in_review' THEN NEW.created_by ELSE NEW.reviewer_id END,
    NEW.status,CASE WHEN NEW.status='information_required' THEN NEW.question WHEN OLD.status='information_required' THEN NEW.reply END
    FROM opportunity_research WHERE id=NEW.research_id;
END;
CREATE TRIGGER IF NOT EXISTS oi_published AFTER INSERT ON opportunity_reviews BEGIN
  UPDATE opportunity_tasks SET status='validated',updated_at=CURRENT_TIMESTAMP WHERE research_id=NEW.research_id;
  INSERT INTO opportunity_events(organisation_id,assessment_id,research_id,actor,action,detail)
  SELECT organisation_id,assessment_id,id,NEW.reviewer,'expert_report_ready',json_object('version',NEW.version,'decision',NEW.decision,'reason',NEW.rationale)
    FROM opportunity_research WHERE id=NEW.research_id;
END;
