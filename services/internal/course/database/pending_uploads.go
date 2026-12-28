package database

import (
	"context"
	"errors"

	"github.com/jackc/pgx/v5"
	"github.com/osamashannak/uaeu-space/services/internal/course/model"
	"github.com/osamashannak/uaeu-space/services/pkg/utils"
)

// Storage takes files of any size, so one network can't leave more uploads unfinished in an hour than this.
// Students on campus Wi-Fi may count as one network.
const maxPendingUploads = 100

var (
	ErrUploadNotFound = errors.New("upload not found")
	ErrTooManyUploads = errors.New("too many unfinished uploads")
)

type PendingUpload struct {
	ID        int64
	SessionID int64
	CourseTag string
	Name      string
}

// One IPv6 connection has a whole /64 of addresses, so those count as one network.
const uploadNetwork = `network(set_masklen(ip_address, CASE family(ip_address) WHEN 6 THEN 64 ELSE 32 END))`

// StartUpload saves what a file is for before the browser sends it to storage.
func (db *CourseDB) StartUpload(ctx context.Context, upload PendingUpload, sender utils.Sender) error {
	saved, err := db.Db.Pool.Exec(ctx, `
		INSERT INTO course.pending_upload (id, session_id, course_tag, name, ip_address)
		SELECT $1::bigint, $2::bigint, $3, $4, NULLIF($5, '')::inet
		WHERE (
			SELECT count(*) FROM course.pending_upload
			WHERE created_at > now() - interval '1 hour'
			  AND `+uploadNetwork+` = (SELECT `+uploadNetwork+` FROM (SELECT NULLIF($5, '')::inet AS ip_address) sender)
		) < $6`,
		upload.ID, upload.SessionID, upload.CourseTag, upload.Name, sender.IPAddress, maxPendingUploads)
	if err != nil {
		return err
	}
	if saved.RowsAffected() == 0 {
		return ErrTooManyUploads
	}
	return nil
}

// GetPendingUpload only finds uploads that the same browser started.
func (db *CourseDB) GetPendingUpload(ctx context.Context, id, sessionID int64) (*PendingUpload, error) {
	upload := PendingUpload{ID: id, SessionID: sessionID}
	err := db.Db.Pool.QueryRow(ctx, `
		SELECT course_tag, name FROM course.pending_upload WHERE id = $1 AND session_id = $2`, id, sessionID).
		Scan(&upload.CourseTag, &upload.Name)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrUploadNotFound
	}
	if err != nil {
		return nil, err
	}
	return &upload, nil
}

// FinishUpload adds the file to its course, where it waits for the scan and a moderator. Only the first call
// for an upload finds it.
func (db *CourseDB) FinishUpload(ctx context.Context, file *model.CourseFile) error {
	return pgx.BeginFunc(ctx, db.Db.Pool, func(tx pgx.Tx) error {
		found, err := tx.Exec(ctx, `DELETE FROM course.pending_upload WHERE id = $1`, file.ID)
		if err != nil {
			return err
		}
		if found.RowsAffected() == 0 {
			return ErrUploadNotFound
		}
		return insertCourseFile(ctx, tx, file)
	})
}

// IsFinished says whether the same browser already finished this upload.
func (db *CourseDB) IsFinished(ctx context.Context, id, sessionID int64) (bool, error) {
	var finished bool
	err := db.Db.Pool.QueryRow(ctx, `
		SELECT EXISTS (SELECT 1 FROM course.file WHERE id = $1 AND session_id = $2)`, id, sessionID).Scan(&finished)
	return finished, err
}
