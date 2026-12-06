ALTER TABLE student_folders
  ADD COLUMN student_id uuid REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN student_permission text NOT NULL DEFAULT 'view'
    CHECK (student_permission IN ('view','edit'));
CREATE INDEX student_folders_student_idx ON student_folders(student_id)
  WHERE student_id IS NOT NULL;
