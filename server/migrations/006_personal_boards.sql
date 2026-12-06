ALTER TABLE courses ADD COLUMN personal boolean NOT NULL DEFAULT false;
CREATE UNIQUE INDEX courses_personal_owner_idx ON courses(owner_id) WHERE personal;
