-- When the student got into a faculty or program, like {"beedie": "2025-7"}. Some SFU rules depend on it,
-- and it can be later than admission to SFU. Missing means we don't know, so those rules say to ask an advisor.
BEGIN;
ALTER TABLE student.student ADD COLUMN program_admission jsonb NOT NULL DEFAULT '{}'
  CHECK (jsonb_typeof(program_admission) = 'object');
COMMIT;
