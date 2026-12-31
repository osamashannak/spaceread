package database

import (
	"context"
	"fmt"
	"strings"

	v1 "github.com/osamashannak/uaeu-space/services/internal/api/v1"
)

// maxActivityTargets is how many things one entry names. The count covers the rest.
const maxActivityTargets = 3

type ListActivityOptions struct {
	Limit       int
	Offset      int
	TargetTypes []string // every type when empty
}

// ListActivity returns admin decisions from newest to oldest, and whether there are more.
func (db *AdminDB) ListActivity(ctx context.Context, opts ListActivityOptions) ([]v1.AdminActivityEntry, bool, error) {
	// Everything one decision changed was logged in one transaction, so it shares a
	// created_at. The reports a decision closed are counted on that decision.
	rows, err := db.db.Pool.Query(ctx, `
		WITH entry AS (
			SELECT max(log.id) AS id, log.created_at, log.actor_user_id, log.target_type, log.action, log.reason_code, log.note,
				count(*) AS total, array_to_string((array_agg(log.target_id ORDER BY log.id))[1:$3::int], ' ') AS target_ids
			FROM moderation.action_log log
			WHERE log.target_type <> 'review_report'
				AND (cardinality($4::text[]) = 0 OR log.target_type = ANY($4::text[]))
			GROUP BY log.created_at, log.actor_user_id, log.target_type, log.action, log.reason_code, log.note
			ORDER BY log.created_at DESC, max(log.id) DESC
			LIMIT $1 OFFSET $2
		)
		SELECT entry.id, entry.created_at, u.username, entry.target_type, entry.action, entry.reason_code, reason.label, entry.note,
			entry.total, entry.target_ids,
			CASE entry.target_type
				WHEN 'professor_review' THEN (
					SELECT count(*) FROM moderation.action_log report
					WHERE report.target_type = 'review_report' AND report.created_at = entry.created_at)
				WHEN 'review_reply' THEN (
					SELECT count(*) FROM professor.reply_report report WHERE report.resolved_at = entry.created_at)
				ELSE 0 END
		FROM entry
		LEFT JOIN account."user" u ON u.id = entry.actor_user_id
		LEFT JOIN moderation.reason reason ON reason.code = entry.reason_code
		ORDER BY entry.created_at DESC, entry.id DESC`,
		opts.Limit+1, opts.Offset, maxActivityTargets, append([]string{}, opts.TargetTypes...))
	if err != nil {
		return nil, false, fmt.Errorf("list activity: %w", err)
	}
	defer rows.Close()

	entries := []v1.AdminActivityEntry{}
	idsByType := map[string][]string{}
	for rows.Next() {
		var (
			entry     v1.AdminActivityEntry
			targetIDs string
		)
		if err := rows.Scan(&entry.ID, &entry.CreatedAt, &entry.Actor, &entry.TargetType, &entry.Action, &entry.ReasonCode,
			&entry.ReasonLabel, &entry.Note, &entry.Count, &targetIDs, &entry.ReportCount); err != nil {
			return nil, false, fmt.Errorf("scan activity: %w", err)
		}
		// Course tags, emails and numbers never contain a space.
		for _, id := range strings.Fields(targetIDs) {
			if entry.TargetType == "review_rating" {
				// Logged as "review:session". The review is what can be opened.
				id, _, _ = strings.Cut(id, ":")
			}
			entry.Targets = append(entry.Targets, v1.AdminActivityTarget{ID: id})
			idsByType[entry.TargetType] = append(idsByType[entry.TargetType], id)
		}
		entries = append(entries, entry)
	}
	if err := rows.Err(); err != nil {
		return nil, false, err
	}
	hasMore := len(entries) > opts.Limit
	if hasMore {
		entries = entries[:opts.Limit]
	}

	labels, err := db.activityTargetLabels(ctx, idsByType)
	if err != nil {
		return nil, false, err
	}
	for i := range entries {
		seen := map[string]bool{}
		targets := []v1.AdminActivityTarget{}
		for _, target := range entries[i].Targets {
			if seen[target.ID] {
				continue
			}
			seen[target.ID] = true
			if label, ok := labels[entries[i].TargetType+" "+target.ID]; ok {
				target = label
			}
			targets = append(targets, target)
		}
		entries[i].Targets = targets
	}
	return entries, hasMore, nil
}

// activityTargetQueries return the ID, name and text of each target of one type.
var activityTargetQueries = map[string]string{
	"professor_review": activityReviewTargetQuery,
	"review_rating":    activityReviewTargetQuery,
	"review_reply": `
		SELECT rr.id::text, COALESCE(p.name, r.professor_email), left(rr.content, 160)
		FROM professor.review_reply rr
		JOIN professor.review r ON r.id = rr.review_id
		LEFT JOIN professor.professor p ON p.email = r.professor_email
		WHERE rr.id = ANY($1::text[]::bigint[])`,
	"review_attachment": `
		SELECT r.attachment::text, COALESCE(p.name, r.professor_email), left(r.content, 160)
		FROM professor.review r LEFT JOIN professor.professor p ON p.email = r.professor_email
		WHERE r.attachment = ANY($1::text[]::bigint[])`,
	"course_file": `
		SELECT f.id::text, f.name, f.course_tag FROM course.file f WHERE f.id = ANY($1::text[]::bigint[])`,
	"professor_request": `
		SELECT pr.id::text, pr.professor_name, pr.university FROM professor.professor_request pr WHERE pr.id = ANY($1::text[]::bigint[])`,
	"professor": `
		SELECT p.email, p.name, p.university FROM professor.professor p WHERE p.email = ANY($1::text[])`,
	"course": `
		SELECT c.tag, c.tag, c.name FROM course.course c WHERE c.tag = ANY($1::text[])`,
}

const activityReviewTargetQuery = `
	SELECT r.id::text, COALESCE(p.name, r.professor_email), left(r.content, 160)
	FROM professor.review r LEFT JOIN professor.professor p ON p.email = r.professor_email
	WHERE r.id = ANY($1::text[]::bigint[])`

func (db *AdminDB) activityTargetLabels(ctx context.Context, idsByType map[string][]string) (map[string]v1.AdminActivityTarget, error) {
	labels := map[string]v1.AdminActivityTarget{}
	for targetType, ids := range idsByType {
		query, ok := activityTargetQueries[targetType]
		if !ok {
			continue
		}
		rows, err := db.db.Pool.Query(ctx, query, ids)
		if err != nil {
			return nil, fmt.Errorf("name activity targets: %w", err)
		}
		for rows.Next() {
			var target v1.AdminActivityTarget
			if err := rows.Scan(&target.ID, &target.Title, &target.Text); err != nil {
				rows.Close()
				return nil, fmt.Errorf("name activity targets: %w", err)
			}
			labels[targetType+" "+target.ID] = target
		}
		rows.Close()
		if err := rows.Err(); err != nil {
			return nil, err
		}
	}
	return labels, nil
}
