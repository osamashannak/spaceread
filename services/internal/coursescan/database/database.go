package database

import (
	"context"
	"encoding/json"
	"errors"
	"strconv"

	"github.com/jackc/pgx/v5"
	"github.com/osamashannak/uaeu-space/services/internal/coursescan"
	"github.com/osamashannak/uaeu-space/services/pkg/database"
	"github.com/osamashannak/uaeu-space/services/pkg/virustotal"
)

type ScanDB struct {
	db *database.DB
}

func New(db *database.DB) *ScanDB {
	return &ScanDB{db: db}
}

// UnscannedFiles puts reported files first, then the review queue, because it
// can't be reviewed until it is scanned, then public files, then files that were
// already rejected. Files that failed before go last. Deleted and erased ones are left alone.
func (db *ScanDB) UnscannedFiles(ctx context.Context) ([]coursescan.File, error) {
	return db.listFiles(ctx, `
		SELECT id, name, blob_name, '', NULL::text
		FROM course.file f
		WHERE scan_status = 'pending' AND vt_analysis_id IS NULL AND deleted_at IS NULL AND erased_at IS NULL
		ORDER BY scan_attempts,
			EXISTS (SELECT 1 FROM course.file_report r WHERE r.file_id = f.id AND r.resolved_at IS NULL) DESC,
			reviewed, visible DESC, created_at DESC`)
}

func (db *ScanDB) AwaitingAnalysis(ctx context.Context) ([]coursescan.File, error) {
	return db.listFiles(ctx, `
		SELECT id, name, blob_name, vt_analysis_id, scan_report::text
		FROM course.file
		WHERE scan_status = 'pending' AND vt_analysis_id IS NOT NULL
		ORDER BY reviewed, visible DESC, created_at DESC`)
}

func (db *ScanDB) listFiles(ctx context.Context, query string) ([]coursescan.File, error) {
	rows, err := db.db.Pool.Query(ctx, query)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, func(row pgx.CollectableRow) (coursescan.File, error) {
		var (
			file   coursescan.File
			report *string
		)
		if err := row.Scan(&file.ID, &file.Name, &file.BlobName, &file.AnalysisID, &report); err != nil {
			return file, err
		}
		if report != nil {
			if err := json.Unmarshal([]byte(*report), &file.Report); err != nil {
				return file, err
			}
		}
		return file, nil
	})
}

// FindCopy prefers a finished result over an analysis that is still running.
// Old results are ignored because detection improves over time.
func (db *ScanDB) FindCopy(ctx context.Context, fileID int64, sha256 string) (*coursescan.Copy, error) {
	var (
		analysisID *string
		stats      *string
	)
	err := db.db.Pool.QueryRow(ctx, `
		SELECT vt_analysis_id, vt_report::text
		FROM course.file
		WHERE sha256 = $1
		  AND id <> $2
		  AND (
			(scan_status IN ('clean', 'suspicious', 'malicious') AND vt_report IS NOT NULL
				AND scanned_at > now() - interval '30 days')
			OR (scan_status = 'pending' AND vt_analysis_id IS NOT NULL)
		  )
		ORDER BY (scan_status <> 'pending') DESC, scanned_at DESC NULLS LAST
		LIMIT 1`, sha256, fileID).Scan(&analysisID, &stats)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}

	result := &coursescan.Copy{}
	if stats != nil {
		result.VirusTotal = &virustotal.Stats{}
		if err := json.Unmarshal([]byte(*stats), result.VirusTotal); err != nil {
			return nil, err
		}
	} else if analysisID != nil {
		result.AnalysisID = *analysisID
	}
	return result, nil
}

func (db *ScanDB) SaveHash(ctx context.Context, fileID int64, sha256 string) error {
	_, err := db.db.Pool.Exec(ctx, `UPDATE course.file SET sha256 = $2 WHERE id = $1`, fileID, sha256)
	return err
}

func (db *ScanDB) SaveAnalysis(ctx context.Context, fileID int64, analysisID string, report coursescan.Report) error {
	encoded, err := json.Marshal(report)
	if err != nil {
		return err
	}
	// Clear old VirusTotal results so a rescan can't be mistaken for a finished one.
	_, err = db.db.Pool.Exec(ctx, `
		UPDATE course.file
		SET vt_analysis_id = $2, scan_report = $3::jsonb, vt_report = NULL
		WHERE id = $1`, fileID, analysisID, string(encoded))
	return err
}

// SaveResult also takes down a public file that turns out to be malicious and
// puts it back in the review queue. A clean file that was already decided on in
// the same course needs no review.
func (db *ScanDB) SaveResult(ctx context.Context, fileID int64, result coursescan.Result) error {
	report, err := json.Marshal(result.Report)
	if err != nil {
		return err
	}
	var stats *string
	if result.VirusTotal != nil {
		encoded, err := json.Marshal(result.VirusTotal)
		if err != nil {
			return err
		}
		text := string(encoded)
		stats = &text
	}

	return pgx.BeginFunc(ctx, db.db.Pool, func(tx pgx.Tx) error {
		if _, err := tx.Exec(ctx, `
			UPDATE course.file
			SET scan_status = $2,
				scan_report = $3::jsonb,
				vt_report = $4::json,
				vt_analysis_id = NULL,
				scan_attempts = 0,
				scanned_at = now()
			WHERE id = $1`, fileID, result.Status, string(report), stats); err != nil {
			return err
		}
		if result.Status == coursescan.StatusClean {
			return settleCopies(ctx, tx, fileID)
		}
		if result.Status != coursescan.StatusMalicious {
			return nil
		}

		hidden, err := tx.Exec(ctx, `
			UPDATE course.file SET visible = false, reviewed = false WHERE id = $1 AND visible`, fileID)
		if err != nil || hidden.RowsAffected() == 0 {
			return err
		}
		_, err = tx.Exec(ctx, `
			INSERT INTO moderation.action_log (target_type, target_id, action, note, previous_state, next_state)
			VALUES ('course_file', $1, 'hide', 'Hidden automatically: the malware scan flagged this file.',
				'{"visible": true}'::jsonb, '{"visible": false, "reviewed": false}'::jsonb)`,
			strconv.FormatInt(fileID, 10))
		return err
	})
}

