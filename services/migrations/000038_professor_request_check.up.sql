-- What the daily check found out about each request to add a professor, from the universities' own staff
-- lists. The clear requests are settled by it, and moderators see this next to the others.
CREATE TABLE IF NOT EXISTS professor.professor_request_check (
    request_id bigint PRIMARY KEY REFERENCES professor.professor_request(id) ON DELETE CASCADE,
    result text NOT NULL
        CONSTRAINT professor_request_check_result_check
        CHECK (result IN ('add', 'listed', 'dismiss', 'unclear')),
    note text NOT NULL,
    -- The professor's official details, as far as they are known. They are empty when nobody was found.
    name text NOT NULL DEFAULT '',
    email text NOT NULL DEFAULT '',
    university text NOT NULL DEFAULT '',
    college text NOT NULL DEFAULT '',
    url text NOT NULL DEFAULT '',
    checked_at timestamp with time zone NOT NULL DEFAULT now()
);

ALTER TABLE professor.professor_request_check ENABLE ROW LEVEL SECURITY;
