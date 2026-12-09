CREATE TABLE library_folders (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
    parent_id uuid,
    name text NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 180),
    UNIQUE (owner_id, id),
    FOREIGN KEY (owner_id, parent_id) REFERENCES library_folders(owner_id, id)
);
CREATE UNIQUE INDEX library_folder_name ON library_folders(owner_id, parent_id, lower(name COLLATE "und-x-icu")) NULLS NOT DISTINCT;

CREATE TABLE library_files (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
    folder_id uuid,
    name text NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 240),
    description text NOT NULL DEFAULT '',
    tags text[] NOT NULL DEFAULT '{}',
    favorite boolean NOT NULL DEFAULT false,
    object_key text NOT NULL UNIQUE,
    content_type text NOT NULL,
    size bigint NOT NULL CHECK (size >= 0),
    search_excerpt text NOT NULL DEFAULT '',
    created_at timestamptz NOT NULL DEFAULT now(),
    trashed_at timestamptz,
    FOREIGN KEY (owner_id, folder_id) REFERENCES library_folders(owner_id, id)
);
CREATE INDEX library_file_location ON library_files(owner_id, folder_id);
CREATE INDEX library_file_date ON library_files(owner_id, created_at DESC, id);
CREATE FUNCTION library_enqueue_blob() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    INSERT INTO storage_deletions(key) VALUES (OLD.object_key) ON CONFLICT DO NOTHING;
    RETURN OLD;
END;
$$;
CREATE TRIGGER library_file_removed AFTER DELETE ON library_files
    FOR EACH ROW EXECUTE FUNCTION library_enqueue_blob();
