BEGIN;
CREATE SCHEMA catalog; CREATE SCHEMA student; CREATE SCHEMA chat;

CREATE TABLE student.app_user (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  auth_sub uuid NOT NULL UNIQUE,        -- id from the sign-in service. Only used at sign-in.
  email text NOT NULL UNIQUE CHECK (lower(email) LIKE '%@sfu.ca'),
  name text NOT NULL CHECK (length(name) <= 200),
  role text NOT NULL DEFAULT 'student' CHECK (role IN ('student','advisor','admin'))
);

-- ---------- catalog ----------
CREATE TABLE catalog.term (
  code int PRIMARY KEY,                 -- SFU term code, e.g. 1271 = Spring 2027
  year int NOT NULL,
  season text NOT NULL CHECK (season IN ('spring','summer','fall')),
  UNIQUE (year, season)
);
INSERT INTO catalog.term
SELECT (y - 1900) * 10 + s.digit, y, s.season
FROM generate_series(2000, 2045) y, (VALUES (1,'spring'),(4,'summer'),(7,'fall')) s(digit, season);

CREATE TABLE catalog.grade (
  letter text PRIMARY KEY,
  points numeric(3,2),                  -- NULL = not in GPA
  rank int,                             -- higher is better; NULL = not comparable
  earns_credit boolean NOT NULL
);
INSERT INTO catalog.grade VALUES
 ('A+',4.33,11,true),('A',4.00,10,true),('A-',3.67,9,true),('B+',3.33,8,true),('B',3.00,7,true),
 ('B-',2.67,6,true),('C+',2.33,5,true),('C',2.00,4,true),('C-',1.67,3,true),('D',1.00,2,true),
 ('F',0,1,false),('FD',0,1,false),('N',0,1,false),('P',NULL,NULL,true),('W',NULL,NULL,false),
 ('CR',NULL,NULL,true),('CC',NULL,NULL,true),('AE',NULL,NULL,false),('AU',NULL,NULL,false),
 ('CF',NULL,NULL,false),('CN',NULL,NULL,false),('FX',NULL,NULL,false),('WD',NULL,NULL,false),
 ('WE',NULL,NULL,false),('DE',NULL,NULL,false),('GN',NULL,NULL,false),('IP',NULL,NULL,false);

CREATE TABLE catalog.course (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  subject text NOT NULL,
  number text NOT NULL,                 -- '360W'
  title text NOT NULL,
  units numeric(3,1) NOT NULL CHECK (units >= 0),
  level int GENERATED ALWAYS AS ((substring(number from '^[0-9]'))::int * 100) STORED,
  designations text[] NOT NULL DEFAULT '{}',   -- W, Q, B-*
  raw_api jsonb,
  UNIQUE (subject, number)
);
CREATE TABLE catalog.course_exclusion (        -- "no further credit" pairs
  course_id bigint NOT NULL REFERENCES catalog.course,
  other_id bigint NOT NULL REFERENCES catalog.course,
  PRIMARY KEY (course_id, other_id), CHECK (course_id < other_id)
);
CREATE TABLE catalog.course_rule (             -- prereqs + co-reqs, versioned
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  course_id bigint NOT NULL REFERENCES catalog.course,
  effective_term int NOT NULL REFERENCES catalog.term,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','reviewed','published')),
  rule jsonb NOT NULL CHECK (jsonb_typeof(rule) = 'object' AND rule ? 'type'),
  source_text text NOT NULL,
  source_url text,
  UNIQUE (course_id, effective_term)
);
CREATE TABLE catalog.course_unlock (           -- generated on publish
  course_rule_id bigint NOT NULL REFERENCES catalog.course_rule ON DELETE CASCADE,
  required_course_id bigint NOT NULL REFERENCES catalog.course,
  PRIMARY KEY (course_rule_id, required_course_id)
);
CREATE INDEX ON catalog.course_unlock (required_course_id);

CREATE TABLE catalog.program (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  code text NOT NULL UNIQUE,
  name text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('major','minor','concentration')),
  parent_id bigint REFERENCES catalog.program
);
CREATE TABLE catalog.program_version (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  program_id bigint NOT NULL REFERENCES catalog.program,
  calendar_term int NOT NULL REFERENCES catalog.term,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','reviewed','published')),
  sharing jsonb NOT NULL DEFAULT '{"allow": false}',
  source_url text,
  UNIQUE (program_id, calendar_term),
  UNIQUE (id, program_id)
);
CREATE TABLE catalog.requirement (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  program_version_id bigint NOT NULL REFERENCES catalog.program_version ON DELETE CASCADE,
  key text NOT NULL,
  label text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('courses','units','gpa','residency')),
  rule jsonb NOT NULL CHECK (jsonb_typeof(rule) = 'object' AND rule ? 'type'),
  source_text text NOT NULL,
  sort int NOT NULL DEFAULT 0,
  UNIQUE (program_version_id, key)
);

