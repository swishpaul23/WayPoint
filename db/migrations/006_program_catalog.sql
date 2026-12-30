-- Room for every SFU program and the university-wide rules, with offering history and a review step.
BEGIN;

-- University and faculty rules are programs too. A student is linked to a version of each,
-- so the calendar term can differ between university, faculty and program, as SFU allows.
ALTER TABLE catalog.program DROP CONSTRAINT program_kind_check;
ALTER TABLE catalog.program ADD CONSTRAINT program_kind_check CHECK (kind IN
  ('university','faculty','major','honours','joint_major','joint_honours','minor','extended_minor','concentration','certificate'));

-- Calendar pages as fetched. The fingerprint shows which pages changed in a new calendar.
CREATE TABLE catalog.source_page (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  url text NOT NULL,
  calendar_term int NOT NULL REFERENCES catalog.term,
  sha256 text NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  content text NOT NULL,
  fetched_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (url, calendar_term, sha256)
);

-- One row per term a course was offered. Title, units and WQB labels change over time, so each
-- term keeps its own. catalog.course holds the latest.
CREATE TABLE catalog.course_term (
  course_id bigint NOT NULL REFERENCES catalog.course ON DELETE CASCADE,
  term int NOT NULL REFERENCES catalog.term,
  title text NOT NULL,
  units numeric(3,1) NOT NULL CHECK (units >= 0),
  designations text[] NOT NULL DEFAULT '{}',
  prerequisites text NOT NULL DEFAULT '',   -- SFU's wording. course_rule holds the checked version.
  corequisites text NOT NULL DEFAULT '',
  sections int NOT NULL CHECK (sections > 0),
  PRIMARY KEY (course_id, term)
);
CREATE INDEX ON catalog.course_term (term);

-- Sections inside sections, as the checklist and graph show them. A section only groups others.
ALTER TABLE catalog.requirement
  ADD COLUMN parent_id bigint,
  -- false = only looks at courses, so they can count elsewhere too: WQB, GPA, residency, unit totals.
  ADD COLUMN uses_courses boolean NOT NULL DEFAULT true,
  ALTER COLUMN rule DROP NOT NULL,
  DROP CONSTRAINT requirement_kind_check,
  ADD CONSTRAINT requirement_kind_check CHECK (kind IN ('section','courses','units','gpa','residency','wqb','manual')),
  ADD CONSTRAINT requirement_section_check CHECK ((kind = 'section') = (rule IS NULL)),
  ADD CONSTRAINT requirement_looks_only_check CHECK (kind NOT IN ('gpa','residency') OR NOT uses_courses),
  ADD CONSTRAINT requirement_not_own_parent CHECK (parent_id <> id),
  ADD UNIQUE (id, program_version_id),
  ADD FOREIGN KEY (parent_id, program_version_id) REFERENCES catalog.requirement (id, program_version_id) ON DELETE CASCADE;
CREATE INDEX ON catalog.requirement (parent_id);

-- Nothing leaves draft without a named reviewer.
ALTER TABLE catalog.program_version
  ADD COLUMN source_page_id bigint REFERENCES catalog.source_page,
  ADD COLUMN reviewed_by uuid REFERENCES student.app_user,
  ADD COLUMN reviewed_at timestamptz,
  ADD CONSTRAINT program_version_reviewed_check
    CHECK ((status = 'draft') = (reviewed_by IS NULL) AND (status = 'draft') = (reviewed_at IS NULL));
ALTER TABLE catalog.course_rule
  ADD COLUMN reviewed_by uuid REFERENCES student.app_user,
  ADD COLUMN reviewed_at timestamptz,
  ADD CONSTRAINT course_rule_reviewed_check
    CHECK ((status = 'draft') = (reviewed_by IS NULL) AND (status = 'draft') = (reviewed_at IS NULL));

