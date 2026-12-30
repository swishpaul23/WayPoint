-- Units from another school or exams, as one total. The transcript doesn't list them by course.
ALTER TABLE student.student
  ADD COLUMN transfer_units numeric(4,1) NOT NULL DEFAULT 0 CHECK (transfer_units BETWEEN 0 AND 200);