-- ---------- student ----------
CREATE TABLE student.student (
  user_id uuid PRIMARY KEY REFERENCES student.app_user ON DELETE CASCADE,
  -- Typed by the student and never verified, so not unique: one student can't block another's number.
  sfu_id text CHECK (sfu_id ~ '^[0-9]{9}$'),
  preferred_name text NOT NULL DEFAULT '' CHECK (length(preferred_name) <= 200),
  admission_term int REFERENCES catalog.term,
  graduation_term int REFERENCES catalog.term,
  -- Where the student moved a course, as {"programId:course": "areaId"}. Stands in for
  -- requirement_assignment until real programs are loaded into the catalog.
  area_overrides jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(area_overrides) = 'object'),
  onboarded_at timestamptz,             -- set by the first save
  version int NOT NULL DEFAULT 0        -- goes up on every save, so an old tab can't overwrite a newer plan
);
CREATE TABLE student.advisor_assignment (
  advisor_id uuid NOT NULL REFERENCES student.app_user ON DELETE CASCADE,
  student_id uuid NOT NULL REFERENCES student.student ON DELETE CASCADE,
  PRIMARY KEY (advisor_id, student_id)
);
CREATE INDEX ON student.advisor_assignment (student_id);
CREATE TABLE student.transcript_upload (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id uuid NOT NULL REFERENCES student.student ON DELETE CASCADE,
  file_path text,                               -- cleared when the PDF is deleted
  status text NOT NULL DEFAULT 'uploaded' CHECK (status IN ('uploaded','parsed','confirmed','failed')),
  uploaded_at timestamptz NOT NULL DEFAULT now(),
  confirmed_at timestamptz,
  UNIQUE (id, student_id)
);
CREATE INDEX ON student.transcript_upload (student_id);
CREATE TABLE student.student_program (
  student_id uuid NOT NULL REFERENCES student.student ON DELETE CASCADE,
  program_id bigint NOT NULL REFERENCES catalog.program,
  program_version_id bigint NOT NULL,
  confirmed_by uuid REFERENCES student.app_user,
  confirmed_at timestamptz,
  PRIMARY KEY (student_id, program_id),
  FOREIGN KEY (program_version_id, program_id) REFERENCES catalog.program_version (id, program_id),
  CHECK ((confirmed_by IS NULL) = (confirmed_at IS NULL))
);
CREATE TABLE student.student_term (
  student_id uuid NOT NULL REFERENCES student.student ON DELETE CASCADE,
  term int NOT NULL REFERENCES catalog.term,
  is_coop boolean NOT NULL DEFAULT false,
  coop_course text CHECK (length(coop_course) <= 80),
  PRIMARY KEY (student_id, term),
  CHECK (is_coop OR coop_course IS NULL)
);
CREATE TABLE student.course_attempt (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  student_id uuid NOT NULL REFERENCES student.student ON DELETE CASCADE,
  course_id bigint REFERENCES catalog.course,   -- NULL for unmatched / transfer "BUS 1XX"
  raw_code text NOT NULL,
  title text NOT NULL DEFAULT '' CHECK (length(title) <= 200),
  term int REFERENCES catalog.term,             -- NULL = planned but not placed in a term yet
  units numeric(3,1) NOT NULL CHECK (units >= 0),
  status text NOT NULL CHECK (status IN ('completed','in_progress','planned')),
  grade text REFERENCES catalog.grade,
  is_transfer boolean NOT NULL DEFAULT false,
  source text NOT NULL CHECK (source IN ('transcript','manual','sfu_feed')),
  upload_id uuid,
  UNIQUE NULLS NOT DISTINCT (student_id, raw_code, term),
  UNIQUE (id, student_id),
  FOREIGN KEY (upload_id, student_id) REFERENCES student.transcript_upload (id, student_id),
  CHECK ((status = 'completed') = (grade IS NOT NULL)),
  CHECK (term IS NOT NULL OR status = 'planned')
);
CREATE INDEX ON student.course_attempt (student_id, course_id);
CREATE TABLE student.requirement_assignment (
  student_id uuid NOT NULL REFERENCES student.student ON DELETE CASCADE,
  attempt_id bigint NOT NULL,
  requirement_id bigint NOT NULL REFERENCES catalog.requirement,
  origin text NOT NULL CHECK (origin IN ('auto','student')),
  PRIMARY KEY (attempt_id, requirement_id),
  FOREIGN KEY (attempt_id, student_id) REFERENCES student.course_attempt (id, student_id) ON DELETE CASCADE
);
CREATE INDEX ON student.requirement_assignment (student_id);
CREATE TABLE student.advisor_request (          -- "Ask an advisor"; future approvals reuse this
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  student_id uuid NOT NULL REFERENCES student.student ON DELETE CASCADE,
  requirement_id bigint REFERENCES catalog.requirement,
  course_rule_id bigint REFERENCES catalog.course_rule,
  context jsonb NOT NULL DEFAULT '{}',
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','approved','rejected','closed')),
  decided_by uuid REFERENCES student.app_user,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON student.advisor_request (student_id);
CREATE TABLE student.data_error_report (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  student_id uuid NOT NULL REFERENCES student.student ON DELETE CASCADE,
  requirement_id bigint REFERENCES catalog.requirement,
  course_id bigint REFERENCES catalog.course,
  message text NOT NULL,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','fixed','dismissed')),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- ---------- chat ----------
CREATE TABLE chat.conversation (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  student_id uuid NOT NULL REFERENCES student.student ON DELETE CASCADE,
  advisor_id uuid NOT NULL REFERENCES student.app_user,
  advisor_request_id bigint REFERENCES student.advisor_request,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON chat.conversation (student_id);
CREATE INDEX ON chat.conversation (advisor_id);
CREATE TABLE chat.message (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  conversation_id bigint NOT NULL REFERENCES chat.conversation ON DELETE CASCADE,
  sender_id uuid NOT NULL REFERENCES student.app_user,
  body text NOT NULL CHECK (length(body) BETWEEN 1 AND 5000),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON chat.message (conversation_id, id);
COMMIT;
