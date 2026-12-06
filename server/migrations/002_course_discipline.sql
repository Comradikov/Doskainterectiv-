ALTER TABLE courses ADD COLUMN discipline text NOT NULL DEFAULT 'other'
 CHECK (discipline IN ('algebra', 'geometry', 'other'));

UPDATE courses
SET discipline = CASE
  WHEN lower(subject || ' ' || name) ~ 'геометр|geometry' THEN 'geometry'
  WHEN lower(subject || ' ' || name) ~ 'алгебр|algebra' THEN 'algebra'
  ELSE 'other'
END;

CREATE INDEX courses_owner_discipline_idx ON courses(owner_id, discipline);
