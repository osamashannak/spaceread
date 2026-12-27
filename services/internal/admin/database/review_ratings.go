package database

import (
	"context"
	"fmt"
	"slices"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	v1 "github.com/osamashannak/uaeu-space/services/internal/api/v1"
	professordb "github.com/osamashannak/uaeu-space/services/internal/professor/database"
)

type ListSuspiciousReviewRatingPairOptions struct {
	Limit          int
	Offset         int
	MinScore       int
	Value          string
	Visible        string
	Search         string
	ReviewID       *int64
	ProfessorEmail string
}

type ReviewRatingRef struct {
	ReviewID  int64
	SessionID int64
}

type DeleteReviewRatingsDecision struct {
	Ratings     []ReviewRatingRef
	ActorUserID int64
	ReasonCode  string
	Note        *string
}

type DeleteReviewRatingsResult struct {
	DeletedCount      int64
	AffectedReviewIDs []int64
}

const deleteReviewRatingsQuery = `
	WITH targets AS (
		SELECT review_id, session_id
		FROM unnest($1::bigint[], $2::bigint[]) AS selected(review_id, session_id)
	),
	deleted AS (
		DELETE FROM professor.review_rating rating
		USING targets
		WHERE rating.review_id = targets.review_id
			AND rating.session_id = targets.session_id
		RETURNING rating.review_id, rating.session_id, rating.value, rating.created_at
	),
	logged AS (
		INSERT INTO moderation.action_log (
			actor_user_id,
			target_type,
			target_id,
			action,
			reason_code,
			note,
			previous_state,
			next_state
		)
		SELECT
			$3,
			'review_rating',
			deleted.review_id::text || ':' || deleted.session_id::text,
			'delete',
			$4,
			$5,
			jsonb_build_object(
				'review_id', deleted.review_id::text,
				'session_id', deleted.session_id::text,
				'value', CASE WHEN deleted.value THEN 'like' ELSE 'dislike' END,
				'created_at', deleted.created_at
			),
			NULL
		FROM deleted
		RETURNING target_id
	)
	SELECT review_id, COUNT(*)
	FROM deleted
	GROUP BY review_id
	ORDER BY review_id`

const (
	suspiciousReviewRatingCloseTimingSeconds  = int64(3600)
	suspiciousReviewRatingSameIPWeight        = 2
	suspiciousReviewRatingSameUserAgentWeight = 1
	suspiciousReviewRatingSameThumbmarkWeight = 5
	suspiciousReviewRatingSameCreepWeight     = 5
	suspiciousReviewRatingSameValueWeight     = 1
	suspiciousReviewRatingCloseTimingWeight   = 2
)

func suspiciousReviewRatingScore(sameIP, sameUserAgent, sameThumbmark, sameCreep, sameValue, closeTiming bool) int {
	score := 0
	if sameIP {
		score += suspiciousReviewRatingSameIPWeight
	}
	if sameUserAgent {
		score += suspiciousReviewRatingSameUserAgentWeight
	}
	if sameThumbmark {
		score += suspiciousReviewRatingSameThumbmarkWeight
	}
	if sameCreep {
		score += suspiciousReviewRatingSameCreepWeight
	}
	if sameValue {
		score += suspiciousReviewRatingSameValueWeight
	}
	if closeTiming {
		score += suspiciousReviewRatingCloseTimingWeight
	}
	return score
}

