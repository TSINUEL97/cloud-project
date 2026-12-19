-- Migration: replace email column with student_id on the users table
-- Run this in Supabase: SQL Editor → paste → Run

-- 1. Drop the existing unique index on email
DROP INDEX IF EXISTS ix_users_email;

-- 2. Rename the column
ALTER TABLE users RENAME COLUMN email TO student_id;

-- 3. Resize the column to 4 characters and add a format constraint
ALTER TABLE users
    ALTER COLUMN student_id TYPE VARCHAR(4),
    ADD CONSTRAINT chk_users_student_id CHECK (student_id ~ '^\d{4}$');

-- 4. Recreate the unique index under the new name
CREATE UNIQUE INDEX ix_users_student_id ON users (student_id);
