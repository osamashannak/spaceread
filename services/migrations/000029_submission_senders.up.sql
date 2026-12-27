-- Saves where every submission came from. Replies, reports, files and requests had no address of
-- their own, so the admin site showed the one of the browser's first visit instead.
--
-- ip_checked is false for everything saved before this: the sender could choose the address.
ALTER TABLE professor.review
    ADD COLUMN IF NOT EXISTS ip_address inet,
    ADD COLUMN IF NOT EXISTS user_agent text,
    ADD COLUMN IF NOT EXISTS ip_checked boolean NOT NULL DEFAULT false;
ALTER TABLE professor.review_rating
    ADD COLUMN IF NOT EXISTS ip_address inet,
    ADD COLUMN IF NOT EXISTS user_agent text,
    ADD COLUMN IF NOT EXISTS ip_checked boolean NOT NULL DEFAULT false;
ALTER TABLE professor.review_attachment
    ADD COLUMN IF NOT EXISTS ip_address inet,
    ADD COLUMN IF NOT EXISTS user_agent text,
    ADD COLUMN IF NOT EXISTS ip_checked boolean NOT NULL DEFAULT false;
ALTER TABLE professor.review_reply
    ADD COLUMN IF NOT EXISTS ip_address inet,
    ADD COLUMN IF NOT EXISTS user_agent text,
    ADD COLUMN IF NOT EXISTS ip_checked boolean NOT NULL DEFAULT false;
ALTER TABLE professor.review_report
    ADD COLUMN IF NOT EXISTS ip_address inet,
    ADD COLUMN IF NOT EXISTS user_agent text,
    ADD COLUMN IF NOT EXISTS ip_checked boolean NOT NULL DEFAULT false;
ALTER TABLE professor.professor_request
    ADD COLUMN IF NOT EXISTS ip_address inet,
    ADD COLUMN IF NOT EXISTS user_agent text,
    ADD COLUMN IF NOT EXISTS ip_checked boolean NOT NULL DEFAULT false;
ALTER TABLE course.file
    ADD COLUMN IF NOT EXISTS ip_address inet,
    ADD COLUMN IF NOT EXISTS user_agent text,
    ADD COLUMN IF NOT EXISTS ip_checked boolean NOT NULL DEFAULT false;
ALTER TABLE course.file_report
    ADD COLUMN IF NOT EXISTS ip_address inet,
    ADD COLUMN IF NOT EXISTS user_agent text,
    ADD COLUMN IF NOT EXISTS ip_checked boolean NOT NULL DEFAULT false;
ALTER TABLE account.session
    ADD COLUMN IF NOT EXISTS ip_checked boolean NOT NULL DEFAULT false;
ALTER TABLE account.login_session
    ADD COLUMN IF NOT EXISTS ip_checked boolean NOT NULL DEFAULT false;
