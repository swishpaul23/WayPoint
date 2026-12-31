-- Feedback from the landing page. Read it in Supabase: Table Editor, schema "student", table "feedback".
-- Anyone can send some without signing in, so the API can only add rows through this function, never read them.
BEGIN;
CREATE TABLE student.feedback (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  message text NOT NULL CHECK (length(btrim(message)) BETWEEN 1 AND 2000),
  email text CHECK (length(email) <= 254)   -- only if they want a reply
);
CREATE INDEX ON student.feedback (created_at);
ALTER TABLE student.feedback ENABLE ROW LEVEL SECURITY;   -- no policies, so nobody but the owner gets in

-- At most 60 an hour in total, so a bot can't fill the database. We keep no IP addresses to limit by person.
CREATE FUNCTION student.send_feedback(p_message text, p_email text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('student.feedback'));
  IF (SELECT count(*) FROM student.feedback WHERE created_at > now() - interval '1 hour') >= 60 THEN
    RAISE EXCEPTION 'too much feedback this hour' USING ERRCODE = 'WP004';
  END IF;
  INSERT INTO student.feedback (message, email) VALUES (p_message, p_email);
END $$;
REVOKE ALL ON student.feedback FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION student.send_feedback(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION student.send_feedback(text, text) TO api_rw;
COMMIT;
