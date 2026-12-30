-- What the app needs before it can use the real rules. Which programs a student is in already has a table.
BEGIN;
-- Credit SFU gave for an exam, such as A Levels. It has no grade points.
INSERT INTO catalog.grade VALUES ('TR', NULL, NULL, true);
-- WQB labels of a course from elsewhere, as SFU's Progress Report lists them. Courses taken at SFU
-- get theirs from catalog.course_term, for the term they were taken.
ALTER TABLE student.course_attempt
  ADD COLUMN designations text[],
  ADD CONSTRAINT course_attempt_own_labels_check CHECK (designations IS NULL OR is_transfer IS TRUE);
COMMIT;
