ALTER TABLE courses ADD COLUMN trashed_at timestamptz;
ALTER TABLE boards ADD COLUMN trashed_at timestamptz;
CREATE INDEX courses_trash_idx ON courses(owner_id, trashed_at DESC) WHERE trashed_at IS NOT NULL;
CREATE INDEX boards_trash_idx ON boards(trashed_at DESC) WHERE trashed_at IS NOT NULL;

CREATE VIEW live_courses AS SELECT * FROM courses WHERE trashed_at IS NULL;
CREATE VIEW live_lessons AS SELECT l.* FROM lessons l JOIN live_courses c ON c.id=l.course_id;
CREATE VIEW live_boards AS SELECT b.* FROM boards b JOIN live_lessons l ON l.id=b.lesson_id WHERE b.trashed_at IS NULL;
CREATE VIEW live_share_links AS SELECT a.* FROM access_links a
WHERE a.course_id IN (SELECT id FROM live_courses)
   OR a.lesson_id IN (SELECT id FROM live_lessons)
   OR a.board_id IN (SELECT id FROM live_boards);
