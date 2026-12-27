-- True for a review that was published without the safety check, because the check failed.
-- Moderators see it in the queue of held reviews until one of them decides.
ALTER TABLE professor.review
    ADD COLUMN IF NOT EXISTS unchecked boolean NOT NULL DEFAULT false;