func buildSuspiciousReviewRatingPairsQuery(opts ListSuspiciousReviewRatingPairOptions) (string, []any) {
	if opts.Limit <= 0 {
		opts.Limit = 50
	}
	if opts.Offset < 0 {
		opts.Offset = 0
	}

	args := []any{opts.Limit, opts.Offset, opts.MinScore}
	nextArg := func(value any) string {
		args = append(args, value)
		return fmt.Sprintf("$%d", len(args))
	}

	conditions := []string{"r.deleted_at IS NULL"}

	switch opts.Value {
	case "like":
		conditions = append(conditions, "rr1.value = true AND rr2.value = true")
	case "dislike":
		conditions = append(conditions, "rr1.value = false AND rr2.value = false")
	case "mixed":
		conditions = append(conditions, "rr1.value <> rr2.value")
	}

	switch opts.Visible {
	case "hidden":
		conditions = append(conditions, "r.visible = false")
	case "any":
	default:
		conditions = append(conditions, "r.visible = true")
	}

	if opts.ReviewID != nil {
		conditions = append(conditions, "r.id = "+nextArg(*opts.ReviewID))
	}
	if opts.ProfessorEmail != "" {
		conditions = append(conditions, "r.professor_email ILIKE "+nextArg("%"+opts.ProfessorEmail+"%"))
	}
	if opts.Search != "" {
		param := nextArg("%" + opts.Search + "%")
		conditions = append(conditions, fmt.Sprintf(`(
			r.id::text ILIKE %[1]s
			OR r.professor_email ILIKE %[1]s
			OR COALESCE(p.name, '') ILIKE %[1]s
			OR COALESCE(p.college, '') ILIKE %[1]s
			OR COALESCE(p.university, '') ILIKE %[1]s
			OR r.content ILIKE %[1]s
			OR rr1.session_id::text ILIKE %[1]s
			OR rr2.session_id::text ILIKE %[1]s
			OR COALESCE(rr1.user_id::text, '') ILIKE %[1]s
			OR COALESCE(rr2.user_id::text, '') ILIKE %[1]s
			OR rr1.ip_address::text ILIKE %[1]s
			OR rr2.ip_address::text ILIKE %[1]s
			OR COALESCE(rr1.thumbmark_fingerprint, '') ILIKE %[1]s
			OR COALESCE(rr2.thumbmark_fingerprint, '') ILIKE %[1]s
			OR COALESCE(rr1.creep_fingerprint, '') ILIKE %[1]s
			OR COALESCE(rr2.creep_fingerprint, '') ILIKE %[1]s
		)`, param))
	}

	where := strings.Join(conditions, "\n\t\t\t\tAND ")
	const voteColumns = "review_id, session_id, user_id, value, created_at, ip_address, thumbmark_fingerprint, creep_fingerprint"
	closeTiming := fmt.Sprintf("abs(extract(epoch FROM rr1.created_at - rr2.created_at))::bigint < %d", suspiciousReviewRatingCloseTimingSeconds)
	branch := func(source, match, condition string) string {
		return fmt.Sprintf(`
			SELECT
				rr1.review_id,
				rr1.session_id AS session_1,
				rr2.session_id AS session_2,
				abs(extract(epoch FROM rr1.created_at - rr2.created_at))::bigint AS created_delta_seconds,
				GREATEST(rr1.created_at, rr2.created_at) AS latest,
				rr1.ip_address = rr2.ip_address AS same_ip,
				COALESCE(NULLIF(rr1.thumbmark_fingerprint, '') = rr2.thumbmark_fingerprint, false) AS same_thumbmark,
				COALESCE(NULLIF(rr1.creep_fingerprint, '') = rr2.creep_fingerprint, false) AS same_creep,
				rr1.value = rr2.value AS same_value
			FROM %[1]s rr1
			JOIN %[1]s rr2 ON rr1.review_id = rr2.review_id AND rr1.%[2]s = rr2.%[2]s AND rr1.session_id < rr2.session_id
			JOIN professor.review r ON r.id = rr1.review_id
			LEFT JOIN professor.professor p ON p.email = r.professor_email
			WHERE %[3]s
				AND %[4]s`, source, match, where, condition)
	}
	branches := []string{
		branch("fingerprinted", "thumbmark_fingerprint", "rr1.thumbmark_fingerprint <> ''"),
		branch("fingerprinted", "creep_fingerprint", "rr1.creep_fingerprint <> ''"),
	}

	// Most pairs only share an IP address, and they can't score high enough for
	// the stricter lists. The ones that share a browser too are found above.
	const sameIPOnly = suspiciousReviewRatingSameIPWeight + suspiciousReviewRatingSameUserAgentWeight + suspiciousReviewRatingSameValueWeight
	switch {
	case opts.MinScore <= sameIPOnly:
		branches = append(branches, branch("same_ip", "ip_address", "true"))
	case opts.MinScore <= sameIPOnly+suspiciousReviewRatingCloseTimingWeight:
		branches = append(branches, branch("same_ip", "ip_address", closeTiming))
	}

	query := fmt.Sprintf(`
		WITH fingerprinted AS MATERIALIZED (
			SELECT %[9]s FROM professor.review_rating
			WHERE thumbmark_fingerprint <> '' OR creep_fingerprint <> ''
		),
		same_ip AS MATERIALIZED (
			SELECT rating.*
			FROM (
				SELECT review_id, ip_address FROM professor.review_rating
				GROUP BY review_id, ip_address HAVING count(*) > 1
			) shared
			-- OFFSET 0 looks up only these votes. Without it, Postgres reads every vote through the index.
			CROSS JOIN LATERAL (
				SELECT %[9]s FROM professor.review_rating rr
				WHERE rr.review_id = shared.review_id AND rr.ip_address = shared.ip_address
				OFFSET 0
			) rating
		),
		pairs AS (%[8]s
		),
		scored AS MATERIALIZED (
			SELECT
				*,
				(
					(CASE WHEN same_ip THEN %[2]d ELSE 0 END) +
					(CASE WHEN same_thumbmark THEN %[4]d ELSE 0 END) +
					(CASE WHEN same_creep THEN %[5]d ELSE 0 END) +
					(CASE WHEN same_value THEN %[6]d ELSE 0 END) +
					(CASE WHEN created_delta_seconds < %[1]d THEN %[7]d ELSE 0 END)
				) AS score_without_user_agent
			FROM pairs
		),
		page AS (
			SELECT
				scored.*,
				matched.same_user_agent,
				score_without_user_agent + (CASE WHEN matched.same_user_agent THEN %[3]d ELSE 0 END) AS suspicion_score
			FROM scored
			LEFT JOIN account.session s1 ON s1.id = session_1
			LEFT JOIN account.session s2 ON s2.id = session_2
			CROSS JOIN LATERAL (SELECT COALESCE(NULLIF(s1.user_agent, '') = s2.user_agent, false) AS same_user_agent) matched
			-- Only looks up the browsers of pairs that can still make it onto this page.
			WHERE score_without_user_agent + %[3]d >= GREATEST($3, COALESCE((
					SELECT score_without_user_agent FROM scored ORDER BY 1 DESC OFFSET $1::bigint + $2::bigint - 1 LIMIT 1
				), 0))
				AND score_without_user_agent + (CASE WHEN matched.same_user_agent THEN %[3]d ELSE 0 END) >= $3
			ORDER BY suspicion_score DESC, created_delta_seconds, latest DESC, review_id DESC, session_1, session_2
			LIMIT $1 OFFSET $2
		)
		SELECT
			r.id,
			r.professor_email,
			COALESCE(p.name, r.professor_email),
			r.content,
			r.score,
			r.positive,
			r.created_at,
			r.visible,
			r.like_count,
			r.dislike_count,
			CASE WHEN rr1.value THEN 'like' ELSE 'dislike' END,
			rr1.session_id,
			rr1.user_id,
			rr1.thumbmark_fingerprint,
			rr1.creep_fingerprint,
			rr1.created_at,`+senderColumns("rr1", "s1")+`,
			CASE WHEN rr2.value THEN 'like' ELSE 'dislike' END,
			rr2.session_id,
			rr2.user_id,
			rr2.thumbmark_fingerprint,
			rr2.creep_fingerprint,
			rr2.created_at,`+senderColumns("rr2", "s2")+`,
			page.suspicion_score,
			page.created_delta_seconds,
			page.same_ip,
			page.same_user_agent,
			page.same_thumbmark,
			page.same_creep,
			page.same_value,
			page.created_delta_seconds < %[1]d
		FROM page
		JOIN professor.review_rating rr1 ON rr1.review_id = page.review_id AND rr1.session_id = page.session_1
		JOIN professor.review_rating rr2 ON rr2.review_id = page.review_id AND rr2.session_id = page.session_2
		JOIN professor.review r ON r.id = page.review_id
		LEFT JOIN professor.professor p ON p.email = r.professor_email
		LEFT JOIN account.session s1 ON s1.id = page.session_1
		LEFT JOIN account.session s2 ON s2.id = page.session_2
		ORDER BY page.suspicion_score DESC, page.created_delta_seconds, page.latest DESC, page.review_id DESC, page.session_1, page.session_2`,
		suspiciousReviewRatingCloseTimingSeconds,
		suspiciousReviewRatingSameIPWeight,
		suspiciousReviewRatingSameUserAgentWeight,
		suspiciousReviewRatingSameThumbmarkWeight,
		suspiciousReviewRatingSameCreepWeight,
		suspiciousReviewRatingSameValueWeight,
		suspiciousReviewRatingCloseTimingWeight,
		strings.Join(branches, "\n\n\t\t\tUNION\n"),
		voteColumns,
	)

	return query, args
}

