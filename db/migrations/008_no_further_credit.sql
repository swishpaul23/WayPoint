-- "No further credit" runs one way and can name a whole level or one topic, so pairs of courses can't hold it.
-- CMPT 125 blocks a later CMPT 120, but 120 then 125 is the normal path. The old table was never filled.
BEGIN;
DROP TABLE catalog.course_exclusion;
CREATE TABLE catalog.course_exclusion (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  course_id bigint NOT NULL REFERENCES catalog.course ON DELETE CASCADE,   -- the one that earns no credit
  effective_term int NOT NULL REFERENCES catalog.term,
  blocked_by jsonb NOT NULL CHECK (jsonb_typeof(blocked_by) = 'object' AND blocked_by <> '{}'),   -- a filter, as in rules
  only_if text,                                                            -- a topic or period the app can't check
  source_text text NOT NULL,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','reviewed','published')),
  reviewed_by uuid REFERENCES student.app_user,
  reviewed_at timestamptz,
  UNIQUE NULLS NOT DISTINCT (course_id, effective_term, blocked_by, only_if),
  CHECK ((status = 'draft') = (reviewed_by IS NULL) AND (status = 'draft') = (reviewed_at IS NULL))
);
CREATE TRIGGER stamp_review BEFORE INSERT OR UPDATE ON catalog.course_exclusion
  FOR EACH ROW EXECUTE FUNCTION catalog.stamp_review();

GRANT SELECT, INSERT, UPDATE, DELETE ON catalog.course_exclusion TO api_rw, ingest_rw;
ALTER TABLE catalog.course_exclusion ENABLE ROW LEVEL SECURITY;
CREATE POLICY read ON catalog.course_exclusion FOR SELECT USING (status = 'published' OR student.is_admin());
CREATE POLICY admin ON catalog.course_exclusion TO api_rw USING (student.is_admin());
CREATE POLICY ingest_read ON catalog.course_exclusion FOR SELECT TO ingest_rw USING (true);
CREATE POLICY ingest ON catalog.course_exclusion TO ingest_rw USING (status = 'draft') WITH CHECK (status = 'draft');
COMMIT;
