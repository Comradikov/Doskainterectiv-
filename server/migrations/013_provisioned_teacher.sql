-- Distinguishes an operator-created login from an already registered account.
ALTER TABLE users ADD COLUMN provisioned_teacher boolean NOT NULL DEFAULT false;
