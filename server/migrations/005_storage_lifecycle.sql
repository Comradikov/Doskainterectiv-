CREATE TABLE storage_objects (key text PRIMARY KEY, created_at timestamptz NOT NULL DEFAULT now());
INSERT INTO storage_objects(key) SELECT DISTINCT object_key FROM materials WHERE object_key IS NOT NULL;
ALTER TABLE materials ADD CONSTRAINT materials_storage_key_fk FOREIGN KEY(object_key) REFERENCES storage_objects(key);
CREATE INDEX materials_storage_key_idx ON materials(object_key) WHERE object_key IS NOT NULL;

CREATE TABLE storage_deletions (
 key text PRIMARY KEY,
 attempts integer NOT NULL DEFAULT 0,
 retry_after timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX storage_deletions_retry_idx ON storage_deletions(retry_after);

CREATE FUNCTION enqueue_unreferenced_storage() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF OLD.object_key IS NOT NULL THEN
  -- Serialize against the foreign-key checks performed when a lesson is copied.
  PERFORM 1 FROM storage_objects WHERE key=OLD.object_key FOR UPDATE;
  IF NOT EXISTS (SELECT 1 FROM materials WHERE object_key=OLD.object_key) THEN
   DELETE FROM storage_objects WHERE key=OLD.object_key;
   INSERT INTO storage_deletions(key) VALUES(OLD.object_key) ON CONFLICT DO NOTHING;
  END IF;
 END IF;
 RETURN OLD;
END;
$$;

CREATE TRIGGER materials_storage_deleted AFTER DELETE ON materials
 FOR EACH ROW EXECUTE FUNCTION enqueue_unreferenced_storage();
