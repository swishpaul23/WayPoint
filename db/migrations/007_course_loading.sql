-- SFU lists a term's courses months before it publishes their units, labels and prerequisites, and
-- older terms are only loaded as "offered". Empty now means "not known", never zero or none.
BEGIN;
ALTER TABLE catalog.course_term
  ALTER COLUMN units DROP NOT NULL,
  ALTER COLUMN designations DROP NOT NULL, ALTER COLUMN designations DROP DEFAULT,
  ALTER COLUMN prerequisites DROP NOT NULL, ALTER COLUMN prerequisites DROP DEFAULT,
  ALTER COLUMN corequisites DROP NOT NULL, ALTER COLUMN corequisites DROP DEFAULT,
  ALTER COLUMN sections DROP NOT NULL,
  -- Units, labels and wording are published together, so they are known together.
  ADD CONSTRAINT course_term_known_check CHECK (num_nulls(units, designations, prerequisites, corequisites) IN (0, 4));
-- SFU also drops courses from a term.
GRANT DELETE ON catalog.course_term TO ingest_rw;
COMMIT;
