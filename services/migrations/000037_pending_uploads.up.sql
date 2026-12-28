-- Files that a browser may send straight to storage. Each one waits here until the server has checked what
-- arrived, and becomes a course.file with the same id. The daily job erases the ones that never got that far.
CREATE TABLE IF NOT EXISTS course.pending_upload
(
    id         bigint PRIMARY KEY,
    session_id bigint                   NOT NULL,
    course_tag text                     NOT NULL,
    name       text                     NOT NULL,
    ip_address inet,
    created_at timestamp with time zone NOT NULL DEFAULT now()
);

ALTER TABLE course.pending_upload ENABLE ROW LEVEL SECURITY;
