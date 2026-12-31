// Package retention erases data that has been kept for as long as the Privacy Policy says
// (section 7.2). It runs with the daily course file scan.
package retention

import (
	"context"
	"errors"
	"fmt"
	"strings"

	"github.com/jackc/pgx/v5"
	"github.com/osamashannak/uaeu-space/services/internal/filepreview"
	"github.com/osamashannak/uaeu-space/services/pkg/database"
	"github.com/osamashannak/uaeu-space/services/pkg/logging"
)

// Storage deletes stored files. One that is already gone counts as deleted.
type Storage interface {
	DeleteObject(ctx context.Context, name string) error
}

// Run erases everything that is due. Whatever fails is tried again in the next run.
func Run(ctx context.Context, db *database.DB, files, previews Storage) error {
	return errors.Join(
		eraseRejectedFiles(ctx, db, files, previews),
		eraseUnfinishedUploads(ctx, db, files),
		eraseSignIns(ctx, db),
		eraseVisits(ctx, db),
	)
}

// rejectedFileIsDue matches files that moderators rejected or hid over 12 months ago, unless a report
// on them is still open. Files that were only deleted by their uploader are kept.
//
// Hiding a copy of a public file is logged, but doesn't change reviewed_at. The oldest decisions have
// no date at all, so those count from the upload.
const rejectedFileIsDue = `
	NOT f.visible AND f.reviewed AND f.erased_at IS NULL
	AND (f.deleted_at IS NULL OR f.moderation_reason_code IS NOT NULL)
	AND NOT EXISTS (SELECT 1 FROM course.file_report r WHERE r.file_id = f.id AND r.resolved_at IS NULL)
	AND COALESCE(GREATEST(f.reviewed_at, (
		SELECT max(log.created_at) FROM moderation.action_log log
		WHERE log.target_type = 'course_file' AND log.target_id = f.id::text
		  AND log.action IN ('hide', 'reject', 'mark_duplicate'))), f.created_at) < now() - interval '12 months'`

func eraseRejectedFiles(ctx context.Context, db *database.DB, files, previews Storage) error {
	rows, err := db.Pool.Query(ctx, `SELECT f.id FROM course.file f WHERE `+rejectedFileIsDue+` ORDER BY f.id`)
	if err != nil {
		return fmt.Errorf("list rejected files: %w", err)
	}
	ids, err := pgx.CollectRows(rows, pgx.RowTo[int64])
	if err != nil {
		return fmt.Errorf("list rejected files: %w", err)
	}

	erased := 0
	var failures error
	for _, id := range ids {
		done, err := eraseRejectedFile(ctx, db, files, previews, id)
		if err != nil {
			failures = errors.Join(failures, fmt.Errorf("erase file %d: %w", id, err))
		}
		if done {
			erased++
		}
	}
	logging.FromContext(ctx).Infow("erased rejected files", "due", len(ids), "erased", erased)
	return failures
}

// eraseRejectedFile deletes a file's contents and everything that describes them or the uploader. The
// row stays with the checksum and the decision, so the scan still rejects the same file next time.
func eraseRejectedFile(ctx context.Context, db *database.DB, files, previews Storage, id int64) (bool, error) {
	done := false
	err := pgx.BeginFunc(ctx, db.Pool, func(tx pgx.Tx) error {
		var (
			blobName string
			sha256   *string
			lastCopy bool
		)
		// Locked and checked again, because a moderator may have just published it.
		err := tx.QueryRow(ctx, `
			SELECT f.blob_name, f.sha256, NOT EXISTS (
				SELECT 1 FROM course.file copy
				WHERE copy.sha256 = f.sha256 AND copy.id <> f.id AND copy.erased_at IS NULL)
			FROM course.file f WHERE f.id = $1 AND `+rejectedFileIsDue+`
			FOR UPDATE OF f`, id).Scan(&blobName, &sha256, &lastCopy)
		if errors.Is(err, pgx.ErrNoRows) {
			return nil
		}
		if err != nil {
			return err
		}

		if err := files.DeleteObject(ctx, blobName); err != nil {
			return err
		}
		// Identical files share one preview.
		if sha256 != nil && lastCopy {
			if err := previews.DeleteObject(ctx, filepreview.BlobName(*sha256)); err != nil {
				return err
			}
		}

		if _, err := tx.Exec(ctx, `
			UPDATE course.file
			SET erased_at = now(), name = 'Erased file', user_id = NULL, session_id = NULL, ip_address = NULL,
				user_agent = NULL, scan_report = NULL, vt_report = NULL, vt_analysis_id = NULL
			WHERE id = $1`, id); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `
			INSERT INTO moderation.action_log (target_type, target_id, action, note)
			VALUES ('course_file', $1::text, 'delete', 'Erased automatically: 12 months after the decision.')`,
			fmt.Sprint(id)); err != nil {
			return err
		}
		done = true
		return nil
	})
	return done && err == nil, err
}

