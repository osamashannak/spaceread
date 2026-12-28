package database

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	v1 "github.com/osamashannak/uaeu-space/services/internal/api/v1"
)

type ListCourseFileOptions struct {
	// Limit and Offset count metadata groups, including singleton uploads.
	Limit                int
	Offset               int
	Sort                 string
	NeedsAttention       bool
	Visible              *bool
	Reviewed             *bool
	ScanStatus           string // a scan result, or "blocked" for files the scan stopped that still need attention
	HasSession           string
	HasUser              string
	Search               string
	FileID               *int64
	Name                 string
	CourseTag            string
	CourseName           string
	FileType             string
	ModerationReasonCode string
	ReviewerUserID       *int64
	SessionID            *int64
	UserID               *int64
	SizeMin              *int
	SizeMax              *int
	DownloadMin          *int
	DownloadMax          *int
	CreatedFrom          *time.Time
	CreatedTo            *time.Time
	ReviewedFrom         *time.Time
	ReviewedTo           *time.Time
}

// ErrCourseFileNotClean means a file can't be made public because it hasn't
// passed the malware scan.
var ErrCourseFileNotClean = errors.New("course file has not passed the malware scan")

// ErrCourseFileDeleted means there is nothing left to decide, because the
// student who uploaded the file deleted it.
var ErrCourseFileDeleted = errors.New("course file was deleted by its uploader")

// ErrCourseFileErased means only the record of a rejected file is left (internal/retention).
var ErrCourseFileErased = errors.New("course file was erased")

type CourseFileVisibilityDecision struct {
	FileID      int64
	Visible     bool
	ActorUserID *int64
	ReasonCode  *string
	Note        *string
	// IncludeCopies applies the decision to identical uploads in the same course.
	IncludeCopies bool
	// Duplicate logs the decision as marking a duplicate.
	Duplicate bool
}

type CourseFileNoteDecision struct {
	FileID      int64
	ActorUserID *int64
	Note        *string
}

type CourseFileDecisionResult struct {
	File   *v1.AdminCourseFileSummary
	Action string
}

func (db *AdminDB) ListCourseFiles(ctx context.Context, opts ListCourseFileOptions) ([]v1.AdminCourseFileSummary, error) {
	ids, err := db.listCourseFileIDs(ctx, opts)
	if err != nil {
		return nil, err
	}

	return db.loadCourseFiles(ctx, ids)
}

func (db *AdminDB) GetCourseFile(ctx context.Context, id int64) (*v1.AdminCourseFileSummary, error) {
	files, err := db.loadCourseFiles(ctx, []int64{id})
	if err != nil {
		return nil, err
	}
	if len(files) == 0 {
		return nil, nil
	}
	return &files[0], nil
}

