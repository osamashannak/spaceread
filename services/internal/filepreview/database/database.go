package database

import (
	"context"
	"encoding/json"

	"github.com/jackc/pgx/v5"
	"github.com/osamashannak/uaeu-space/services/internal/filepreview"
	"github.com/osamashannak/uaeu-space/services/pkg/database"
)

type PreviewDB struct {
	db *database.DB
}

func New(db *database.DB) *PreviewDB {
	return &PreviewDB{db: db}
}

func (db *PreviewDB) PendingFiles(ctx context.Context) ([]filepreview.File, error) {
	rows, err := db.db.Pool.Query(ctx, `
		SELECT f.type, f.blob_name, f.sha256
		FROM course.file f
		CROSS JOIN LATERAL (
			SELECT EXISTS (SELECT 1 FROM course.file_report r WHERE r.file_id = f.id AND r.resolved_at IS NULL) AS reported,
				COALESCE((f.scan_report->'preview'->>'version')::int, 0) AS version,
				COALESCE((f.scan_report->'preview'->>'attempts')::int, 0) AS attempts
		) state
		WHERE f.scan_status = 'clean' AND f.sha256 IS NOT NULL
		  AND (NOT f.reviewed OR state.reported)
		  AND lower(split_part(f.type, ';', 1)) IN (
			'application/pdf', 'application/msword', 'application/vnd.ms-powerpoint',
			'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
			'application/vnd.openxmlformats-officedocument.presentationml.presentation',
			'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
		  AND state.version < $1 AND state.attempts < $2
		ORDER BY state.attempts, state.reported DESC, f.type = 'application/pdf', f.created_at DESC`,
		filepreview.Version, filepreview.MaxAttempts)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, pgx.RowToStructByPos[filepreview.File])
}

// UncheckedFiles lists files whose pages can be read but haven't been checked.
// Smaller files come first, so one long file can't hold up the rest.
func (db *PreviewDB) UncheckedFiles(ctx context.Context) ([]filepreview.CheckFile, error) {
	rows, err := db.db.Pool.Query(ctx, `
		SELECT f.type, f.blob_name, f.sha256, state.converted
		FROM course.file f
		CROSS JOIN LATERAL (
			SELECT EXISTS (SELECT 1 FROM course.file_report r WHERE r.file_id = f.id AND r.resolved_at IS NULL) AS reported,
				COALESCE((f.scan_report->'preview'->>'converted')::boolean, false) AS converted,
				COALESCE((f.scan_report->'check'->>'version')::int, 0) AS version,
				COALESCE((f.scan_report->'check'->>'attempts')::int, 0) AS attempts
		) state
		WHERE f.scan_status = 'clean' AND f.sha256 IS NOT NULL
		  AND (NOT f.reviewed OR state.reported)
		  AND (state.converted OR lower(split_part(f.type, ';', 1)) IN ('application/pdf', 'image/jpeg', 'image/png', 'image/webp'))
		  AND state.version < $1 AND state.attempts < $2
		ORDER BY state.attempts, state.reported DESC, f.size, f.id`,
		filepreview.CheckVersion, filepreview.MaxAttempts)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, pgx.RowToStructByPos[filepreview.CheckFile])
}

func (db *PreviewDB) CountAttempt(ctx context.Context, sha256 string, change int) error {
	_, err := db.db.Pool.Exec(ctx, `
		UPDATE course.file
		SET scan_report = jsonb_set(COALESCE(scan_report, '{}'::jsonb), '{check}', jsonb_build_object(
			'version', 0, 'attempts', GREATEST(COALESCE((scan_report->'check'->>'attempts')::int, 0) + $2, 0)))
		WHERE sha256 = $1 AND scan_status = 'clean' AND erased_at IS NULL`, sha256, change)
	return err
}

func (db *PreviewDB) SaveCheck(ctx context.Context, sha256 string, check filepreview.Check) error {
	return db.save(ctx, sha256, "check", check)
}

func (db *PreviewDB) StartPreview(ctx context.Context, sha256 string) error {
	_, err := db.db.Pool.Exec(ctx, `
		UPDATE course.file
		SET scan_report = jsonb_set(COALESCE(scan_report, '{}'::jsonb), '{preview}', jsonb_build_object(
			'version', 0, 'status', 'failed', 'converted', false, 'hidden', '[]'::jsonb,
			'attempts', COALESCE((scan_report->'preview'->>'attempts')::int, 0) + 1))
		WHERE sha256 = $1 AND scan_status = 'clean' AND erased_at IS NULL`, sha256)
	return err
}

// SavePreview keeps the preview in the scan report, so a rescan clears both.
func (db *PreviewDB) SavePreview(ctx context.Context, sha256 string, preview filepreview.Preview) error {
	return db.save(ctx, sha256, "preview", preview)
}

func (db *PreviewDB) save(ctx context.Context, sha256, key string, value any) error {
	encoded, err := json.Marshal(value)
	if err != nil {
		return err
	}
	_, err = db.db.Pool.Exec(ctx, `
		UPDATE course.file
		SET scan_report = jsonb_set(COALESCE(scan_report, '{}'::jsonb), ARRAY[$2::text], $3::jsonb)
		WHERE sha256 = $1 AND scan_status = 'clean' AND erased_at IS NULL`, sha256, key, string(encoded))
	return err
}
