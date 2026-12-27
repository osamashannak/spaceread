ALTER TABLE professor.review
    DROP COLUMN IF EXISTS user_agent,
    DROP COLUMN IF EXISTS ip_checked;
ALTER TABLE professor.review_rating
    DROP COLUMN IF EXISTS user_agent,
    DROP COLUMN IF EXISTS ip_checked;
ALTER TABLE professor.review_attachment
    DROP COLUMN IF EXISTS user_agent,
    DROP COLUMN IF EXISTS ip_checked;
ALTER TABLE professor.review_reply
    DROP COLUMN IF EXISTS ip_address,
    DROP COLUMN IF EXISTS user_agent,
    DROP COLUMN IF EXISTS ip_checked;
ALTER TABLE professor.review_report
    DROP COLUMN IF EXISTS ip_address,
    DROP COLUMN IF EXISTS user_agent,
    DROP COLUMN IF EXISTS ip_checked;
ALTER TABLE professor.professor_request
    DROP COLUMN IF EXISTS ip_address,
    DROP COLUMN IF EXISTS user_agent,
    DROP COLUMN IF EXISTS ip_checked;
ALTER TABLE course.file
    DROP COLUMN IF EXISTS ip_address,
    DROP COLUMN IF EXISTS user_agent,
    DROP COLUMN IF EXISTS ip_checked;
ALTER TABLE course.file_report
    DROP COLUMN IF EXISTS ip_address,
    DROP COLUMN IF EXISTS user_agent,
    DROP COLUMN IF EXISTS ip_checked;
ALTER TABLE account.session
    DROP COLUMN IF EXISTS ip_checked;
ALTER TABLE account.login_session
    DROP COLUMN IF EXISTS ip_checked;
