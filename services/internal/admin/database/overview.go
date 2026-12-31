package database

import (
	"context"
	"fmt"
	"time"

	v1 "github.com/osamashannak/uaeu-space/services/internal/api/v1"
)

const (
	// undecidedReviewSQL and heldReviewSQL expect professor.review to be aliased as r.
	// The review lists use the same rules, through needs_attention with open_reports,
	// and visible with reviewed and include_unchecked.
	undecidedReviewSQL = `r.deleted_at IS NULL AND NOT (r.visible = false AND r.reviewed = true)`
	heldReviewSQL      = `r.deleted_at IS NULL AND (r.visible = false OR r.unchecked) AND r.reviewed = false`

	// publicReplySQL expects professor.review_reply to be aliased as rr and professor.review as r.
	// Reports on replies that nobody can see anymore don't wait for a decision.
	publicReplySQL = `rr.visible AND rr.deleted_at IS NULL AND r.visible AND r.deleted_at IS NULL`

	// readyCourseFileSQL expects course.file to be aliased as cf.
	readyCourseFileSQL   = `cf.scan_status = 'clean' AND (cf.reviewed = false OR ` + hasOpenReportSQL + `)`
	blockedCourseFileSQL = `cf.scan_status IN ('suspicious', 'malicious', 'error') AND (cf.visible OR cf.reviewed = false)`
)

func (db *AdminDB) GetQueueCounts(ctx context.Context) (*v1.AdminQueueCounts, error) {
	counts, _, err := db.queues(ctx)
	return counts, err
}

func (db *AdminDB) queues(ctx context.Context) (*v1.AdminQueueCounts, *v1.AdminOverviewOldest, error) {
	counts, oldest := &v1.AdminQueueCounts{}, &v1.AdminOverviewOldest{}
	err := db.db.Pool.QueryRow(ctx, `
		SELECT reported.total, reported.oldest, replies.total, replies.oldest, held.total, held.oldest, files.total, files.oldest
		FROM
			(SELECT count(*) AS total, min(report.oldest) AS oldest
				FROM (SELECT review_id, min(created_at) AS oldest FROM professor.review_report WHERE resolved = false GROUP BY review_id) report
				JOIN professor.review r ON r.id = report.review_id
				WHERE `+undecidedReviewSQL+`) reported,
			(SELECT count(DISTINCT rr.id) AS total, min(rp.created_at) AS oldest
				FROM professor.reply_report rp
				JOIN professor.review_reply rr ON rr.id = rp.reply_id
				JOIN professor.review r ON r.id = rr.review_id
				WHERE rp.resolved_at IS NULL AND `+publicReplySQL+`) replies,
			(SELECT count(*) AS total, min(r.created_at) AS oldest FROM professor.review r WHERE `+heldReviewSQL+`) held,
			-- Identical copies in one course are decided together.
			(SELECT count(DISTINCT (cf.course_tag, COALESCE(cf.sha256, cf.id::text))) AS total, min(cf.created_at) AS oldest
				FROM course.file cf WHERE `+readyCourseFileSQL+`) files`,
	).Scan(&counts.ReportedReviews, &oldest.ReportedReviews, &counts.ReportedReplies, &oldest.ReportedReplies,
		&counts.HeldReviews, &oldest.HeldReviews, &counts.CourseFiles, &oldest.CourseFiles)
	if err != nil {
		return nil, nil, fmt.Errorf("queue counts: %w", err)
	}

	requests, err := db.loadProfessorRequestIndex(ctx, "", 0)
	if err != nil {
		return nil, nil, fmt.Errorf("professor request counts: %w", err)
	}
	metadata := buildProfessorRequestMetadata(requests)
	professors := make(map[int64]struct{})
	for _, request := range requests {
		if request.Status != "pending" {
			continue
		}
		professors[metadata[request.ID].GroupID] = struct{}{}
		if oldest.ProfessorRequests == nil || request.CreatedAt.Before(*oldest.ProfessorRequests) {
			createdAt := request.CreatedAt
			oldest.ProfessorRequests = &createdAt
		}
	}
	counts.ProfessorRequests = int64(len(professors))
	return counts, oldest, nil
}

