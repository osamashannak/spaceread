package database

import (
	"context"
	"errors"
	"strconv"

	"github.com/jackc/pgx/v5"
	"github.com/osamashannak/uaeu-space/services/pkg/utils"
)

const (
	// Anonymous sessions are easy to create, so people are counted by network
	// address. Students sharing campus Wi-Fi may count as one person.
	reportersToHideFile = 3
	maxReportsPerDay    = 30
)

var (
	ErrFileNotFound   = errors.New("course file not found")
	ErrTooManyReports = errors.New("too many reports")
)

type FileReport struct {
	FileID    int64
	Reason    string
	Details   string
	SessionID int64
	Sender    utils.Sender
}

// reporterNetwork is where a report r of session s came from. One IPv6 connection has a whole /64 of
// addresses, so those count as one.
const reporterNetwork = `network(set_masklen(
	COALESCE(r.ip_address, s.ip_address),
	CASE family(COALESCE(r.ip_address, s.ip_address)) WHEN 6 THEN 64 ELSE 32 END))`

// InsertFileReport records a report on a public file, and hides the file once
// enough different people have an open report on it.
func (db *CourseDB) InsertFileReport(ctx context.Context, report FileReport) error {
	return pgx.BeginFunc(ctx, db.Db.Pool, func(tx pgx.Tx) error {
		// The lock makes simultaneous reports count each other.
		var visible bool
		err := tx.QueryRow(ctx, `SELECT visible FROM course.file WHERE id = $1 FOR UPDATE`, report.FileID).Scan(&visible)
		if errors.Is(err, pgx.ErrNoRows) || (err == nil && !visible) {
			return ErrFileNotFound
		}
		if err != nil {
			return err
		}

		var recent int
		if err := tx.QueryRow(ctx, `
			SELECT count(*)
			FROM course.file_report r
			JOIN account.session s ON s.id = r.session_id
			WHERE r.created_at > now() - interval '1 day'
			  AND `+reporterNetwork+` = (
				SELECT `+reporterNetwork+`
				FROM (SELECT NULLIF($2, '')::inet AS ip_address) r, account.session s
				WHERE s.id = $1)`,
			report.SessionID, report.Sender.IPAddress).Scan(&recent); err != nil {
			return err
		}
		if recent >= maxReportsPerDay {
			return ErrTooManyReports
		}

		if _, err := tx.Exec(ctx, `
			INSERT INTO course.file_report (file_id, reason, details, session_id, ip_address, user_agent, ip_checked)
			VALUES ($1, $2, NULLIF($3, ''), $4, NULLIF($5, '')::inet, $6, true)
			ON CONFLICT (file_id, session_id) WHERE resolved_at IS NULL DO NOTHING`,
			report.FileID, report.Reason, report.Details, report.SessionID,
			report.Sender.IPAddress, report.Sender.UserAgent); err != nil {
			return err
		}

		var reporters int
		if err := tx.QueryRow(ctx, `
			SELECT count(DISTINCT `+reporterNetwork+`)
			FROM course.file_report r
			JOIN account.session s ON s.id = r.session_id
			WHERE r.file_id = $1 AND r.resolved_at IS NULL`, report.FileID).Scan(&reporters); err != nil {
			return err
		}
		if reporters < reportersToHideFile {
			return nil
		}
		if _, err := tx.Exec(ctx, `UPDATE course.file SET visible = false, reviewed = false WHERE id = $1`, report.FileID); err != nil {
			return err
		}
		_, err = tx.Exec(ctx, `
			INSERT INTO moderation.action_log (target_type, target_id, action, note, previous_state, next_state)
			VALUES ('course_file', $1, 'hide', 'Hidden automatically: several people reported this file.',
				'{"visible": true}'::jsonb, '{"visible": false, "reviewed": false}'::jsonb)`,
			strconv.FormatInt(report.FileID, 10))
		return err
	})
}