func (db *AdminDB) ListSuspiciousReviewRatingPairs(ctx context.Context, opts ListSuspiciousReviewRatingPairOptions) ([]v1.AdminSuspiciousReviewRatingPair, error) {
	query, args := buildSuspiciousReviewRatingPairsQuery(opts)
	pairs := make([]v1.AdminSuspiciousReviewRatingPair, 0)
	err := db.queryInMemory(ctx, query, args, func(rows pgx.Rows) error {
		var pair v1.AdminSuspiciousReviewRatingPair
		if err := rows.Scan(slices.Concat([]any{
			&pair.Review.ID,
			&pair.Review.ProfessorEmail,
			&pair.Review.ProfessorName,
			&pair.Review.Text,
			&pair.Review.Score,
			&pair.Review.Positive,
			&pair.Review.CreatedAt,
			&pair.Review.Visible,
			&pair.Review.LikeCount,
			&pair.Review.DislikeCount,
			&pair.Rating1.Value,
			&pair.Rating1.SessionID,
			&pair.Rating1.UserID,
			&pair.Rating1.ThumbmarkFingerprint,
			&pair.Rating1.CreepFingerprint,
			&pair.Rating1.CreatedAt,
		}, senderTargets(&pair.Rating1.AdminSender), []any{
			&pair.Rating2.Value,
			&pair.Rating2.SessionID,
			&pair.Rating2.UserID,
			&pair.Rating2.ThumbmarkFingerprint,
			&pair.Rating2.CreepFingerprint,
			&pair.Rating2.CreatedAt,
		}, senderTargets(&pair.Rating2.AdminSender), []any{
			&pair.SuspicionScore,
			&pair.CreatedDeltaSeconds,
			&pair.SameIP,
			&pair.SameUserAgent,
			&pair.SameThumbmark,
			&pair.SameCreep,
			&pair.SameValue,
			&pair.CloseTiming,
		})...); err != nil {
			return err
		}

		pair.Rating1.ReviewID = pair.Review.ID
		pair.Rating2.ReviewID = pair.Review.ID
		pairs = append(pairs, pair)
		return nil
	})
	if err != nil {
		return nil, err
	}
	return pairs, nil
}

