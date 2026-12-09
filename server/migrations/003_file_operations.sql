LOCK TABLE library_files IN SHARE ROW EXCLUSIVE MODE;

-- File cards can share immutable bytes. Trash still holds a reference.
CREATE TABLE library_blobs (
    object_key text PRIMARY KEY,
    owner_id uuid NOT NULL,
    size bigint NOT NULL,
    refs bigint NOT NULL CHECK (refs >= 0),
    UNIQUE (owner_id, object_key)
);
INSERT INTO library_blobs(object_key,owner_id,size,refs)
    SELECT object_key,owner_id,size,1 FROM library_files;

ALTER TABLE library_files DROP CONSTRAINT library_files_object_key_key;
CREATE INDEX library_file_blob ON library_files(object_key);
ALTER TABLE library_files ADD FOREIGN KEY (owner_id,object_key)
    REFERENCES library_blobs(owner_id,object_key);

CREATE FUNCTION library_retain_blob() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    INSERT INTO library_blobs(object_key,owner_id,size,refs)
    VALUES (NEW.object_key,NEW.owner_id,NEW.size,1)
    ON CONFLICT (object_key) DO UPDATE SET refs=library_blobs.refs+1
        WHERE library_blobs.owner_id=NEW.owner_id AND library_blobs.size=NEW.size;
    IF NOT FOUND THEN RAISE EXCEPTION 'Invalid library blob reference'; END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER library_file_added BEFORE INSERT ON library_files
    FOR EACH ROW EXECUTE FUNCTION library_retain_blob();

CREATE OR REPLACE FUNCTION library_enqueue_blob() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE remaining bigint;
BEGIN
    UPDATE library_blobs SET refs=refs-1 WHERE object_key=OLD.object_key RETURNING refs INTO STRICT remaining;
    IF remaining=0 THEN
        DELETE FROM library_blobs WHERE object_key=OLD.object_key;
        INSERT INTO storage_deletions(key) VALUES (OLD.object_key) ON CONFLICT DO NOTHING;
    END IF;
    RETURN OLD;
END;
$$;

CREATE TABLE library_operation_receipts (
    owner_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
    request_id uuid NOT NULL,
    fingerprint text NOT NULL,
    result_ids uuid[] NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY(owner_id,request_id)
);
CREATE INDEX library_receipt_age ON library_operation_receipts(owner_id,created_at);
