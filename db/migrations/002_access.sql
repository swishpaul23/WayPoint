BEGIN;
-- Login roles are members of these. None of them owns a table, so row-level security applies.
CREATE ROLE api_rw NOLOGIN; CREATE ROLE ingest_rw NOLOGIN; CREATE ROLE chat_rw NOLOGIN;

CREATE FUNCTION student.me() RETURNS uuid LANGUAGE sql STABLE AS
$$ SELECT nullif(current_setting('app.user_id', true), '')::uuid $$;

CREATE FUNCTION student.can_access(sid uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT sid = student.me()
      OR EXISTS (SELECT 1 FROM student.advisor_assignment a WHERE a.student_id = sid AND a.advisor_id = student.me())
      OR EXISTS (SELECT 1 FROM chat.conversation c WHERE c.student_id = sid AND c.advisor_id = student.me())
$$;
CREATE FUNCTION student.is_admin() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT EXISTS (SELECT 1 FROM student.app_user WHERE id = student.me() AND role = 'admin')
$$;
CREATE FUNCTION student.is_advisor(uid uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT EXISTS (SELECT 1 FROM student.app_user WHERE id = uid AND role = 'advisor')
$$;

GRANT USAGE ON SCHEMA catalog, student TO api_rw, ingest_rw, chat_rw;
GRANT USAGE ON SCHEMA chat TO api_rw, chat_rw;

GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA catalog TO api_rw;
REVOKE INSERT, UPDATE, DELETE ON catalog.grade FROM api_rw;
GRANT SELECT, INSERT, UPDATE ON catalog.term, catalog.course, catalog.course_exclusion,
  catalog.course_rule, catalog.program, catalog.program_version, catalog.requirement TO ingest_rw;
GRANT SELECT ON catalog.grade TO ingest_rw;

GRANT SELECT ON student.app_user, student.advisor_assignment TO api_rw;
GRANT UPDATE (name) ON student.app_user TO api_rw;      -- never email or role
GRANT SELECT, UPDATE ON student.student TO api_rw;
GRANT SELECT, INSERT, UPDATE, DELETE ON student.transcript_upload, student.student_program,
  student.student_term, student.course_attempt, student.requirement_assignment,
  student.advisor_request, student.data_error_report TO api_rw;
GRANT SELECT, UPDATE ON student.transcript_upload, student.student TO ingest_rw;
GRANT SELECT, INSERT, UPDATE ON student.course_attempt TO ingest_rw;

GRANT SELECT ON student.app_user, student.advisor_request TO chat_rw;
GRANT SELECT ON chat.conversation, chat.message TO api_rw;
GRANT SELECT, INSERT ON chat.conversation, chat.message TO chat_rw;

-- Student data. Advisors can read; only the student writes.
DO $$
DECLARE t text; col text;
BEGIN
  FOREACH t IN ARRAY ARRAY['student','transcript_upload','student_term','course_attempt',
                           'requirement_assignment','student_program','advisor_request'] LOOP
    col := CASE WHEN t = 'student' THEN 'user_id' ELSE 'student_id' END;
    EXECUTE format('ALTER TABLE student.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY read ON student.%I FOR SELECT USING (student.can_access(%I))', t, col);
  END LOOP;
  FOREACH t IN ARRAY ARRAY['student','transcript_upload','student_term','course_attempt',
                           'requirement_assignment'] LOOP
    col := CASE WHEN t = 'student' THEN 'user_id' ELSE 'student_id' END;
    EXECUTE format('CREATE POLICY own_write ON student.%I USING (%I = student.me()) WITH CHECK (%I = student.me())', t, col, col);
  END LOOP;
END $$;

-- Student edits own program choice but can't confirm it; an advisor with access confirms.
CREATE POLICY own_write ON student.student_program
  USING (student_id = student.me())
  WITH CHECK (student_id = student.me() AND confirmed_by IS NULL);
CREATE POLICY advisor_confirm ON student.student_program FOR UPDATE
  USING (student_id <> student.me() AND student.can_access(student_id))
  WITH CHECK (confirmed_by = student.me());
CREATE POLICY own_write ON student.advisor_request
  USING (student_id = student.me())
  WITH CHECK (student_id = student.me() AND status IN ('open','closed') AND decided_by IS NULL);
CREATE POLICY advisor_decide ON student.advisor_request FOR UPDATE
  USING (student_id <> student.me() AND student.can_access(student_id))
  WITH CHECK (decided_by = student.me());

ALTER TABLE student.data_error_report ENABLE ROW LEVEL SECURITY;
CREATE POLICY own ON student.data_error_report USING (student_id = student.me() OR student.is_admin());

ALTER TABLE student.advisor_assignment ENABLE ROW LEVEL SECURITY;
CREATE POLICY visible ON student.advisor_assignment FOR SELECT
  USING (student.me() IN (student_id, advisor_id));

ALTER TABLE student.app_user ENABLE ROW LEVEL SECURITY;
CREATE POLICY visible ON student.app_user FOR SELECT
  USING (id = student.me() OR role = 'advisor' OR student.can_access(id));
CREATE POLICY own_name ON student.app_user FOR UPDATE
  USING (id = student.me()) WITH CHECK (id = student.me());

ALTER TABLE chat.conversation ENABLE ROW LEVEL SECURITY;
CREATE POLICY member ON chat.conversation FOR SELECT
  USING (student.me() IN (student_id, advisor_id));
-- Only a student opens a chat, only for themselves, only with a real advisor.
CREATE POLICY open_own ON chat.conversation FOR INSERT
  WITH CHECK (student_id = student.me() AND student.is_advisor(advisor_id));
ALTER TABLE chat.message ENABLE ROW LEVEL SECURITY;
CREATE POLICY member ON chat.message
  USING (EXISTS (SELECT 1 FROM chat.conversation c WHERE c.id = conversation_id))
  WITH CHECK (sender_id = student.me()
              AND EXISTS (SELECT 1 FROM chat.conversation c WHERE c.id = conversation_id));

-- Catalog. Everyone reads the plain facts, students see only published rules, admins write.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['term','course','course_exclusion','course_unlock','program'] LOOP
    EXECUTE format('ALTER TABLE catalog.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY read ON catalog.%I FOR SELECT USING (true)', t);
    EXECUTE format('CREATE POLICY admin ON catalog.%I TO api_rw USING (student.is_admin())', t);
    EXECUTE format('CREATE POLICY ingest ON catalog.%I TO ingest_rw USING (true)', t);
  END LOOP;
END $$;
ALTER TABLE catalog.program_version ENABLE ROW LEVEL SECURITY;
CREATE POLICY read ON catalog.program_version FOR SELECT USING (status = 'published' OR student.is_admin());
CREATE POLICY admin ON catalog.program_version TO api_rw USING (student.is_admin());
CREATE POLICY ingest ON catalog.program_version TO ingest_rw USING (true) WITH CHECK (status = 'draft');
ALTER TABLE catalog.course_rule ENABLE ROW LEVEL SECURITY;
CREATE POLICY read ON catalog.course_rule FOR SELECT USING (status = 'published' OR student.is_admin());
CREATE POLICY admin ON catalog.course_rule TO api_rw USING (student.is_admin());
CREATE POLICY ingest ON catalog.course_rule TO ingest_rw USING (true) WITH CHECK (status = 'draft');
ALTER TABLE catalog.requirement ENABLE ROW LEVEL SECURITY;
CREATE POLICY read ON catalog.requirement FOR SELECT
  USING (EXISTS (SELECT 1 FROM catalog.program_version v WHERE v.id = program_version_id));
CREATE POLICY admin ON catalog.requirement TO api_rw USING (student.is_admin());
CREATE POLICY ingest ON catalog.requirement TO ingest_rw
  USING (EXISTS (SELECT 1 FROM catalog.program_version v WHERE v.id = program_version_id AND v.status = 'draft'));
COMMIT;
