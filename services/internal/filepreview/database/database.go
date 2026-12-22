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

func (db *PreviewDB) StartPreview(ctx context.Context, sha256 string) error {
	_, err := db.db.Pool.Exec(ctx, `
		UPDATE course.file
		SET scan_report = jsonb_set(COALESCE(scan_report, '{}'::jsonb), '{preview}', jsonb_build_object(
			'version', 0, 'status', 'failed', 'converted', false, 'hidden', '[]'::jsonb,
			'attempts', COALESCE((scan_report->'preview'->>'attempts')::int, 0) + 1))
		WHERE sha256 = $1 AND scan_status = 'clean'`, sha256)
	return err
}

// SavePreview keeps the preview in the scan report, so a rescan clears both.
func (db *PreviewDB) SavePreview(ctx context.Context, sha256 string, preview filepreview.Preview) error {
	encoded, err := json.Marshal(preview)
	if err != nil {
		return err
	}
	_, err = db.db.Pool.Exec(ctx, `
		UPDATE course.file
		SET scan_report = jsonb_set(COALESCE(scan_report, '{}'::jsonb), '{preview}', $2::jsonb)
		WHERE sha256 = $1 AND scan_status = 'clean'`, sha256, string(encoded))
	return err
}