-- Records who approved a rule. The caller can't name someone else, and changing an approved rule
-- puts the new person's name on it. In the SQL editor nobody is signed in, so there reviewed_by
-- has to be given by hand.
CREATE FUNCTION catalog.stamp_review() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE stamp text[] := ARRAY['status','reviewed_by','reviewed_at'];
BEGIN
  IF NEW.status = 'draft' THEN
    NEW.reviewed_by := NULL; NEW.reviewed_at := NULL;
  ELSIF TG_OP = 'INSERT' OR OLD.status = 'draft' OR to_jsonb(NEW) - stamp IS DISTINCT FROM to_jsonb(OLD) - stamp THEN
    NEW.reviewed_by := coalesce(student.me(), NEW.reviewed_by); NEW.reviewed_at := now();
  ELSE
    NEW.reviewed_by := OLD.reviewed_by; NEW.reviewed_at := OLD.reviewed_at;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER stamp_review BEFORE INSERT OR UPDATE ON catalog.program_version
  FOR EACH ROW EXECUTE FUNCTION catalog.stamp_review();
CREATE TRIGGER stamp_review BEFORE INSERT OR UPDATE ON catalog.course_rule
  FOR EACH ROW EXECUTE FUNCTION catalog.stamp_review();

-- What was approved is what students see: put the program back to draft before editing its requirements.
CREATE FUNCTION catalog.keep_reviewed() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM catalog.program_version v WHERE v.status <> 'draft'
             AND ((TG_OP <> 'INSERT' AND v.id = OLD.program_version_id) OR (TG_OP <> 'DELETE' AND v.id = NEW.program_version_id))) THEN
    RAISE EXCEPTION 'this program has been reviewed, so set it back to draft first' USING ERRCODE = 'WP003';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END $$;
CREATE TRIGGER keep_reviewed BEFORE INSERT OR UPDATE OR DELETE ON catalog.requirement
  FOR EACH ROW EXECUTE FUNCTION catalog.keep_reviewed();

-- Whether a course came from another school. Empty = we don't know, which residency must not
-- read as "taken at SFU". Until now everything was saved as false without asking.
ALTER TABLE student.course_attempt ALTER COLUMN is_transfer DROP NOT NULL, ALTER COLUMN is_transfer DROP DEFAULT;
UPDATE student.course_attempt SET is_transfer = NULL WHERE source = 'manual';

-- ---------- access ----------
GRANT SELECT, INSERT, UPDATE, DELETE ON catalog.source_page, catalog.course_term TO api_rw;
GRANT SELECT, INSERT, UPDATE ON catalog.source_page, catalog.course_term TO ingest_rw;
GRANT DELETE ON catalog.requirement TO ingest_rw;   -- to redo a draft. Its policy covers drafts only.

ALTER TABLE catalog.course_term ENABLE ROW LEVEL SECURITY;
CREATE POLICY read ON catalog.course_term FOR SELECT USING (true);
CREATE POLICY admin ON catalog.course_term TO api_rw USING (student.is_admin());
CREATE POLICY ingest ON catalog.course_term TO ingest_rw USING (true);
-- Whole SFU pages are for reviewers, not for showing in the app.
ALTER TABLE catalog.source_page ENABLE ROW LEVEL SECURITY;
CREATE POLICY admin ON catalog.source_page TO api_rw USING (student.is_admin());
CREATE POLICY ingest ON catalog.source_page TO ingest_rw USING (true);

-- Ingestion could turn an approved rule back into a draft and overwrite it. Now it can read
-- every rule, but only change drafts.
DROP POLICY ingest ON catalog.program_version;
CREATE POLICY ingest_read ON catalog.program_version FOR SELECT TO ingest_rw USING (true);
CREATE POLICY ingest ON catalog.program_version TO ingest_rw USING (status = 'draft') WITH CHECK (status = 'draft');
DROP POLICY ingest ON catalog.course_rule;
CREATE POLICY ingest_read ON catalog.course_rule FOR SELECT TO ingest_rw USING (true);
CREATE POLICY ingest ON catalog.course_rule TO ingest_rw USING (status = 'draft') WITH CHECK (status = 'draft');
COMMIT;
