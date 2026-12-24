package database

import (
	"context"
	"fmt"
	"time"

	v1 "github.com/osamashannak/uaeu-space/services/internal/api/v1"
)

const (
	// reportedReviewSQL and heldReviewSQL expect professor.review to be aliased as r.
	// The review lists use the same rules, through needs_attention with open_reports,
	// and visible with reviewed.
	reportedReviewSQL = `r.deleted_at IS NULL AND NOT (r.visible = false AND r.reviewed = true)
		AND EXISTS (SELECT 1 FROM professor.review_report rr WHERE rr.review_id = r.id AND rr.resolved = false)`
	heldReviewSQL = `r.deleted_at IS NULL AND r.visible = false AND r.reviewed = false`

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
		SELECT reported.total, reported.oldest, held.total, held.oldest, files.total, files.oldest
		FROM
			(SELECT count(*) AS total, min((
				SELECT min(rr.created_at) FROM professor.review_report rr WHERE rr.review_id = r.id AND rr.resolved = false
			)) AS oldest FROM professor.review r WHERE `+reportedReviewSQL+`) reported,
			(SELECT count(*) AS total, min(r.created_at) AS oldest FROM professor.review r WHERE `+heldReviewSQL+`) held,
			-- Identical copies in one course are decided together.
			(SELECT count(DISTINCT (cf.course_tag, COALESCE(cf.sha256, cf.id::text))) AS total, min(cf.created_at) AS oldest
				FROM course.file cf WHERE `+readyCourseFileSQL+`) files`,
	).Scan(&counts.ReportedReviews, &oldest.ReportedReviews, &counts.HeldReviews, &oldest.HeldReviews, &counts.CourseFiles, &oldest.CourseFiles)
	if err != nil {
		return nil, nil, fmt.Errorf("queue counts: %w", err)
	}

	requests, err := db.loadProfessorRequestIndex(ctx, "")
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

	const week = 7 * 24 * time.Hour
	if overview.LastWeek, err = db.activityBetween(ctx, now.Add(-week), now); err != nil {
		return nil, err
	}
	if overview.WeekPrior, err = db.activityBetween(ctx, now.Add(-2*week), now.Add(-week)); err != nil {
		return nil, err
	}

	err = db.db.Pool.QueryRow(ctx, `
		SELECT
			count(*) FILTER (WHERE cf.scan_status = 'pending'),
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

// activityBetween counts what students sent, including anything hidden or deleted since.
func (db *AdminDB) activityBetween(ctx context.Context, from, to time.Time) (v1.AdminOverviewActivity, error) {
	var activity v1.AdminOverviewActivity
	// Reviews, replies and reports store UTC without a time zone.
	err := db.db.Pool.QueryRow(ctx, `
		WITH period AS (
			SELECT $1::timestamptz AS from_time, $2::timestamptz AS to_time,
				$1::timestamptz AT TIME ZONE 'UTC' AS from_utc, $2::timestamptz AT TIME ZONE 'UTC' AS to_utc
		)
		SELECT
			(SELECT count(*) FROM professor.review, period WHERE created_at >= from_utc AND created_at < to_utc),
			(SELECT count(*) FROM professor.review_reply, period WHERE created_at >= from_utc AND created_at < to_utc),
			(SELECT count(*) FROM professor.review_report, period WHERE created_at >= from_utc AND created_at < to_utc),
			(SELECT count(*) FROM course.file, period WHERE created_at >= from_time AND created_at < to_time),
			(SELECT count(*) FROM professor.professor_request, period WHERE created_at >= from_time AND created_at < to_time)`,
		from, to,
	).Scan(&activity.Reviews, &activity.Replies, &activity.Reports, &activity.CourseFiles, &activity.ProfessorRequests)
	if err != nil {
		return activity, fmt.Errorf("recent activity: %w", err)
	}
	return activity, nil
}