func (db *AdminDB) SetCourseFileVisibility(ctx context.Context, decision CourseFileVisibilityDecision) (*CourseFileDecisionResult, error) {
	var action string
	err := pgx.BeginFunc(ctx, db.db.Pool, func(tx pgx.Tx) error {
		// Lock the row so a scan can't change the result while this commits.
		var (
			scanStatus string
			deleted    bool
			erased     bool
		)
		published := courseFileCopy{id: decision.FileID}
		err := tx.QueryRow(ctx, `
			SELECT scan_status, visible, download_count, deleted_at IS NOT NULL, erased_at IS NOT NULL
			FROM course.file WHERE id = $1 FOR UPDATE`, decision.FileID).
			Scan(&scanStatus, &published.visible, &published.downloads, &deleted, &erased)
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrNotFound
		}
		if err != nil {
			return err
		}
		if deleted {
			return ErrCourseFileDeleted
		}
		if erased {
			return ErrCourseFileErased
		}
		if decision.Visible && scanStatus != scanStatusClean {
			return ErrCourseFileNotClean
		}
		if !decision.IncludeCopies {
			action, err = decideCourseFile(ctx, tx, decision)
			return err
		}

		copies, err := courseFileCopiesToDecide(ctx, tx, decision)
		if err != nil {
			return err
		}
		target := decision
		if decision.Visible {
			// Approving publishes the contents once. Keep a copy that is already
			// public, and the most downloaded one if there are several.
			for _, copy := range copies {
				if copy.visible && (!published.visible || copy.downloads > published.downloads) {
					published = copy
				}
			}
			target.Visible = published.id == decision.FileID
			target.Duplicate = !target.Visible
		}
		if action, err = decideCourseFile(ctx, tx, target); err != nil {
			return err
		}
		for _, copy := range copies {
			copyDecision := decision
			copyDecision.FileID = copy.id
			if decision.Visible {
				copyDecision.Visible = copy.id == published.id
				copyDecision.Duplicate = !copyDecision.Visible
				if copyDecision.Visible && !copy.waiting {
					continue // It is already approved.
				}
			}
			if _, err := decideCourseFile(ctx, tx, copyDecision); err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	return db.courseFileDecisionResult(ctx, decision.FileID, action)
}

type courseFileCopy struct {
	id        int64
	visible   bool
	downloads int64
	// waiting means the copy is in the review queue.
	waiting bool
}

// courseFileCopiesToDecide locks the identical uploads that share a decision:
// those in the review queue and those that are public. Approving leaves out
// public copies that are being scanned again, because undo couldn't republish them.
func courseFileCopiesToDecide(ctx context.Context, tx pgx.Tx, decision CourseFileVisibilityDecision) ([]courseFileCopy, error) {
	const waiting = "(NOT cf.reviewed OR " + hasOpenReportSQL + ")"
	condition := "(cf.visible OR " + waiting + ")"
	if decision.Visible {
		condition += " AND (NOT cf.visible OR cf.scan_status = 'clean')"
	}
	rows, err := tx.Query(ctx, `
		SELECT cf.id, cf.visible, cf.download_count, `+waiting+`
		FROM course.file cf
		JOIN course.file copy ON `+identicalCopySQL+`
		WHERE copy.id = $1 AND `+condition+`
		ORDER BY cf.id
		FOR UPDATE OF cf`, decision.FileID)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, func(row pgx.CollectableRow) (copy courseFileCopy, err error) {
		err = row.Scan(&copy.id, &copy.visible, &copy.downloads, &copy.waiting)
		return copy, err
	})
}

// decideCourseFile records a decision on one file and returns the logged action.
func decideCourseFile(ctx context.Context, tx pgx.Tx, decision CourseFileVisibilityDecision) (string, error) {
	var (
		previousVisible  bool
		previousReviewed bool
		previousState    []byte
		nextState        []byte
	)

	err := tx.QueryRow(ctx, `
		WITH current AS (
			SELECT id, visible, reviewed, reviewed_at, reviewer_user_id, moderation_reason_code, moderation_note
			FROM course.file
			WHERE id = $1
			FOR UPDATE
		),
		updated AS (
			UPDATE course.file cf
			SET
				visible = $2,
				reviewed = true,
				reviewed_at = now(),
				reviewer_user_id = $3,
				moderation_reason_code = $4,
				moderation_note = $5
			FROM current
			WHERE cf.id = current.id
			RETURNING
				current.visible AS previous_visible,
				current.reviewed AS previous_reviewed,
				jsonb_build_object(
					'visible', current.visible,
					'reviewed', current.reviewed,
					'reviewed_at', current.reviewed_at,
					'reviewer_user_id', current.reviewer_user_id,
					'moderation_reason_code', current.moderation_reason_code,
					'moderation_note', current.moderation_note
				) AS previous_state,
				jsonb_build_object(
					'visible', cf.visible,
					'reviewed', cf.reviewed,
					'reviewed_at', cf.reviewed_at,
					'reviewer_user_id', cf.reviewer_user_id,
					'moderation_reason_code', cf.moderation_reason_code,
					'moderation_note', cf.moderation_note
				) AS next_state
		)
		SELECT previous_visible, previous_reviewed, previous_state, next_state
		FROM updated`,
		decision.FileID,
		decision.Visible,
		decision.ActorUserID,
		decision.ReasonCode,
		decision.Note,
	).Scan(&previousVisible, &previousReviewed, &previousState, &nextState)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return "", ErrNotFound
		}
		return "", err
	}

	// Any decision answers the open reports. now() matches reviewed_at, which
	// lets ReopenCourseFile find the reports this decision closed.
	if _, err := tx.Exec(ctx, `
		UPDATE course.file_report SET resolved_at = now(), resolver_user_id = $2
		WHERE file_id = $1 AND resolved_at IS NULL`, decision.FileID, decision.ActorUserID); err != nil {
		return "", err
	}

	action := courseFileVisibilityAction(previousVisible, previousReviewed, decision.Visible)
	if decision.Duplicate {
		action = "mark_duplicate"
	}
	return action, insertActionLog(ctx, tx, actionLogInput{
		ActorUserID:   decision.ActorUserID,
		TargetType:    "course_file",
		TargetID:      strconv.FormatInt(decision.FileID, 10),
		Action:        action,
		ReasonCode:    decision.ReasonCode,
		Note:          decision.Note,
		PreviousState: previousState,
		NextState:     nextState,
	})
}

