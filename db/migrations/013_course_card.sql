-- What the course card shows: SFU's calendar description and how the course is taught (LEC, TUT, LAB, SEM).
-- Empty means not known. The live database already has `description`, added by hand on 2026-12-30.
BEGIN;
ALTER TABLE catalog.course_term
  ADD COLUMN IF NOT EXISTS description text,
  ADD COLUMN IF NOT EXISTS components text[];
COMMIT;