// queryInMemory is for the lists of repeated votes and reviews, which group everything there
// is. The database only gives a query about 2 MB, and does the rest on its slow disk.
func (db *AdminDB) queryInMemory(ctx context.Context, query string, args []any, scan func(pgx.Rows) error) error {
	return pgx.BeginTxFunc(ctx, db.db.Pool, pgx.TxOptions{AccessMode: pgx.ReadOnly}, func(tx pgx.Tx) error {
		if _, err := tx.Exec(ctx, "SET LOCAL work_mem = '16MB'"); err != nil {
			return err
		}
		rows, err := tx.Query(ctx, query, args...)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			if err := scan(rows); err != nil {
				return err
			}
		}
		return rows.Err()
	})
}

func (db *AdminDB) DeleteReviewRatings(ctx context.Context, decision DeleteReviewRatingsDecision) (*DeleteReviewRatingsResult, error) {
	reviewIDs, sessionIDs := reviewRatingDeleteArrays(decision.Ratings)

	tx, err := db.db.Pool.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)

	rows, err := tx.Query(
		ctx,
		deleteReviewRatingsQuery,
		reviewIDs,
		sessionIDs,
		decision.ActorUserID,
		decision.ReasonCode,
		decision.Note,
	)
	if err != nil {
		return nil, err
	}

	result := &DeleteReviewRatingsResult{
		AffectedReviewIDs: make([]int64, 0),
	}
	for rows.Next() {
		var (
			reviewID     int64
			deletedCount int64
		)
		if err := rows.Scan(&reviewID, &deletedCount); err != nil {
			rows.Close()
			return nil, err
		}
		result.AffectedReviewIDs = append(result.AffectedReviewIDs, reviewID)
		result.DeletedCount += deletedCount
	}
	if err := rows.Err(); err != nil {
		rows.Close()
		return nil, err
	}
	rows.Close()

	if err := tx.Commit(ctx); err != nil {
		return nil, err
	}

	return result, nil
}

func reviewRatingDeleteArrays(ratings []ReviewRatingRef) ([]int64, []int64) {
	reviewIDs := make([]int64, 0, len(ratings))
	sessionIDs := make([]int64, 0, len(ratings))
	for _, rating := range ratings {
		reviewIDs = append(reviewIDs, rating.ReviewID)
		sessionIDs = append(sessionIDs, rating.SessionID)
	}
	return reviewIDs, sessionIDs
}

func (db *AdminDB) RecomputeReviewRatingSortIndexes(ctx context.Context, reviewIDs []int64, now time.Time) (int, error) {
	return professordb.New(db.db).RecomputeReviewSortIndexes(ctx, reviewIDs, now)
}