func (db *AdminDB) SaveCourseFileNote(ctx context.Context, decision CourseFileNoteDecision) (*CourseFileDecisionResult, error) {
	tx, err := db.db.Pool.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)

	var (
		previousState []byte
		nextState     []byte
	)

	err = tx.QueryRow(ctx, `
		WITH current AS (
			SELECT id, moderation_note
			FROM course.file
			WHERE id = $1
			FOR UPDATE
		),
		updated AS (
			UPDATE course.file cf
			SET
				moderation_note = $2,
				reviewer_user_id = $3
			FROM current
			WHERE cf.id = current.id
			RETURNING
				jsonb_build_object('moderation_note', current.moderation_note) AS previous_state,
				jsonb_build_object('moderation_note', cf.moderation_note, 'reviewer_user_id', cf.reviewer_user_id) AS next_state
		)
		SELECT previous_state, next_state
		FROM updated`,
		decision.FileID,
		decision.Note,
		decision.ActorUserID,
	).Scan(&previousState, &nextState)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, ErrNotFound
		}
		return nil, err
	}

	if err := insertActionLog(ctx, tx, actionLogInput{
		ActorUserID:   decision.ActorUserID,
		TargetType:    "course_file",
		TargetID:      strconv.FormatInt(decision.FileID, 10),
		Action:        "note",
		Note:          decision.Note,
		PreviousState: previousState,
		NextState:     nextState,
	}); err != nil {
		return nil, err
	}

	if err := tx.Commit(ctx); err != nil {
		return nil, err
	}

	return db.courseFileDecisionResult(ctx, decision.FileID, "note")
}

