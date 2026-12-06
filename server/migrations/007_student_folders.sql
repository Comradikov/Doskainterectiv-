-- Each folder uses the same access boundary as a course. Its dedicated lesson
-- stores homework that a tutor assigns between sessions.
ALTER TABLE lessons ADD CONSTRAINT lessons_course_id_id_unique UNIQUE(course_id,id);
CREATE TABLE student_folders (
 course_id uuid PRIMARY KEY REFERENCES courses(id) ON DELETE CASCADE,
 homework_lesson_id uuid NOT NULL UNIQUE,
 FOREIGN KEY(course_id,homework_lesson_id) REFERENCES lessons(course_id,id) ON DELETE CASCADE
);
ALTER TABLE boards ADD COLUMN is_template boolean NOT NULL DEFAULT false;
ALTER TABLE lessons ADD COLUMN discipline_override text CHECK(discipline_override IN ('algebra','geometry','other'));
