-- Auto plan settings. Only the choices are saved: the app works the plan out from them each time.
ALTER TABLE student.student
  ADD COLUMN auto_plan jsonb NOT NULL DEFAULT '{"on": false, "summers": false, "coops": 0}'
    CHECK (jsonb_typeof(auto_plan) = 'object');
