ALTER TABLE users ADD COLUMN email_verified boolean NOT NULL DEFAULT false;
CREATE TABLE email_verifications (
 token text PRIMARY KEY,
 user_id uuid NOT NULL UNIQUE REFERENCES users ON DELETE CASCADE,
 expires_at timestamptz NOT NULL
);
