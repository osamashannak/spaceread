-- Every existing file starts as 'pending', including files that are already
-- public. Scanning never needs a file to be visible, and approval requires
-- scan_status = 'clean'.
ALTER TABLE course.file
    ADD COLUMN IF NOT EXISTS sha256 text,
    ADD COLUMN IF NOT EXISTS scan_status text NOT NULL DEFAULT 'pending',
    ADD COLUMN IF NOT EXISTS scan_report jsonb,
    ADD COLUMN IF NOT EXISTS scan_attempts integer NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS scanned_at timestamp with time zone,
    ADD COLUMN IF NOT EXISTS vt_analysis_id text;

ALTER TABLE course.file
    ADD CONSTRAINT course_file_scan_status_check
        CHECK (scan_status IN ('pending', 'clean', 'suspicious', 'malicious', 'error'));

CREATE INDEX IF NOT EXISTS course_file_sha256_index
    ON course.file (sha256)
    WHERE sha256 IS NOT NULL;
