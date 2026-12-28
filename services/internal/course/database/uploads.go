package database

import (
	"context"

	"github.com/jackc/pgx/v5"
	v1 "github.com/osamashannak/uaeu-space/services/internal/api/v1"
)

// GetUploads returns the files that a user uploaded and hasn't deleted, newest first.
func (db *CourseDB) GetUploads(ctx context.Context, userID int64) ([]v1.Upload, error) {
	rows, err := db.Db.Pool.Query(ctx, `
		SELECT f.id, f.name, f.type, f.size, f.download_count, f.created_at, f.course_tag, COALESCE(c.name, ''),
			CASE
				WHEN f.visible THEN 'public'
				WHEN NOT f.reviewed THEN 'in_review'
				WHEN f.moderation_reason_code IS NULL AND EXISTS (
					SELECT 1 FROM course.file copy
					WHERE copy.sha256 = f.sha256 AND copy.course_tag = f.course_tag AND copy.id <> f.id AND copy.visible
				) THEN 'duplicate'
				ELSE 'not_published'
			END
		FROM course.file f
		LEFT JOIN course.course c ON c.tag = f.course_tag
		WHERE f.user_id = $1 AND f.deleted_at IS NULL
		ORDER BY f.created_at DESC, f.id DESC`, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	uploads := make([]v1.Upload, 0)
	for rows.Next() {
		var upload v1.Upload
		if err := rows.Scan(&upload.ID, &upload.Name, &upload.Type, &upload.Size, &upload.DownloadCount,
			&upload.CreatedAt, &upload.CourseTag, &upload.CourseName, &upload.Status); err != nil {
			return nil, err
		}
		uploads = append(uploads, upload)
	}
	return uploads, rows.Err()
}

// DeleteUpload takes a file down for the user who uploaded it. Its row and contents are kept, so moderators can
// still handle a complaint about it, and still recognize a rejected file that is uploaded again. Marking it
// reviewed takes it out of their queue.
func (db *CourseDB) DeleteUpload(ctx context.Context, fileID, userID int64) error {
	return pgx.BeginFunc(ctx, db.Db.Pool, func(tx pgx.Tx) error {
		deleted, err := tx.Exec(ctx, `
			UPDATE course.file
			SET deleted_at = now(), visible = false, reviewed = true
			WHERE id = $1 AND user_id = $2 AND deleted_at IS NULL`, fileID, userID)
		if err != nil {
			return err
		}
		if deleted.RowsAffected() == 0 {
			return ErrFileNotFound
		}
		_, err = tx.Exec(ctx, `
			UPDATE course.file_report SET resolved_at = now()
			WHERE file_id = $1 AND resolved_at IS NULL`, fileID)
		return err
	})
}