// settleCopies applies earlier decisions on identical files in the same course to
// a clean file. At most one of the statements changes it.
func settleCopies(ctx context.Context, tx pgx.Tx, fileID int64) error {
	// A new copy of an approved file stays hidden.
	if _, err := tx.Exec(ctx, `
		WITH marked AS (
			UPDATE course.file f
			SET visible = false, reviewed = true, reviewed_at = now()
			FROM course.file old
			WHERE f.id = $1 AND old.id = f.id AND NOT f.reviewed
			  AND EXISTS (
				SELECT 1 FROM course.file copy
				WHERE copy.sha256 = f.sha256 AND copy.course_tag = f.course_tag AND copy.id <> f.id
				  AND copy.visible AND copy.reviewed)
			RETURNING f.id, old.visible
		)
		INSERT INTO moderation.action_log (target_type, target_id, action, note, previous_state, next_state)
		SELECT 'course_file', id::text, 'mark_duplicate',
			'Marked automatically: an identical file is already approved in this course.',
			jsonb_build_object('visible', visible, 'reviewed', false),
			jsonb_build_object('visible', false, 'reviewed', true)
		FROM marked`, fileID); err != nil {
		return err
	}

	// A new copy of a rejected file is rejected for the same reason. Hidden
	// duplicates have no reason, so they don't count as rejected.
	if _, err := tx.Exec(ctx, `
		WITH rejected AS (
			UPDATE course.file f
			SET reviewed = true, reviewed_at = now(), moderation_reason_code = earlier.moderation_reason_code
			FROM (
				SELECT copy.id, copy.moderation_reason_code
				FROM course.file own
				JOIN course.file copy ON copy.sha256 = own.sha256 AND copy.course_tag = own.course_tag AND copy.id <> own.id
				WHERE own.id = $1 AND copy.reviewed AND NOT copy.visible AND copy.moderation_reason_code IS NOT NULL
				ORDER BY copy.reviewed_at DESC NULLS LAST, copy.id DESC
				LIMIT 1
			) earlier
			WHERE f.id = $1 AND NOT f.reviewed AND NOT f.visible
			RETURNING f.id, earlier.id AS earlier_id, f.moderation_reason_code
		)
		INSERT INTO moderation.action_log (target_type, target_id, action, reason_code, note, previous_state, next_state)
		SELECT 'course_file', id::text, 'reject', moderation_reason_code,
			'Rejected automatically: identical to file ' || earlier_id || ', which was rejected in this course.',
			jsonb_build_object('visible', false, 'reviewed', false),
			jsonb_build_object('visible', false, 'reviewed', true, 'moderation_reason_code', moderation_reason_code)
		FROM rejected`, fileID); err != nil {
		return err
	}

	// Files approved before they were scanned can turn out to be identical. Only
	// the most downloaded one stays public.
	_, err := tx.Exec(ctx, `
		WITH copies AS (
			SELECT copy.id,
				first_value(copy.id) OVER (ORDER BY copy.download_count DESC, copy.id) AS kept_id
			FROM course.file own
			JOIN course.file copy ON copy.sha256 = own.sha256 AND copy.course_tag = own.course_tag
			WHERE own.id = $1 AND own.visible AND own.reviewed
			  AND copy.visible AND copy.reviewed AND copy.scan_status = 'clean'
		), hidden AS (
			UPDATE course.file f SET visible = false
			FROM copies
			WHERE f.id = copies.id AND copies.id <> copies.kept_id
			RETURNING f.id, copies.kept_id
		)
		INSERT INTO moderation.action_log (target_type, target_id, action, note, previous_state, next_state)
		SELECT 'course_file', id::text, 'mark_duplicate',
			'Hidden automatically: identical to file ' || kept_id || ', which is public in this course.',
			'{"visible": true, "reviewed": true}'::jsonb, '{"visible": false, "reviewed": true}'::jsonb
		FROM hidden`, fileID)
	return err
}

func (db *ScanDB) SaveFailure(ctx context.Context, fileID int64, reason string, maxAttempts int) error {
	report, err := json.Marshal(coursescan.Report{Error: reason})
	if err != nil {
		return err
	}
	_, err = db.db.Pool.Exec(ctx, `
		UPDATE course.file
		SET scan_attempts = scan_attempts + 1,
			scan_status = CASE WHEN scan_attempts + 1 >= $2 THEN 'error' ELSE 'pending' END,
			scanned_at = CASE WHEN scan_attempts + 1 >= $2 THEN now() ELSE scanned_at END,
			scan_report = $3::jsonb,
			vt_report = NULL,
			vt_analysis_id = NULL
		WHERE id = $1`, fileID, maxAttempts, string(report))
	return err
}
