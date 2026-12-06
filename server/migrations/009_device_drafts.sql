CREATE TABLE draft_imports (
 owner_id uuid NOT NULL REFERENCES users(id), draft_id uuid NOT NULL,
 digest text NOT NULL, board_id uuid NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
 PRIMARY KEY(owner_id,draft_id,digest)
);