// eraseUnfinishedUploads deletes files that browsers sent to storage, but that never became a course file,
// because the server refused them or the visitor left. Upload links stop working long before that.
func eraseUnfinishedUploads(ctx context.Context, db *database.DB, files Storage) error {
	rows, err := db.Pool.Query(ctx, `
		SELECT id FROM course.pending_upload WHERE created_at < now() - interval '1 day' ORDER BY id`)
	if err != nil {
		return fmt.Errorf("list unfinished uploads: %w", err)
	}
	ids, err := pgx.CollectRows(rows, pgx.RowTo[int64])
	if err != nil {
		return fmt.Errorf("list unfinished uploads: %w", err)
	}

	erased := 0
	var failures error
	for _, id := range ids {
		err := pgx.BeginFunc(ctx, db.Pool, func(tx pgx.Tx) error {
			// The upload may have been finished just now, and then its file has to stay.
			tag, err := tx.Exec(ctx, `DELETE FROM course.pending_upload WHERE id = $1`, id)
			if err != nil || tag.RowsAffected() == 0 {
				return err
			}
			if err := files.DeleteObject(ctx, fmt.Sprint(id)); err != nil {
				return err
			}
			erased++
			return nil
		})
		if err != nil {
			failures = errors.Join(failures, fmt.Errorf("erase unfinished upload %d: %w", id, err))
		}
	}
	logging.FromContext(ctx).Infow("erased unfinished uploads", "due", len(ids), "erased", erased)
	return failures
}

// eraseSignIns deletes sign-ins that ended over 12 months ago, by signing out or by expiring.
func eraseSignIns(ctx context.Context, db *database.DB) error {
	tag, err := db.Pool.Exec(ctx, `
		DELETE FROM account.login_session
		WHERE LEAST(revoked_at, expires_at) < now() - interval '12 months'`)
	if err != nil {
		return fmt.Errorf("erase sign-ins: %w", err)
	}
	logging.FromContext(ctx).Infow("erased sign-ins", "erased", tag.RowsAffected())
	return nil
}

// visitUses lists the tables that point to a visit. A visit is kept for as long as it is in one of them.
var visitUses = []string{
	"account.login_session",
	"account.notification",
	"course.file",
	"course.file_report",
	"course.pending_upload",
	"professor.professor_request",
	"professor.reply_like",
	"professor.reply_name",
	"professor.reply_report",
	"professor.review",
	"professor.review_rating",
	"professor.review_reply",
	"professor.review_report",
	"public.feedback",
}

// visitsAtOnce keeps each delete short.
const visitsAtOnce = 5000

// eraseVisits deletes visits older than 90 days from browsers that never posted anything or signed in.
// The daily totals keep how many there were. Older visits have no date, but their id (a snowflake) says
// when they were made, and migration 000035 has already counted them.
func eraseVisits(ctx context.Context, db *database.DB) error {
	var unused strings.Builder
	for _, table := range visitUses {
		fmt.Fprintf(&unused, " AND NOT EXISTS (SELECT 1 FROM %s used WHERE used.session_id = s.id)", table)
	}
	query := `
		WITH erased AS (
			DELETE FROM account.session WHERE id IN (
				SELECT s.id FROM account.session s
				WHERE s.user_id IS NULL
				  AND COALESCE(s.created_at AT TIME ZONE 'UTC', to_timestamp(((s.id >> 22) + 1491696000000) / 1000.0)) < now() - interval '90 days'
				  ` + unused.String() + `
				LIMIT $1)
			RETURNING created_at
		), counted AS (
			INSERT INTO analytics.daily_count (day, kind, target, count)
			SELECT (created_at AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Dubai')::date, 'new_visitor', '', count(*)
			FROM erased WHERE created_at IS NOT NULL GROUP BY 1
			ON CONFLICT (day, kind, target) DO UPDATE SET count = daily_count.count + EXCLUDED.count
		)
		SELECT count(*) FROM erased`

	total := 0
	for {
		var erased int
		if err := db.Pool.QueryRow(ctx, query, visitsAtOnce).Scan(&erased); err != nil {
			return fmt.Errorf("erase visits: %w", err)
		}
		total += erased
		if erased < visitsAtOnce {
			break
		}
	}
	logging.FromContext(ctx).Infow("erased visits", "erased", total)
	return nil
}
