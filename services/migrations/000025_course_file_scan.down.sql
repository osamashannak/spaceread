DROP INDEX IF EXISTS course.course_file_sha256_index;

ALTER TABLE course.file
    DROP CONSTRAINT IF EXISTS course_file_scan_status_check,
    DROP COLUMN IF EXISTS vt_analysis_id,
    DROP COLUMN IF EXISTS scanned_at,
    DROP COLUMN IF EXISTS scan_attempts,
    DROP COLUMN IF EXISTS scan_report,
    DROP COLUMN IF EXISTS scan_status,
    DROP COLUMN IF EXISTS sha256;
