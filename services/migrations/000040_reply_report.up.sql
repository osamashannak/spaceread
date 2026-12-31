CREATE TABLE IF NOT EXISTS professor.reply_report (
    id bigint PRIMARY KEY,
    reply_id bigint NOT NULL REFERENCES professor.review_reply(id) ON DELETE CASCADE,
    reason text NOT NULL,
    session_id bigint REFERENCES account.session(id) ON DELETE SET NULL,
    user_id bigint REFERENCES account."user"(id) ON DELETE SET NULL,
    created_at timestamp with time zone NOT NULL DEFAULT now(),
    resolved_at timestamp with time zone,
    resolver_user_id bigint REFERENCES account."user"(id) ON DELETE SET NULL,
    ip_address inet,
    user_agent text,
    ip_checked boolean NOT NULL DEFAULT false
);

ALTER TABLE professor.reply_report ENABLE ROW LEVEL SECURITY;

-- One open report per session and reply; also finds a reply's open reports.
CREATE UNIQUE INDEX IF NOT EXISTS reply_report_open_index
    ON professor.reply_report (reply_id, session_id)
    WHERE resolved_at IS NULL;

CREATE INDEX IF NOT EXISTS reply_report_reply_index
    ON professor.reply_report (reply_id);

CREATE INDEX IF NOT EXISTS reply_report_session_index
    ON professor.reply_report (session_id);