func (db *AdminDB) GetOverview(ctx context.Context, now time.Time) (*v1.AdminOverviewResponse, error) {
	counts, oldest, err := db.queues(ctx)
	if err != nil {
		return nil, err
	}
	overview := &v1.AdminOverviewResponse{Queues: *counts, Oldest: *oldest, Schedules: []v1.AdminOverviewSchedule{}}

	if overview.LastWeek, overview.WeekPrior, err = db.weeklyActivity(ctx, now); err != nil {
		return nil, err
	}

	err = db.db.Pool.QueryRow(ctx, `
		SELECT
			count(*) FILTER (WHERE cf.scan_status = 'pending' AND cf.deleted_at IS NULL),
			max(cf.scanned_at),
			count(*) FILTER (WHERE `+blockedCourseFileSQL+`),
			count(*) FILTER (WHERE `+blockedCourseFileSQL+` AND cf.visible),
			count(*) FILTER (WHERE cf.reviewed = false AND cf.scan_status = 'clean' AND cf.scan_report->'preview'->>'status' = 'failed')
		FROM course.file cf`,
	).Scan(&overview.Files.WaitingForScan, &overview.Files.LastScanAt, &overview.Files.Blocked, &overview.Files.PublicBlocked, &overview.Files.FailedPreviews)
	if err != nil {
		return nil, fmt.Errorf("course file health: %w", err)
	}

	rows, err := db.db.Pool.Query(ctx, `SELECT name, synced_at FROM schedule.term ORDER BY synced_at DESC, code DESC LIMIT 3`)
	if err != nil {
		return nil, fmt.Errorf("schedule health: %w", err)
	}
	defer rows.Close()
	for rows.Next() {
		var schedule v1.AdminOverviewSchedule
		if err := rows.Scan(&schedule.Term, &schedule.SyncedAt); err != nil {
			return nil, err
		}
		overview.Schedules = append(overview.Schedules, schedule)
	}
	return overview, rows.Err()
}

// weeklyActivity counts what students sent in the last seven days and in the seven
// before, including anything hidden or deleted since.
func (db *AdminDB) weeklyActivity(ctx context.Context, now time.Time) (lastWeek, weekPrior v1.AdminOverviewActivity, err error) {
	const week = 7 * 24 * time.Hour
	fields := map[string]func(*v1.AdminOverviewActivity) *int64{
		"reviews":            func(a *v1.AdminOverviewActivity) *int64 { return &a.Reviews },
		"replies":            func(a *v1.AdminOverviewActivity) *int64 { return &a.Replies },
		"reports":            func(a *v1.AdminOverviewActivity) *int64 { return &a.Reports },
		"course_files":       func(a *v1.AdminOverviewActivity) *int64 { return &a.CourseFiles },
		"professor_requests": func(a *v1.AdminOverviewActivity) *int64 { return &a.ProfessorRequests },
	}
	// Reviews, replies and reports on reviews store UTC without a time zone.
	rows, err := db.db.Pool.Query(ctx, `
		WITH period AS (
			SELECT $1::timestamptz AS from_time, $3::timestamptz AS to_time,
				$1::timestamptz AT TIME ZONE 'UTC' AS from_utc, $3::timestamptz AT TIME ZONE 'UTC' AS to_utc
		), sent AS (
			SELECT 'reviews' AS kind, created_at AT TIME ZONE 'UTC' AS at FROM professor.review, period WHERE created_at >= from_utc AND created_at < to_utc
			UNION ALL
			SELECT 'replies', created_at AT TIME ZONE 'UTC' FROM professor.review_reply, period WHERE created_at >= from_utc AND created_at < to_utc
			UNION ALL
			SELECT 'reports', created_at AT TIME ZONE 'UTC' FROM professor.review_report, period WHERE created_at >= from_utc AND created_at < to_utc
			UNION ALL
			SELECT 'reports', created_at FROM professor.reply_report, period WHERE created_at >= from_time AND created_at < to_time
			UNION ALL
			SELECT 'course_files', created_at FROM course.file, period WHERE created_at >= from_time AND created_at < to_time
			UNION ALL
			SELECT 'professor_requests', created_at FROM professor.professor_request, period WHERE created_at >= from_time AND created_at < to_time
		)
		SELECT kind, count(*) FILTER (WHERE at >= $2::timestamptz), count(*) FILTER (WHERE at < $2::timestamptz)
		FROM sent GROUP BY kind`, now.Add(-2*week), now.Add(-week), now)
	if err != nil {
		return lastWeek, weekPrior, fmt.Errorf("recent activity: %w", err)
	}
	defer rows.Close()
	for rows.Next() {
		var kind string
		var last, prior int64
		if err := rows.Scan(&kind, &last, &prior); err != nil {
			return lastWeek, weekPrior, fmt.Errorf("recent activity: %w", err)
		}
		*fields[kind](&lastWeek), *fields[kind](&weekPrior) = last, prior
	}
	return lastWeek, weekPrior, rows.Err()
}
