-- Set when the student who uploaded a file deletes it. The row stays, like the one of a deleted review.
ALTER TABLE course.file
    ADD COLUMN IF NOT EXISTS deleted_at timestamp with time zone;
