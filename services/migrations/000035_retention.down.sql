CREATE TABLE IF NOT EXISTS course.access_token
(
    client_address inet                                   NOT NULL,
    query_params   text                                   NOT NULL,
    expires_on     timestamp with time zone               NOT NULL,
    created_at     timestamp with time zone DEFAULT now() NOT NULL,
    PRIMARY KEY (client_address, query_params)
);

DELETE FROM analytics.daily_count WHERE kind = 'new_visitor';

ALTER TABLE analytics.daily_count
    DROP CONSTRAINT daily_count_kind_check,
    ADD CONSTRAINT daily_count_kind_check
        CHECK (kind IN ('professor_view', 'course_view', 'file_download'));

DELETE FROM moderation.action_log WHERE target_type = 'account';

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
            'course'
        ));

ALTER TABLE course.file
    DROP COLUMN IF EXISTS erased_at;
