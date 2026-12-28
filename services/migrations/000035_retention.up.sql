-- Set when a rejected file's contents are erased, a year after the decision. The row stays with the
-- checksum, so the same file is still recognized when somebody uploads it again.
ALTER TABLE course.file
    ADD COLUMN IF NOT EXISTS erased_at timestamp with time zone;

-- Allow erased accounts to be logged.
ALTER TABLE moderation.action_log
    DROP CONSTRAINT moderation_action_log_target_type_check,
    ADD CONSTRAINT moderation_action_log_target_type_check
        CHECK (target_type IN (
            'professor_review',
            'review_reply',
            'review_attachment',
            'review_report',
            'review_rating',
            'course_file',
            'professor_request',
            'professor',
            'course',
            'account'
        ));

-- Visits from browsers that never posted are erased after 90 days, so the admin statistics keep how many
-- there were each day. Visits between August 2025 and November 2026 were saved without a date. Their ids
-- say when they were made, so those are counted here, and every other visit when it is erased.
ALTER TABLE analytics.daily_count
    DROP CONSTRAINT daily_count_kind_check,
    ADD CONSTRAINT daily_count_kind_check
        CHECK (kind IN ('professor_view', 'course_view', 'file_download', 'new_visitor'));

INSERT INTO analytics.daily_count (day, kind, target, count)
SELECT (to_timestamp(((id >> 22) + 1491696000000) / 1000.0) AT TIME ZONE 'Asia/Dubai')::date, 'new_visitor', '', count(*)
FROM account.session
WHERE created_at IS NULL
GROUP BY 1;

-- Download links used to be saved here for each IP address. Nothing reads them anymore.
DROP TABLE IF EXISTS course.access_token;