// ReopenCourseFile undoes a review decision: the file returns to the review
// queue with the visibility it had before. Making it public again follows the
// same scan rule as approving it. Copies decided together with the file go back
// to the state they had before.
func (db *AdminDB) ReopenCourseFile(ctx context.Context, fileID int64, visible bool, actorUserID *int64) (*v1.AdminCourseFileSummary, error) {
	err := pgx.BeginFunc(ctx, db.db.Pool, func(tx pgx.Tx) error {
		var (
			scanStatus string
			deleted    bool
			erased     bool
		)
		err := tx.QueryRow(ctx, `SELECT scan_status, deleted_at IS NOT NULL, erased_at IS NOT NULL FROM course.file WHERE id = $1 FOR UPDATE`, fileID).
			Scan(&scanStatus, &deleted, &erased)
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrNotFound
		}
		if err != nil {
			return err
		}
		if deleted {
			return ErrCourseFileDeleted
		}
		if erased {
			return ErrCourseFileErased
		}
		if visible && scanStatus != scanStatusClean {
			return ErrCourseFileNotClean
		}

		// One decision gives every copy the same reviewed_at, which is also when
		// their earlier state was logged.
		rows, err := tx.Query(ctx, `
			SELECT cf.id, log.previous_state::text
			FROM course.file cf
			JOIN course.file copy ON `+identicalCopySQL+` AND copy.reviewed_at = cf.reviewed_at
			JOIN moderation.action_log log ON log.target_type = 'course_file'
				AND log.target_id = cf.id::text AND log.created_at = cf.reviewed_at
			WHERE copy.id = $1 AND cf.deleted_at IS NULL AND cf.erased_at IS NULL
			ORDER BY cf.id
			FOR UPDATE OF cf`, fileID)
		if err != nil {
			return err
		}
		type decidedCopy struct {
			id            int64
			previousState string
		}
		copies, err := pgx.CollectRows(rows, func(row pgx.CollectableRow) (copy decidedCopy, err error) {
			err = row.Scan(&copy.id, &copy.previousState)
			return copy, err
		})
		if err != nil {
			return err
		}

		original, err := json.Marshal(map[string]bool{"visible": visible, "reviewed": false})
		if err != nil {
			return err
		}
		if err := restoreCourseFile(ctx, tx, fileID, string(original), actorUserID); err != nil {
			return err
		}
		for _, copy := range copies {
			if err := restoreCourseFile(ctx, tx, copy.id, copy.previousState, actorUserID); err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	file, err := db.GetCourseFile(ctx, fileID)
	if err == nil && file == nil {
		err = ErrNotFound
	}
	return file, err
}

// restoreCourseFile puts a file back in the given state and reopens the reports
// its last decision closed.
func restoreCourseFile(ctx context.Context, tx pgx.Tx, fileID int64, state string, actorUserID *int64) error {
	if _, err := tx.Exec(ctx, `
		UPDATE course.file_report r SET resolved_at = NULL, resolver_user_id = NULL
		FROM course.file f
		WHERE f.id = $1 AND r.file_id = f.id AND r.resolved_at = f.reviewed_at
		  AND NOT EXISTS (
			SELECT 1 FROM course.file_report newer
			WHERE newer.file_id = r.file_id AND newer.session_id = r.session_id AND newer.resolved_at IS NULL)`, fileID); err != nil {
		return err
	}

	var previousState, nextState []byte
	if err := tx.QueryRow(ctx, `
		WITH current AS (
			SELECT id, jsonb_build_object(
				'visible', visible, 'reviewed', reviewed, 'reviewed_at', reviewed_at,
				'reviewer_user_id', reviewer_user_id, 'moderation_reason_code', moderation_reason_code) AS state
			FROM course.file WHERE id = $1
		)
		UPDATE course.file cf
		SET visible = (old.state->>'visible')::boolean AND cf.scan_status = 'clean',
			reviewed = (old.state->>'reviewed')::boolean,
			reviewed_at = (old.state->>'reviewed_at')::timestamptz,
			reviewer_user_id = (old.state->>'reviewer_user_id')::bigint,
			moderation_reason_code = old.state->>'moderation_reason_code',
			moderation_note = CASE WHEN old.state ? 'moderation_note' THEN old.state->>'moderation_note' ELSE cf.moderation_note END
		FROM current, (SELECT $2::jsonb AS state) old
		WHERE cf.id = current.id
		RETURNING current.state, jsonb_build_object('visible', cf.visible, 'reviewed', cf.reviewed)`,
		fileID, state).Scan(&previousState, &nextState); err != nil {
		return err
	}
	note := "Decision undone."
	return insertActionLog(ctx, tx, actionLogInput{
		ActorUserID:   actorUserID,
		TargetType:    "course_file",
		TargetID:      strconv.FormatInt(fileID, 10),
		Action:        "edit",
		Note:          &note,
		PreviousState: previousState,
		NextState:     nextState,
	})
}

// RescanCourseFile queues a file for the next scan. A public file stays public
// unless the new scan finds malware.
func (db *AdminDB) RescanCourseFile(ctx context.Context, fileID int64) (*v1.AdminCourseFileSummary, error) {
	tag, err := db.db.Pool.Exec(ctx, `
		UPDATE course.file
		SET scan_status = 'pending', scan_attempts = 0, scan_report = NULL,
			vt_analysis_id = NULL, vt_report = NULL, scanned_at = NULL
		WHERE id = $1 AND deleted_at IS NULL AND erased_at IS NULL`, fileID)
	if err != nil {
		return nil, err
	}
	if tag.RowsAffected() == 0 {
		return nil, ErrNotFound
	}
	file, err := db.GetCourseFile(ctx, fileID)
	if err == nil && file == nil {
		err = ErrNotFound
	}
	return file, err
}

func (db *AdminDB) courseFileDecisionResult(ctx context.Context, fileID int64, action string) (*CourseFileDecisionResult, error) {
	file, err := db.GetCourseFile(ctx, fileID)
	if err != nil {
		return nil, err
	}
	if file == nil {
		return nil, ErrNotFound
	}
	return &CourseFileDecisionResult{File: file, Action: action}, nil
}

func (db *AdminDB) listCourseFileIDs(ctx context.Context, opts ListCourseFileOptions) ([]int64, error) {
	query, args := buildCourseFileIDsQuery(opts)
	rows, err := db.db.Pool.Query(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	ids := make([]int64, 0)
	for rows.Next() {
		var id int64
		if err := rows.Scan(&id); err != nil {
			return nil, err
		}
		ids = append(ids, id)
	}

	return ids, rows.Err()
}

func buildCourseFileIDsQuery(opts ListCourseFileOptions) (string, []any) {
	if opts.Limit <= 0 {
		opts.Limit = 50
	}
	if opts.Offset < 0 {
		opts.Offset = 0
	}

	args := []any{opts.Limit, opts.Offset}
	nextArg := func(value any) string {
		args = append(args, value)
		return fmt.Sprintf("$%d", len(args))
	}

	conditions := []string{}
	add := func(condition string) {
		conditions = append(conditions, condition)
	}
	addText := func(expression, value string) {
		if value != "" {
			add(fmt.Sprintf("%s ILIKE %s", expression, nextArg("%"+value+"%")))
		}
	}
	addExactText := func(expression, value string) {
		if value != "" {
			add(fmt.Sprintf("LOWER(%s) = LOWER(%s)", expression, nextArg(value)))
		}
	}
	addIntMin := func(expression string, value *int) {
		if value != nil {
			add(fmt.Sprintf("%s >= %s", expression, nextArg(*value)))
		}
	}
	addIntMax := func(expression string, value *int) {
		if value != nil {
			add(fmt.Sprintf("%s <= %s", expression, nextArg(*value)))
		}
	}
	addTimeMin := func(expression string, value *time.Time) {
		if value != nil {
			add(fmt.Sprintf("%s >= %s", expression, nextArg(*value)))
		}
	}
	addTimeMax := func(expression string, value *time.Time) {
		if value != nil {
			add(fmt.Sprintf("%s <= %s", expression, nextArg(*value)))
		}
	}

	if opts.NeedsAttention {
		add("(cf.reviewed = false OR " + hasOpenReportSQL + ")")
	}
	if opts.Visible != nil {
		add(fmt.Sprintf("cf.visible = %s", nextArg(*opts.Visible)))
	}
	if opts.Reviewed != nil {
		add(fmt.Sprintf("cf.reviewed = %s", nextArg(*opts.Reviewed)))
	}
	if opts.ScanStatus == "blocked" {
		add(blockedCourseFileSQL)
	} else if opts.ScanStatus != "" && opts.ScanStatus != "any" {
		add(fmt.Sprintf("cf.scan_status = %s", nextArg(opts.ScanStatus)))
	}
	switch opts.HasSession {
	case "has":
		add("cf.session_id IS NOT NULL")
	case "none":
		add("cf.session_id IS NULL")
	}
	switch opts.HasUser {
	case "has":
		add("cf.user_id IS NOT NULL")
	case "none":
		add("cf.user_id IS NULL")
	}

	if opts.Search != "" {
		param := nextArg("%" + opts.Search + "%")
		add(fmt.Sprintf(`(
			cf.id::text ILIKE %[1]s
			OR cf.name ILIKE %[1]s
			OR cf.type ILIKE %[1]s
			OR cf.course_tag ILIKE %[1]s
			OR COALESCE(c.name, '') ILIKE %[1]s
			OR COALESCE(cf.blob_name, '') ILIKE %[1]s
			OR COALESCE(cf.moderation_reason_code, '') ILIKE %[1]s
			OR COALESCE(cf.moderation_note, '') ILIKE %[1]s
			OR COALESCE(cf.user_id::text, '') ILIKE %[1]s
			OR COALESCE(cf.session_id::text, '') ILIKE %[1]s
		)`, param))
	}

	if opts.FileID != nil {
		add(fmt.Sprintf("cf.id = %s", nextArg(*opts.FileID)))
	}
	addText("cf.name", opts.Name)
	addText("cf.course_tag", opts.CourseTag)
	addText("COALESCE(c.name, '')", opts.CourseName)
	addText("cf.type", opts.FileType)
	addExactText("COALESCE(cf.moderation_reason_code, '')", opts.ModerationReasonCode)
	if opts.ReviewerUserID != nil {
		add(fmt.Sprintf("cf.reviewer_user_id = %s", nextArg(*opts.ReviewerUserID)))
	}
	if opts.SessionID != nil {
		add(fmt.Sprintf("cf.session_id = %s", nextArg(*opts.SessionID)))
	}
	if opts.UserID != nil {
		add(fmt.Sprintf("cf.user_id = %s", nextArg(*opts.UserID)))
	}
	addIntMin("cf.size", opts.SizeMin)
	addIntMax("cf.size", opts.SizeMax)
	addIntMin("cf.download_count", opts.DownloadMin)
	addIntMax("cf.download_count", opts.DownloadMax)
	addTimeMin("cf.created_at", opts.CreatedFrom)
	addTimeMax("cf.created_at", opts.CreatedTo)
	addTimeMin("cf.reviewed_at", opts.ReviewedFrom)
	addTimeMax("cf.reviewed_at", opts.ReviewedTo)

	orderBy := courseFileListOrderBy(opts.Sort)
	if opts.NeedsAttention {
		orderBy = hasOpenReportSQL + " DESC, " + orderBy
	}

	where := "TRUE"
	if len(conditions) > 0 {
		where = strings.Join(conditions, "\n\t\t\tAND ")
	}

	query := fmt.Sprintf(`
		WITH matching_files AS (
			SELECT
				cf.id,
				row_number() OVER (ORDER BY %s) AS queue_position,
				min(cf.id) OVER (
					PARTITION BY cf.course_tag, LOWER(BTRIM(cf.name)), LOWER(BTRIM(cf.type)), cf.size
				) AS group_id
			FROM course.file cf
			LEFT JOIN course.course c ON c.tag = cf.course_tag
			WHERE %s
		), selected_groups AS (
			SELECT group_id, min(queue_position) AS first_position
			FROM matching_files
			GROUP BY group_id
			ORDER BY first_position
			LIMIT $1 OFFSET $2
		)
		SELECT files.id
		FROM matching_files files
		JOIN selected_groups groups ON groups.group_id = files.group_id
		ORDER BY groups.first_position, files.queue_position`, orderBy, where)

	// Paginate metadata groups rather than uploads so a duplicate set cannot be
	// split at the page boundary. Filters still apply to individual uploads.
	return query, args
}

func courseFileListOrderBy(sort string) string {
	switch sort {
	case "oldest":
		return "cf.created_at ASC, cf.id ASC"
	case "largest":
		return "cf.size DESC, cf.created_at DESC, cf.id DESC"
	case "most_downloads":
		return "cf.download_count DESC, cf.created_at DESC, cf.id DESC"
	default:
		return "cf.created_at DESC, cf.id DESC"
	}
}

func (db *AdminDB) loadCourseFiles(ctx context.Context, ids []int64) ([]v1.AdminCourseFileSummary, error) {
	if len(ids) == 0 {
		return []v1.AdminCourseFileSummary{}, nil
	}

	rows, err := db.db.Pool.Query(ctx, `
		SELECT
			cf.id,
			cf.name,
			cf.type,
			cf.size,
			cf.visible,
			cf.reviewed,
			cf.course_tag,
			COALESCE(c.name, cf.course_tag) AS course_name,
			cf.download_count,
			cf.created_at,
			cf.user_id,
			cf.session_id,
			cf.reviewed_at,
			cf.reviewer_user_id,
			cf.moderation_reason_code,
			cf.moderation_note,
			cf.deleted_at,
			cf.erased_at,
			cf.blob_name,`+courseFileScanColumns+`,`+senderColumns("cf", "s")+`
		FROM course.file cf
		LEFT JOIN account.session s ON s.id = cf.session_id
		LEFT JOIN course.course c ON c.tag = cf.course_tag
		WHERE cf.id = ANY($1::bigint[])`,
		ids,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	filesByID := make(map[int64]*v1.AdminCourseFileSummary, len(ids))
	for rows.Next() {
		var (
			file v1.AdminCourseFileSummary
			scan courseFileScanRow
		)
		if err := rows.Scan(append([]any{
			&file.ID,
			&file.Name,
			&file.Type,
			&file.Size,
			&file.Visible,
			&file.Reviewed,
			&file.CourseTag,
			&file.CourseName,
			&file.DownloadCount,
			&file.CreatedAt,
			&file.UserID,
			&file.SessionID,
			&file.ReviewedAt,
			&file.ReviewerUserID,
			&file.ModerationReasonCode,
			&file.ModerationNote,
			&file.DeletedAt,
			&file.ErasedAt,
			&file.BlobName,
		}, append(scan.targets(), senderTargets(&file.AdminSender)...)...)...); err != nil {
			return nil, err
		}
		if file.Scan, err = scan.result(); err != nil {
			return nil, err
		}
		if file.ErasedAt == nil {
			file.URL = db.formatCourseFileURL(file.BlobName)
		}
		file.ActionHistory = []v1.AdminModerationAction{}
		filesByID[file.ID] = &file
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}

	if err := db.attachCourseFileActions(ctx, ids, filesByID); err != nil {
		return nil, err
	}
	if err := db.attachCourseFileReports(ctx, ids, filesByID); err != nil {
		return nil, err
	}

	files := make([]v1.AdminCourseFileSummary, 0, len(ids))
	for _, id := range ids {
		if file, ok := filesByID[id]; ok {
			files = append(files, *file)
		}
	}
	return files, nil
}

func (db *AdminDB) attachCourseFileReports(ctx context.Context, ids []int64, filesByID map[int64]*v1.AdminCourseFileSummary) error {
	rows, err := db.db.Pool.Query(ctx, `
		SELECT fr.file_id, fr.session_id, fr.reason, fr.details, fr.created_at,`+senderColumns("fr", "s")+`
		FROM course.file_report fr
		LEFT JOIN account.session s ON s.id = fr.session_id
		WHERE fr.file_id = ANY($1::bigint[]) AND fr.resolved_at IS NULL
		ORDER BY fr.created_at DESC`, ids)
	if err != nil {
		return err
	}
	defer rows.Close()

	for rows.Next() {
		var (
			fileID int64
			report v1.AdminCourseFileReport
		)
		if err := rows.Scan(append([]any{
			&fileID, &report.SessionID, &report.Reason, &report.Details, &report.CreatedAt,
		}, senderTargets(&report.AdminSender)...)...); err != nil {
			return err
		}
		if file, ok := filesByID[fileID]; ok {
			file.OpenReports = append(file.OpenReports, report)
		}
	}
	return rows.Err()
}

func (db *AdminDB) attachCourseFileActions(ctx context.Context, ids []int64, filesByID map[int64]*v1.AdminCourseFileSummary) error {
	targetIDs := make([]string, 0, len(ids))
	for _, id := range ids {
		targetIDs = append(targetIDs, strconv.FormatInt(id, 10))
	}

	rows, err := db.db.Pool.Query(ctx, `
		SELECT id, actor_user_id, target_type, target_id, action, reason_code, note, previous_state, next_state, created_at
		FROM moderation.action_log
		WHERE target_type = 'course_file'
		  AND target_id = ANY($1::text[])
		ORDER BY created_at DESC`,
		targetIDs,
	)
	if err != nil {
		return err
	}
	defer rows.Close()

	for rows.Next() {
		var (
			action        v1.AdminModerationAction
			previousState []byte
			nextState     []byte
		)
		if err := rows.Scan(
			&action.ID,
			&action.ActorUserID,
			&action.TargetType,
			&action.TargetID,
			&action.Action,
			&action.ReasonCode,
			&action.Note,
			&previousState,
			&nextState,
			&action.CreatedAt,
		); err != nil {
			return err
		}
		action.PreviousState = rawJSONPtr(previousState)
		action.NextState = rawJSONPtr(nextState)
		fileID, err := strconv.ParseInt(action.TargetID, 10, 64)
		if err != nil {
			continue
		}
		if file, ok := filesByID[fileID]; ok {
			file.ActionHistory = append(file.ActionHistory, action)
		}
	}
	return rows.Err()
}

const scanStatusClean = "clean"

// identicalCopySQL matches course.file cf with an identical upload, copy, in
// the same course.
const identicalCopySQL = "copy.sha256 = cf.sha256 AND copy.course_tag = cf.course_tag AND copy.id <> cf.id"

// hasOpenReportSQL expects course.file to be aliased as cf.
const hasOpenReportSQL = "EXISTS (SELECT 1 FROM course.file_report r WHERE r.file_id = cf.id AND r.resolved_at IS NULL)"

// courseFileScanColumns expects course.file to be aliased as cf.
const courseFileScanColumns = `
			cf.scan_status,
			cf.scanned_at,
			cf.scan_report::text,
			cf.sha256,
			(SELECT count(*) FROM course.file other WHERE other.sha256 = cf.sha256 AND other.id <> cf.id),
			(SELECT count(*) FROM course.file copy WHERE ` + identicalCopySQL + ` AND (copy.visible OR NOT copy.reviewed)),
			(SELECT count(*) FROM course.file copy WHERE ` + identicalCopySQL + ` AND copy.visible)`

// courseFileScanRow holds the courseFileScanColumns of one row.
type courseFileScanRow struct {
	scan   v1.AdminCourseFileScan
	report *string
}

func (r *courseFileScanRow) targets() []any {
	return []any{&r.scan.Status, &r.scan.ScannedAt, &r.report, &r.scan.SHA256, &r.scan.DuplicateCount, &r.scan.CopyCount, &r.scan.PublicCopyCount}
}

func (r *courseFileScanRow) result() (v1.AdminCourseFileScan, error) {
	if r.report != nil {
		if err := json.Unmarshal([]byte(*r.report), &r.scan); err != nil {
			return r.scan, fmt.Errorf("decode scan report: %w", err)
		}
	}
	if r.scan.Findings == nil {
		r.scan.Findings = []v1.AdminCourseFileScanFinding{}
	}
	return r.scan, nil
}

func courseFileVisibilityAction(previousVisible, previousReviewed, nextVisible bool) string {
	if nextVisible {
		if previousVisible || !previousReviewed {
			return "approve"
		}
		return "restore"
	}
	if previousVisible {
		return "hide"
	}
	return "reject"
}
