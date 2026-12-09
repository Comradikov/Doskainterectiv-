CREATE TABLE theory_notes (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
    title text NOT NULL CHECK (length(trim(title)) BETWEEN 1 AND 200),
    subject text NOT NULL DEFAULT '',
    level text NOT NULL DEFAULT '',
    body text NOT NULL DEFAULT '',
    example text NOT NULL DEFAULT '',
    exercise text NOT NULL DEFAULT '',
    answer text NOT NULL DEFAULT '',
    version bigint NOT NULL DEFAULT 1,
    updated_at timestamptz NOT NULL DEFAULT now(),
    archived_at timestamptz,
    UNIQUE (owner_id,id)
);
CREATE INDEX theory_notes_list ON theory_notes(owner_id,updated_at DESC,id);
ALTER TABLE library_files ADD UNIQUE(owner_id,id);
CREATE TABLE theory_files (
    owner_id uuid NOT NULL,
    note_id uuid NOT NULL,
    file_id uuid NOT NULL,
    position smallint NOT NULL,
    PRIMARY KEY(note_id,file_id),
    FOREIGN KEY(owner_id,note_id) REFERENCES theory_notes(owner_id,id) ON DELETE CASCADE,
    FOREIGN KEY(owner_id,file_id) REFERENCES library_files(owner_id,id) ON DELETE CASCADE
);
CREATE INDEX theory_files_source ON theory_files(owner_id,file_id);
