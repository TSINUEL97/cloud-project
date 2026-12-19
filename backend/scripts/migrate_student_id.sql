-- Run this in Supabase SQL Editor if the tables do not exist yet.
-- If the backend has already created the tables via SQLAlchemy, skip this file entirely
-- and let Render redeploy the backend against Supabase — the tables will be created correctly.

CREATE TABLE IF NOT EXISTS users (
    id          VARCHAR(36)  PRIMARY KEY,
    student_id  VARCHAR(4)   NOT NULL UNIQUE,
    password_hash VARCHAR(255) NOT NULL,
    created_at  TIMESTAMPTZ  NOT NULL DEFAULT now(),
    CONSTRAINT chk_users_student_id CHECK (student_id ~ '^\d{4}$')
);

CREATE INDEX IF NOT EXISTS ix_users_student_id ON users (student_id);
