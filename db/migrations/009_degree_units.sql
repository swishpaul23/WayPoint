-- Co-op work terms have units that don't count toward a degree. SFU says so in each course's description.
BEGIN;
ALTER TABLE catalog.course ADD COLUMN degree_units boolean NOT NULL DEFAULT true;
COMMIT;
