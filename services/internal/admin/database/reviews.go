package database

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	v1 "github.com/osamashannak/uaeu-space/services/internal/api/v1"
	"golang.org/x/sync/errgroup"
)

var (
	ErrConflict = errors.New("admin target conflict")
	ErrNotFound = errors.New("admin target not found")
)

type ListReviewOptions struct {
	Limit                int
	Offset               int
	Sort                 string
	RandomSeed           int64
	NeedsAttention       bool
	Deleted              string
	Visible              *bool
	IncludeUnchecked     bool // with Visible, also the reviews that were published unchecked
	Reviewed             *bool
	Positive             *bool
	StudentVerified      *bool
	UaeuOrigin           *bool
	Media                string
	OpenReports          string
	HasSession           string
	HasUser              string
	HasIP                string
	HasFingerprint       string
	Search               string
	ReviewID             *int64
	ProfessorEmail       string
	ProfessorName        string
	ProfessorCollege     string
	ProfessorUniversity  string
	Language             string
	CourseTaken          string
	GradeReceived        string
	ModerationReasonCode string
	ReviewerUserID       *int64
	SessionID            *int64
	UserID               *int64
	IPAddress            string
	Fingerprint          string
	ThumbmarkFingerprint string
	CreepFingerprint     string
	ScoreMin             *int
	ScoreMax             *int
	LikeMin              *int
	LikeMax              *int
	DislikeMin           *int
	DislikeMax           *int
	ReplyMin             *int64
	ReplyMax             *int64
	CreatedFrom          *time.Time
	CreatedTo            *time.Time
	ReviewedFrom         *time.Time
	ReviewedTo           *time.Time
}

type ListSuspiciousReviewPairOptions struct {
	Limit               int
	Offset              int
	MinScore            int
	SimilarityThreshold float64
	Visible             string
	ProfessorEmail      string
	Search              string
}

type ReviewPairRef struct {
	Review1ID int64
	Review2ID int64
}

type ReviewVisibilityDecision struct {
	ReviewID          int64
	Visible           bool
	ActorUserID       *int64
	ReasonCode        *string
	Note              *string
	ResolveReports    bool
	SkipAlreadyHidden bool
}

type ReviewPairKeepLatestDecision struct {
	Review1ID      int64
	Review2ID      int64
	KeepReviewID   *int64
	HideAll        bool
	ActorUserID    *int64
	ReasonCode     *string
	Note           *string
	ResolveReports bool
}

type ReviewPairBulkKeepLatestDecision struct {
	Pairs          []ReviewPairRef
	KeepReviewIDs  []int64
	HideAll        bool // hide every review in each group instead of keeping one
	ActorUserID    *int64
	ReasonCode     *string
	Note           *string
	ResolveReports bool
}

type AttachmentVisibilityDecision struct {
	AttachmentID int64
	Visible      bool
	ActorUserID  *int64
	ReasonCode   *string
	Note         *string
}

type ReasonUpdate struct {
	CurrentCode     string
	Code            string
	Label           string
	PolicyArea      string
	PolicyReference *string
	Active          bool
	SortOrder       int16
}

type ReviewNoteDecision struct {
	ReviewID    int64
	ActorUserID *int64
	Note        *string
}

type DecisionResult struct {
	Review              *v1.AdminReview
	ResolvedReportCount int64
	Action              string
}

type PairDecisionResult struct {
	Review1             *v1.AdminReview
	Review2             *v1.AdminReview
	ResolvedReportCount int64
	Action              string
}

type PairBatchDecisionResult struct {
	Pairs               []PairDecisionResult
	ResolvedReportCount int64
	Action              string
}

func (db *AdminDB) ListReasons(ctx context.Context) ([]v1.AdminReason, error) {
	rows, err := db.db.Pool.Query(ctx, `
		SELECT code, label, policy_area, policy_reference, active, sort_order
		FROM moderation.reason
		ORDER BY sort_order, code`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	reasons := make([]v1.AdminReason, 0)
	for rows.Next() {
		var reason v1.AdminReason
		if err := rows.Scan(
			&reason.Code,
			&reason.Label,
			&reason.PolicyArea,
			&reason.PolicyReference,
			&reason.Active,
			&reason.SortOrder,
		); err != nil {
			return nil, err
		}
		reasons = append(reasons, reason)
	}

	return reasons, rows.Err()
}

func (db *AdminDB) ReasonExists(ctx context.Context, code string) (bool, error) {
	var exists bool
	err := db.db.Pool.QueryRow(ctx,
		`SELECT EXISTS(SELECT 1 FROM moderation.reason WHERE code = $1 AND active)`, code).
		Scan(&exists)
	return exists, err
}

// CreateReason adds a reason after the existing ones.
func (db *AdminDB) CreateReason(ctx context.Context, code, label, policyArea string) (*v1.AdminReason, error) {
	reason := v1.AdminReason{Code: code, Label: label, PolicyArea: policyArea, Active: true}
	err := db.db.Pool.QueryRow(ctx, `
		INSERT INTO moderation.reason (code, label, policy_area, active, sort_order)
		SELECT $1, $2, $3, true, LEAST(COALESCE(max(sort_order), 0) + 10, 32767) FROM moderation.reason
		RETURNING sort_order`, code, label, policyArea).Scan(&reason.SortOrder)
	var pgErr *pgconn.PgError
	if errors.As(err, &pgErr) && pgErr.Code == "23505" {
		return nil, ErrConflict
	}
	if err != nil {
		return nil, err
	}
	return &reason, nil
}

func (db *AdminDB) UpdateReason(ctx context.Context, update ReasonUpdate) (*v1.AdminReason, error) {
	var reason v1.AdminReason
	err := db.db.Pool.QueryRow(ctx, `
		UPDATE moderation.reason
		SET
			code = $2,
			label = $3,
			policy_area = $4,
			policy_reference = $5,
			active = $6,
			sort_order = $7
		WHERE code = $1
		RETURNING code, label, policy_area, policy_reference, active, sort_order`,
		update.CurrentCode,
		update.Code,
		update.Label,
		update.PolicyArea,
		update.PolicyReference,
		update.Active,
		update.SortOrder,
	).Scan(
		&reason.Code,
		&reason.Label,
		&reason.PolicyArea,
		&reason.PolicyReference,
		&reason.Active,
		&reason.SortOrder,
	)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, ErrNotFound
		}
		var pgErr *pgconn.PgError
		if errors.As(err, &pgErr) && pgErr.Code == "23505" {
			return nil, ErrConflict
		}
		return nil, err
	}
	return &reason, nil
}

func (db *AdminDB) ListReviews(ctx context.Context, opts ListReviewOptions) ([]v1.AdminReview, int64, error) {
	ids, total, err := db.listReviewIDs(ctx, opts)
	if err != nil {
		return nil, 0, err
	}

	reviews, err := db.loadReviews(ctx, ids)
	if err != nil {
		return nil, 0, err
	}
	return reviews, total, nil
}

func (db *AdminDB) GetReview(ctx context.Context, id int64) (*v1.AdminReview, error) {
	reviews, err := db.loadReviews(ctx, []int64{id})
	if err != nil {
		return nil, err
	}
	if len(reviews) == 0 {
		return nil, nil
	}
	return &reviews[0], nil
}

type suspiciousReviewPairRow struct {
	Review1ID           int64
	Review2ID           int64
	SuspicionScore      int
	ContentSimilarity   float64
	CreatedDeltaSeconds int64
	SameIP              bool
	SameUaeuIP          bool
	SameSession         bool
	SameUser            bool
	SameUserAgent       bool
	SameThumbmark       bool
	SameCreep           bool
	SimilarContent      bool
	SameLanguage        bool
	SameScore           bool
	SameRecommendation  bool
	CloseTiming         bool
}

func (db *AdminDB) ListSuspiciousReviewPairs(ctx context.Context, opts ListSuspiciousReviewPairOptions) ([]v1.AdminSuspiciousReviewPair, error) {
	if opts.Limit <= 0 {
		opts.Limit = 50
	}
	if opts.Offset < 0 {
		opts.Offset = 0
	}
	if opts.SimilarityThreshold <= 0 {
		opts.SimilarityThreshold = 0.5
	}

	args := []any{opts.Limit, opts.Offset, opts.SimilarityThreshold, opts.MinScore}
	nextArg := func(value any) string {
		args = append(args, value)
		return fmt.Sprintf("$%d", len(args))
	}

	eligible := "r.deleted_at IS NULL AND r.session_id IS NOT NULL"
	// These are checked last, on the few pairs that were found.
	conditions := []string{"true"}
	switch opts.Visible {
	case "both":
		eligible += " AND r.visible"
	case "include_hidden":
	default:
		conditions = append(conditions, "(r1.visible OR r2.visible)")
	}
	if opts.ProfessorEmail != "" {
		eligible += " AND r.professor_email ILIKE " + nextArg("%"+opts.ProfessorEmail+"%")
	}
	if opts.Search != "" {
		param := nextArg("%" + opts.Search + "%")
		conditions = append(conditions, fmt.Sprintf(`(
			r1.id::text ILIKE %[1]s
			OR r2.id::text ILIKE %[1]s
			OR r1.professor_email ILIKE %[1]s
			OR COALESCE(p.name, '') ILIKE %[1]s
			OR COALESCE(p.college, '') ILIKE %[1]s
			OR COALESCE(p.university, '') ILIKE %[1]s
			OR r1.content ILIKE %[1]s
			OR r2.content ILIKE %[1]s
		)`, param))
	}

	// Grouping reads the reviews once. Joining them to themselves reads them hundreds of times.
	groups := []string{}
	for _, column := range []string{"session_id", "ip_address", "user_id", "thumbmark_fingerprint", "creep_fingerprint"} {
		groups = append(groups, fmt.Sprintf(`
			SELECT array_agg(id) AS ids FROM eligible WHERE %[1]s IS NOT NULL
			GROUP BY professor_email, %[1]s HAVING count(*) > 1`, column))
	}
	query := fmt.Sprintf(`
		WITH eligible AS MATERIALIZED (
			SELECT r.id, r.professor_email, r.visible, r.session_id, r.ip_address, r.user_id, r.thumbmark_fingerprint, r.creep_fingerprint
			FROM professor.review r
			WHERE %s
		),
		same_person AS (%s
		),
		candidate_pairs AS (
			SELECT DISTINCT r1.id AS review_1_id, r2.id AS review_2_id
			FROM same_person
			CROSS JOIN LATERAL unnest(ids) AS r1(id)
			CROSS JOIN LATERAL unnest(ids) AS r2(id)
			WHERE r1.id < r2.id
		),
		candidates AS (
			SELECT
				r1.id AS review_1_id,
				r2.id AS review_2_id,
				COALESCE(r1.ip_address = r2.ip_address, false) AS same_ip,
				(COALESCE(r1.ip_address = r2.ip_address, false) AND r1.uaeu_origin AND r2.uaeu_origin) AS same_uaeu_ip,
				(r1.session_id = r2.session_id) AS same_session,
				(r1.user_id IS NOT NULL AND r2.user_id IS NOT NULL AND r1.user_id = r2.user_id) AS same_user,
				COALESCE(NULLIF(s1.user_agent, '') IS NOT NULL AND s1.user_agent = s2.user_agent, false) AS same_user_agent,
				COALESCE(NULLIF(r1.thumbmark_fingerprint, '') IS NOT NULL AND r1.thumbmark_fingerprint = r2.thumbmark_fingerprint, false) AS same_thumbmark,
				COALESCE(NULLIF(r1.creep_fingerprint, '') IS NOT NULL AND r1.creep_fingerprint = r2.creep_fingerprint, false) AS same_creep,
				similarity(r1.content, r2.content)::double precision AS content_similarity,
				r1.language = r2.language AS same_language,
				r1.score = r2.score AS same_score,
				r1.positive = r2.positive AS same_recommendation,
				ABS(EXTRACT(EPOCH FROM (r1.created_at - r2.created_at)))::bigint AS created_delta_seconds
			FROM candidate_pairs cp
			JOIN professor.review r1 ON r1.id = cp.review_1_id
			JOIN professor.review r2 ON r2.id = cp.review_2_id
			LEFT JOIN professor.professor p ON p.email = r1.professor_email
			LEFT JOIN account.session s1 ON s1.id = r1.session_id
			LEFT JOIN account.session s2 ON s2.id = r2.session_id
			WHERE %s
		),
		scored AS (
			SELECT
				*,
				content_similarity > $3 AS similar_content,
				created_delta_seconds < 3600 AS close_timing,
				(
					(CASE WHEN same_ip AND same_uaeu_ip THEN 1 WHEN same_ip THEN 3 ELSE 0 END) +
					(CASE WHEN same_session THEN 6 ELSE 0 END) +
					(CASE WHEN same_user THEN 5 ELSE 0 END) +
					(CASE WHEN same_user_agent THEN 2 ELSE 0 END) +
					(CASE WHEN same_thumbmark THEN 4 ELSE 0 END) +
					(CASE WHEN same_creep THEN 4 ELSE 0 END) +
					(CASE WHEN content_similarity > $3 THEN 2 ELSE 0 END) +
					(CASE WHEN same_language THEN 1 ELSE 0 END) +
					(CASE WHEN same_score THEN 1 ELSE 0 END) +
					(CASE WHEN same_recommendation THEN 1 ELSE 0 END) +
					(CASE WHEN created_delta_seconds < 3600 THEN 2 ELSE 0 END)
				) AS suspicion_score
			FROM candidates
		)
		SELECT
			review_1_id,
			review_2_id,
			suspicion_score,
			content_similarity,
			created_delta_seconds,
			same_ip,
			same_uaeu_ip,
			same_session,
			same_user,
			same_user_agent,
			same_thumbmark,
			same_creep,
			similar_content,
			same_language,
			same_score,
			same_recommendation,
			close_timing
		FROM scored
		WHERE suspicion_score >= $4
		ORDER BY suspicion_score DESC, content_similarity DESC, created_delta_seconds ASC, review_2_id DESC
		LIMIT $1 OFFSET $2`, eligible, strings.Join(groups, "\n\t\t\tUNION ALL"), strings.Join(conditions, "\n\t\t\t\tAND "))

	pairRows := make([]suspiciousReviewPairRow, 0)
	reviewIDs := make([]int64, 0)
	seenReviewIDs := make(map[int64]struct{})
	addReviewID := func(id int64) {
		if _, ok := seenReviewIDs[id]; ok {
			return
		}
		seenReviewIDs[id] = struct{}{}
		reviewIDs = append(reviewIDs, id)
	}

	err := db.queryInMemory(ctx, query, args, func(rows pgx.Rows) error {
		var row suspiciousReviewPairRow
		if err := rows.Scan(
			&row.Review1ID,
			&row.Review2ID,
			&row.SuspicionScore,
			&row.ContentSimilarity,
			&row.CreatedDeltaSeconds,
			&row.SameIP,
			&row.SameUaeuIP,
			&row.SameSession,
			&row.SameUser,
			&row.SameUserAgent,
			&row.SameThumbmark,
			&row.SameCreep,
			&row.SimilarContent,
			&row.SameLanguage,
			&row.SameScore,
			&row.SameRecommendation,
			&row.CloseTiming,
		); err != nil {
			return err
		}
		pairRows = append(pairRows, row)
		addReviewID(row.Review1ID)
		addReviewID(row.Review2ID)
		return nil
	})
	if err != nil {
		return nil, err
	}
	if len(pairRows) == 0 {
		return []v1.AdminSuspiciousReviewPair{}, nil
	}

	reviews, err := db.loadReviews(ctx, reviewIDs)
	if err != nil {
		return nil, err
	}

	reviewsByID := make(map[int64]v1.AdminReview, len(reviews))
	for _, review := range reviews {
		reviewsByID[review.ID] = review
	}

	pairs := make([]v1.AdminSuspiciousReviewPair, 0, len(pairRows))
	for _, row := range pairRows {
		review1, ok1 := reviewsByID[row.Review1ID]
		review2, ok2 := reviewsByID[row.Review2ID]
		if !ok1 || !ok2 {
			continue
		}

		pairs = append(pairs, v1.AdminSuspiciousReviewPair{
			Review1:             review1,
			Review2:             review2,
			SuspicionScore:      row.SuspicionScore,
			ContentSimilarity:   row.ContentSimilarity,
			CreatedDeltaSeconds: row.CreatedDeltaSeconds,
			SameIP:              row.SameIP,
			SameUaeuIP:          row.SameUaeuIP,
			SameSession:         row.SameSession,
			SameUser:            row.SameUser,
			SameUserAgent:       row.SameUserAgent,
			SameThumbmark:       row.SameThumbmark,
			SameCreep:           row.SameCreep,
			SimilarContent:      row.SimilarContent,
			SameLanguage:        row.SameLanguage,
			SameScore:           row.SameScore,
			SameRecommendation:  row.SameRecommendation,
			CloseTiming:         row.CloseTiming,
		})
	}

	return pairs, nil
}

func (db *AdminDB) SetReviewVisibility(ctx context.Context, decision ReviewVisibilityDecision) (*DecisionResult, error) {
	tx, err := db.db.Pool.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)

	updateResult, err := updateReviewVisibilityInTx(ctx, tx, decision)
	if err != nil {
		return nil, err
	}

	if err := tx.Commit(ctx); err != nil {
		return nil, err
	}

	review, err := db.GetReview(ctx, decision.ReviewID)
	if err != nil {
		return nil, err
	}
	if review == nil {
		return nil, ErrNotFound
	}

	return &DecisionResult{
		Review:              review,
		ResolvedReportCount: updateResult.ResolvedReportCount,
		Action:              updateResult.Action,
	}, nil
}

// ErrNothingToUndo is returned when a review or reply has no decision that can be undone.
var ErrNothingToUndo = errors.New("no decision to undo")

// ReopenReview undoes the last decision on a review: it goes back to the state it
// had before, and the reports that decision closed are opened again.
func (db *AdminDB) ReopenReview(ctx context.Context, reviewID int64, actorUserID *int64) (*v1.AdminReview, error) {
	err := pgx.BeginFunc(ctx, db.db.Pool, func(tx pgx.Tx) error {
		return undoDecision(ctx, tx, "professor_review", "professor.review", `
			UPDATE professor.review_report rr
			SET resolved = false, resolved_at = NULL, resolver_user_id = NULL,
				resolution_action = NULL, resolution_reason_code = NULL, resolution_note = NULL
			FROM professor.review r
			WHERE r.id = $1 AND rr.review_id = r.id AND rr.resolved_at = r.reviewed_at`,
			reviewID, actorUserID)
	})
	if err != nil {
		return nil, err
	}
	review, err := db.GetReview(ctx, reviewID)
	if err == nil && review == nil {
		err = ErrNotFound
	}
	return review, err
}

// undoDecision puts a review or reply back to the state before the last decision. reopenReports runs
// first, and opens the reports that were closed at the item's reviewed_at.
func undoDecision(ctx context.Context, tx pgx.Tx, targetType, table, reopenReports string, id int64, actorUserID *int64) error {
	// A decision is logged in the transaction that sets reviewed_at, so the two times match.
	var state string
	err := tx.QueryRow(ctx, `
		SELECT log.previous_state::text
		FROM `+table+` r
		JOIN moderation.action_log log ON log.target_type = $2
			AND log.target_id = r.id::text AND log.created_at = r.reviewed_at
			AND log.action IN ('approve', 'hide', 'restore')
		WHERE r.id = $1 AND r.deleted_at IS NULL
		FOR UPDATE OF r`, id, targetType).Scan(&state)
	if errors.Is(err, pgx.ErrNoRows) {
		return ErrNothingToUndo
	}
	if err != nil {
		return err
	}

	if _, err := tx.Exec(ctx, reopenReports, id); err != nil {
		return err
	}

	// Marking a reply as reviewed doesn't log whether it was visible, because that stays the same.
	var previousState, nextState []byte
	if err := tx.QueryRow(ctx, `
		WITH current AS (
			SELECT id, jsonb_build_object(
				'visible', visible, 'reviewed', reviewed, 'reviewed_at', reviewed_at, 'reviewer_user_id', reviewer_user_id,
				'moderation_reason_code', moderation_reason_code, 'moderation_note', moderation_note) AS state
			FROM `+table+` WHERE id = $1
		)
		UPDATE `+table+` r
		SET visible = COALESCE((old.state->>'visible')::boolean, r.visible),
			reviewed = (old.state->>'reviewed')::boolean,
			reviewed_at = (old.state->>'reviewed_at')::timestamptz,
			reviewer_user_id = (old.state->>'reviewer_user_id')::bigint,
			moderation_reason_code = old.state->>'moderation_reason_code',
			moderation_note = old.state->>'moderation_note'
		FROM current, (SELECT $2::jsonb AS state) old
		WHERE r.id = current.id
		RETURNING current.state, jsonb_build_object('visible', r.visible, 'reviewed', r.reviewed)`,
		id, state).Scan(&previousState, &nextState); err != nil {
		return err
	}
	note := "Decision undone."
	return insertActionLog(ctx, tx, actionLogInput{
		ActorUserID:   actorUserID,
		TargetType:    targetType,
		TargetID:      strconv.FormatInt(id, 10),
		Action:        "edit",
		Note:          &note,
		PreviousState: previousState,
		NextState:     nextState,
	})
}

func (db *AdminDB) KeepLatestReviewInPair(ctx context.Context, decision ReviewPairKeepLatestDecision) (*PairDecisionResult, error) {
	result, err := db.KeepLatestReviewsInPairs(ctx, ReviewPairBulkKeepLatestDecision{
		Pairs: []ReviewPairRef{{
			Review1ID: decision.Review1ID,
			Review2ID: decision.Review2ID,
		}},
		KeepReviewIDs:  optionalReviewIDSlice(decision.KeepReviewID),
		HideAll:        decision.HideAll,
		ActorUserID:    decision.ActorUserID,
		ReasonCode:     decision.ReasonCode,
		Note:           decision.Note,
		ResolveReports: decision.ResolveReports,
	})
	if err != nil {
		return nil, err
	}
	if len(result.Pairs) != 1 {
		return nil, ErrNotFound
	}

	pair := result.Pairs[0]
	pair.ResolvedReportCount = result.ResolvedReportCount
	return &pair, nil
}

func (db *AdminDB) KeepLatestReviewsInPairs(ctx context.Context, decision ReviewPairBulkKeepLatestDecision) (*PairBatchDecisionResult, error) {
	tx, err := db.db.Pool.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)

	reviewIDs := make([]int64, 0, len(decision.Pairs)*2)
	seenReviewIDs := make(map[int64]struct{}, len(decision.Pairs)*2)
	addReviewID := func(id int64) {
		if _, ok := seenReviewIDs[id]; ok {
			return
		}
		seenReviewIDs[id] = struct{}{}
		reviewIDs = append(reviewIDs, id)
	}
	for _, pair := range decision.Pairs {
		addReviewID(pair.Review1ID)
		addReviewID(pair.Review2ID)
	}

	sort.Slice(reviewIDs, func(i, j int) bool {
		return reviewIDs[i] < reviewIDs[j]
	})

	resultsByID := make(map[int64]*visibilityUpdateResult, len(reviewIDs))
	reviewStates, err := lockReviewStates(ctx, tx, reviewIDs)
	if err != nil {
		return nil, err
	}

	keptReviewIDs := map[int64]struct{}{}
	if !decision.HideAll {
		keptReviewIDs, err = reviewIDsToKeepByPairComponent(decision.Pairs, reviewStates, decision.KeepReviewIDs)
		if err != nil {
			return nil, err
		}
	}
	targetReviewIDs := make([]int64, 0, len(reviewIDs)-len(keptReviewIDs))
	for _, reviewID := range reviewIDs {
		state := reviewStates[reviewID]
		if _, keep := keptReviewIDs[reviewID]; keep {
			resultsByID[reviewID] = &visibilityUpdateResult{
				PreviousVisible: state.Visible,
				Action:          "skipped",
				Skipped:         true,
			}
			continue
		}
		targetReviewIDs = append(targetReviewIDs, reviewID)
	}

	totalResolvedReports := int64(0)
	for _, reviewID := range targetReviewIDs {
		result, err := updateReviewVisibilityInTx(ctx, tx, ReviewVisibilityDecision{
			ReviewID:          reviewID,
			Visible:           false,
			ActorUserID:       decision.ActorUserID,
			ReasonCode:        decision.ReasonCode,
			Note:              decision.Note,
			ResolveReports:    decision.ResolveReports,
			SkipAlreadyHidden: true,
		})
		if err != nil {
			return nil, err
		}
		resultsByID[reviewID] = result
		totalResolvedReports += result.ResolvedReportCount
	}

	if err := tx.Commit(ctx); err != nil {
		return nil, err
	}

	reviews, err := db.loadReviews(ctx, reviewIDs)
	if err != nil {
		return nil, err
	}

	reviewsByID := make(map[int64]*v1.AdminReview, len(reviews))
	for i := range reviews {
		reviewsByID[reviews[i].ID] = &reviews[i]
	}

	pairResults := make([]PairDecisionResult, 0, len(decision.Pairs))
	anyChanged := false
	for _, pair := range decision.Pairs {
		review1, ok1 := reviewsByID[pair.Review1ID]
		review2, ok2 := reviewsByID[pair.Review2ID]
		if !ok1 || !ok2 {
			return nil, ErrNotFound
		}

		first := resultsByID[pair.Review1ID]
		second := resultsByID[pair.Review2ID]
		action := pairVisibilityAction(false, first, second)
		if action != "skipped" {
			anyChanged = true
		}
		pairResults = append(pairResults, PairDecisionResult{
			Review1: review1,
			Review2: review2,
			Action:  action,
		})
	}

	action := "skipped"
	if anyChanged {
		action = reviewVisibilityAction(true, false)
	}

	return &PairBatchDecisionResult{
		Pairs:               pairResults,
		ResolvedReportCount: totalResolvedReports,
		Action:              action,
	}, nil
}

type reviewVisibilityState struct {
	CreatedAt time.Time
	Visible   bool
}

func lockReviewStates(ctx context.Context, tx queryExecRunner, reviewIDs []int64) (map[int64]reviewVisibilityState, error) {
	rows, err := tx.Query(ctx, `
		SELECT id, created_at, visible
		FROM professor.review
		WHERE id = ANY($1::bigint[]) AND deleted_at IS NULL
		ORDER BY id
		FOR UPDATE`, reviewIDs)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	states := make(map[int64]reviewVisibilityState, len(reviewIDs))
	for rows.Next() {
		var (
			id    int64
			state reviewVisibilityState
		)
		if err := rows.Scan(&id, &state.CreatedAt, &state.Visible); err != nil {
			return nil, err
		}
		states[id] = state
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	if len(states) != len(reviewIDs) {
		return nil, ErrNotFound
	}
	return states, nil
}

func reviewIDsToKeepByPairComponent(pairs []ReviewPairRef, states map[int64]reviewVisibilityState, selectedReviewIDs []int64) (map[int64]struct{}, error) {
	parents := make(map[int64]int64, len(states))
	for id := range states {
		parents[id] = id
	}

	var find func(int64) int64
	find = func(id int64) int64 {
		parent := parents[id]
		if parent != id {
			parents[id] = find(parent)
		}
		return parents[id]
	}
	union := func(firstID, secondID int64) {
		firstRoot := find(firstID)
		secondRoot := find(secondID)
		if firstRoot != secondRoot {
			parents[secondRoot] = firstRoot
		}
	}

	for _, pair := range pairs {
		union(pair.Review1ID, pair.Review2ID)
	}

	latestByRoot := make(map[int64]int64)
	for id, state := range states {
		root := find(id)
		latestID, ok := latestByRoot[root]
		if !ok {
			latestByRoot[root] = id
			continue
		}
		latestState := states[latestID]
		if state.CreatedAt.After(latestState.CreatedAt) || (state.CreatedAt.Equal(latestState.CreatedAt) && id > latestID) {
			latestByRoot[root] = id
		}
	}

	selectedByRoot := make(map[int64]int64, len(selectedReviewIDs))
	for _, id := range selectedReviewIDs {
		if _, ok := states[id]; !ok {
			return nil, ErrNotFound
		}
		root := find(id)
		if selectedID, ok := selectedByRoot[root]; ok && selectedID != id {
			return nil, ErrConflict
		}
		selectedByRoot[root] = id
	}
	for root, id := range selectedByRoot {
		latestByRoot[root] = id
	}

	kept := make(map[int64]struct{}, len(latestByRoot))
	for _, id := range latestByRoot {
		kept[id] = struct{}{}
	}
	return kept, nil
}

func optionalReviewIDSlice(id *int64) []int64 {
	if id == nil {
		return nil
	}
	return []int64{*id}
}

type visibilityUpdateResult struct {
	PreviousVisible     bool
	ResolvedReportCount int64
	Action              string
	Skipped             bool
}

type queryExecRunner interface {
	txRunner
	Query(ctx context.Context, sql string, args ...any) (pgx.Rows, error)
	QueryRow(ctx context.Context, sql string, arguments ...any) pgx.Row
}

func updateReviewVisibilityInTx(ctx context.Context, tx queryExecRunner, decision ReviewVisibilityDecision) (*visibilityUpdateResult, error) {
	var (
		previousVisible bool
		previousState   []byte
		nextState       []byte
		err             error
	)

	if decision.SkipAlreadyHidden && !decision.Visible {
		err = tx.QueryRow(ctx, `
			SELECT visible
			FROM professor.review
			WHERE id = $1 AND deleted_at IS NULL
			FOR UPDATE`,
			decision.ReviewID,
		).Scan(&previousVisible)
		if err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return nil, ErrNotFound
			}
			return nil, err
		}

		if !previousVisible {
			resolvedCount := int64(0)
			if decision.ResolveReports {
				resolvedCount, err = resolveOpenReviewReports(ctx, tx, decision, "review_hidden")
				if err != nil {
					return nil, err
				}
			}
			return &visibilityUpdateResult{
				PreviousVisible:     previousVisible,
				ResolvedReportCount: resolvedCount,
				Action:              "skipped",
				Skipped:             true,
			}, nil
		}
	}

	err = tx.QueryRow(ctx, `
		WITH current AS (
			SELECT id, visible, reviewed, reviewed_at, reviewer_user_id, moderation_reason_code, moderation_note
			FROM professor.review
			WHERE id = $1 AND deleted_at IS NULL
			FOR UPDATE
		),
		updated AS (
			UPDATE professor.review r
			SET
				visible = $2,
				reviewed = true,
				reviewed_at = now(),
				reviewer_user_id = $3,
				moderation_reason_code = $4,
				moderation_note = $5
			FROM current
			WHERE r.id = current.id
			RETURNING
				current.visible AS previous_visible,
				jsonb_build_object(
					'visible', current.visible,
					'reviewed', current.reviewed,
					'reviewed_at', current.reviewed_at,
					'reviewer_user_id', current.reviewer_user_id,
					'moderation_reason_code', current.moderation_reason_code,
					'moderation_note', current.moderation_note
				) AS previous_state,
				jsonb_build_object(
					'visible', r.visible,
					'reviewed', r.reviewed,
					'reviewed_at', r.reviewed_at,
					'reviewer_user_id', r.reviewer_user_id,
					'moderation_reason_code', r.moderation_reason_code,
					'moderation_note', r.moderation_note
				) AS next_state
		)
		SELECT previous_visible, previous_state, next_state
		FROM updated`,
		decision.ReviewID,
		decision.Visible,
		decision.ActorUserID,
		decision.ReasonCode,
		decision.Note,
	).Scan(&previousVisible, &previousState, &nextState)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, ErrNotFound
		}
		return nil, err
	}

	action := reviewVisibilityAction(previousVisible, decision.Visible)
	if err := insertActionLog(ctx, tx, actionLogInput{
		ActorUserID:   decision.ActorUserID,
		TargetType:    "professor_review",
		TargetID:      strconv.FormatInt(decision.ReviewID, 10),
		Action:        action,
		ReasonCode:    decision.ReasonCode,
		Note:          decision.Note,
		PreviousState: previousState,
		NextState:     nextState,
	}); err != nil {
		return nil, err
	}

	var resolvedCount int64
	if decision.ResolveReports {
		resolutionAction := "review_kept_visible"
		if !decision.Visible {
			resolutionAction = "review_hidden"
		} else if !previousVisible {
			resolutionAction = "review_restored"
		}

		resolvedCount, err = resolveOpenReviewReports(ctx, tx, decision, resolutionAction)
		if err != nil {
			return nil, err
		}
	}

	return &visibilityUpdateResult{
		PreviousVisible:     previousVisible,
		ResolvedReportCount: resolvedCount,
		Action:              action,
	}, nil
}

func (db *AdminDB) SetAttachmentVisibility(ctx context.Context, decision AttachmentVisibilityDecision) (*DecisionResult, error) {
	tx, err := db.db.Pool.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)

	var (
		reviewID      int64
		previousState []byte
		nextState     []byte
	)

	err = tx.QueryRow(ctx, `
		WITH current AS (
			SELECT id, visible, reviewed, reviewed_at, reviewer_user_id, moderation_reason_code, moderation_note
			FROM professor.review_attachment
			WHERE id = $1
			FOR UPDATE
		),
		updated AS (
			UPDATE professor.review_attachment a
			SET
				visible = $2,
				reviewed = true,
				reviewed_at = now(),
				reviewer_user_id = $3,
				moderation_reason_code = $4,
				moderation_note = $5
			FROM current
			WHERE a.id = current.id
			RETURNING
				jsonb_build_object(
					'visible', current.visible,
					'reviewed', current.reviewed,
					'reviewed_at', current.reviewed_at,
					'reviewer_user_id', current.reviewer_user_id,
					'moderation_reason_code', current.moderation_reason_code,
					'moderation_note', current.moderation_note
				) AS previous_state,
				jsonb_build_object(
					'visible', a.visible,
					'reviewed', a.reviewed,
					'reviewed_at', a.reviewed_at,
					'reviewer_user_id', a.reviewer_user_id,
					'moderation_reason_code', a.moderation_reason_code,
					'moderation_note', a.moderation_note
				) AS next_state
		)
		SELECT r.id, updated.previous_state, updated.next_state
		FROM updated
		JOIN professor.review r ON r.attachment = $1
		LIMIT 1`,
		decision.AttachmentID,
		decision.Visible,
		decision.ActorUserID,
		decision.ReasonCode,
		decision.Note,
	).Scan(&reviewID, &previousState, &nextState)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, ErrNotFound
		}
		return nil, err
	}

	action := "hide"
	if decision.Visible {
		action = "restore"
	}

	if err := insertActionLog(ctx, tx, actionLogInput{
		ActorUserID:   decision.ActorUserID,
		TargetType:    "review_attachment",
		TargetID:      strconv.FormatInt(decision.AttachmentID, 10),
		Action:        action,
		ReasonCode:    decision.ReasonCode,
		Note:          decision.Note,
		PreviousState: previousState,
		NextState:     nextState,
	}); err != nil {
		return nil, err
	}

	if err := tx.Commit(ctx); err != nil {
		return nil, err
	}

	review, err := db.GetReview(ctx, reviewID)
	if err != nil {
		return nil, err
	}
	if review == nil {
		return nil, ErrNotFound
	}

	return &DecisionResult{
		Review: review,
		Action: action,
	}, nil
}

// maxFileDeletes is how many stored files are deleted at the same time.
const maxFileDeletes = 8

// AttachmentDeleteResult has the ID of every photo in exactly one list.
type AttachmentDeleteResult struct {
	Deleted []int64 // including photos that were already gone
	InUse   []int64 // shown on a review
	Failed  []int64 // the stored file couldn't be deleted
}

// DeleteAttachments deletes photos that nobody can see: those that aren't on a review, those that are
// hidden, and those on a hidden or deleted review. A review stays, without its photo. deleteFile removes
// a stored file, and is called from several goroutines. A photo whose file couldn't be deleted is kept,
// so that it can be tried again.
func (db *AdminDB) DeleteAttachments(ctx context.Context, attachmentIDs []int64, actorUserID *int64, deleteFile func(ctx context.Context, blobName string) error) (*AttachmentDeleteResult, error) {
	type photo struct {
		id       int64
		blobName string
		inUse    bool
		err      error
	}
	result := &AttachmentDeleteResult{}
	err := pgx.BeginFunc(ctx, db.db.Pool, func(tx pgx.Tx) error {
		rows, err := tx.Query(ctx, `
			SELECT a.id, a.blob_name, COALESCE(a.visible, false) AND EXISTS (
				SELECT 1 FROM professor.review r WHERE r.attachment = a.id AND r.visible AND r.deleted_at IS NULL)
			FROM professor.review_attachment a
			WHERE a.id = ANY($1::bigint[])
			ORDER BY a.id
			FOR UPDATE`, attachmentIDs)
		if err != nil {
			return err
		}
		photos, err := pgx.CollectRows(rows, func(row pgx.CollectableRow) (*photo, error) {
			var p photo
			return &p, row.Scan(&p.id, &p.blobName, &p.inUse)
		})
		if err != nil {
			return err
		}

		var wait sync.WaitGroup
		slots := make(chan struct{}, maxFileDeletes)
		for _, p := range photos {
			if p.inUse {
				continue
			}
			wait.Add(1)
			slots <- struct{}{}
			go func() {
				defer wait.Done()
				p.err = deleteFile(ctx, p.blobName)
				<-slots
			}()
		}
		wait.Wait()

		kept := map[int64]bool{}
		for _, p := range photos {
			switch {
			case p.inUse:
				kept[p.id] = true
				result.InUse = append(result.InUse, p.id)
			case p.err != nil:
				kept[p.id] = true
				result.Failed = append(result.Failed, p.id)
			}
		}
		for _, id := range attachmentIDs {
			if !kept[id] {
				kept[id] = true // in case an ID was sent twice
				result.Deleted = append(result.Deleted, id)
			}
		}

		// Logged in one statement, so the activity log shows it as one decision.
		// The log also keeps which reviews had the photo, as they no longer say so themselves.
		_, err = tx.Exec(ctx, `
			WITH deleted AS (
				DELETE FROM professor.review_attachment WHERE id = ANY($1::bigint[]) RETURNING *
			), removed AS (
				UPDATE professor.review SET attachment = NULL WHERE attachment IN (SELECT id FROM deleted)
			)
			INSERT INTO moderation.action_log (actor_user_id, target_type, target_id, action, previous_state)
			SELECT $2::bigint, 'review_attachment', deleted.id::text, 'delete', to_jsonb(deleted) || jsonb_build_object(
				'review_ids', ARRAY(SELECT r.id::text FROM professor.review r WHERE r.attachment = deleted.id ORDER BY r.id))
			FROM deleted`,
			append([]int64{}, result.Deleted...), actorUserID)
		return err
	})
	if err != nil {
		return nil, fmt.Errorf("delete attachments: %w", err)
	}
	return result, nil
}

// ErrNotPublic means a hidden or deleted review can't be pinned.
var ErrNotPublic = errors.New("the review isn't public")

// PinReview shows a review first on its professor's page, in place of the one pinned before, or stops doing so.
func (db *AdminDB) PinReview(ctx context.Context, reviewID int64, pinned bool, actorUserID *int64) (*v1.AdminReview, error) {
	err := pgx.BeginFunc(ctx, db.db.Pool, func(tx pgx.Tx) error {
		var public bool
		var before *int64
		err := tx.QueryRow(ctx, `
			SELECT r.visible AND r.deleted_at IS NULL, p.pinned_review_id
			FROM professor.review r
			JOIN professor.professor p ON p.email = r.professor_email
			WHERE r.id = $1
			FOR UPDATE`, reviewID).Scan(&public, &before)
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrNotFound
		}
		if err != nil {
			return err
		}
		if pinned && !public {
			return ErrNotPublic
		}
		if pinned == (before != nil && *before == reviewID) {
			return nil
		}

		var after *int64
		note := "Unpinned."
		if pinned {
			after, note = &reviewID, "Pinned to the top of the page."
		}
		if _, err := tx.Exec(ctx, `
			UPDATE professor.professor p
			SET pinned_review_id = $2
			FROM professor.review r
			WHERE r.id = $1 AND p.email = r.professor_email`, reviewID, after); err != nil {
			return err
		}
		previousState, err := json.Marshal(map[string]*int64{"pinned_review_id": before})
		if err != nil {
			return err
		}
		nextState, err := json.Marshal(map[string]*int64{"pinned_review_id": after})
		if err != nil {
			return err
		}
		return insertActionLog(ctx, tx, actionLogInput{
			ActorUserID:   actorUserID,
			TargetType:    "professor_review",
			TargetID:      strconv.FormatInt(reviewID, 10),
			Action:        "edit",
			Note:          &note,
			PreviousState: previousState,
			NextState:     nextState,
		})
	})
	if err != nil {
		return nil, err
	}
	review, err := db.GetReview(ctx, reviewID)
	if err == nil && review == nil {
		err = ErrNotFound
	}
	return review, err
}

func (db *AdminDB) SaveReviewNote(ctx context.Context, decision ReviewNoteDecision) (*DecisionResult, error) {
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
			FROM professor.review
			WHERE id = $1 AND deleted_at IS NULL
			FOR UPDATE
		),
		updated AS (
			UPDATE professor.review r
			SET
				moderation_note = $2,
				reviewer_user_id = $3
			FROM current
			WHERE r.id = current.id
			RETURNING
				jsonb_build_object('moderation_note', current.moderation_note) AS previous_state,
				jsonb_build_object('moderation_note', r.moderation_note, 'reviewer_user_id', r.reviewer_user_id) AS next_state
		)
		SELECT previous_state, next_state
		FROM updated`,
		decision.ReviewID,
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
		TargetType:    "professor_review",
		TargetID:      strconv.FormatInt(decision.ReviewID, 10),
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

	review, err := db.GetReview(ctx, decision.ReviewID)
	if err != nil {
		return nil, err
	}
	if review == nil {
		return nil, ErrNotFound
	}

	return &DecisionResult{
		Review: review,
		Action: "note",
	}, nil
}

func (db *AdminDB) listReviewIDs(ctx context.Context, opts ListReviewOptions) ([]int64, int64, error) {
	args := []any{opts.Limit, opts.Offset}
	conditions := make([]string, 0)
	nextArg := func(value any) string {
		args = append(args, value)
		return fmt.Sprintf("$%d", len(args))
	}
	add := func(condition string) {
		conditions = append(conditions, condition)
	}
	addBool := func(column string, value *bool) {
		if value != nil {
			add(fmt.Sprintf("%s = %s", column, nextArg(*value)))
		}
	}
	addText := func(column, value string) {
		if value != "" {
			add(fmt.Sprintf("%s ILIKE %s", column, nextArg("%"+value+"%")))
		}
	}
	addExactText := func(column, value string) {
		if value != "" {
			add(fmt.Sprintf("%s = %s", column, nextArg(value)))
		}
	}
	addIntMin := func(column string, value *int) {
		if value != nil {
			add(fmt.Sprintf("%s >= %s", column, nextArg(*value)))
		}
	}
	addIntMax := func(column string, value *int) {
		if value != nil {
			add(fmt.Sprintf("%s <= %s", column, nextArg(*value)))
		}
	}
	addInt64Min := func(column string, value *int64) {
		if value != nil {
			add(fmt.Sprintf("%s >= %s", column, nextArg(*value)))
		}
	}
	addInt64Max := func(column string, value *int64) {
		if value != nil {
			add(fmt.Sprintf("%s <= %s", column, nextArg(*value)))
		}
	}
	addTimeMin := func(column string, value *time.Time) {
		if value != nil {
			add(fmt.Sprintf("%s >= %s", column, nextArg(*value)))
		}
	}
	addTimeMax := func(column string, value *time.Time) {
		if value != nil {
			add(fmt.Sprintf("%s <= %s", column, nextArg(*value)))
		}
	}

	switch opts.Deleted {
	case "include":
	case "only":
		add("r.deleted_at IS NOT NULL")
	default:
		add("r.deleted_at IS NULL")
	}

	if opts.NeedsAttention {
		add("NOT (r.visible = false AND r.reviewed = true)")
		add("(r.reviewed = false OR COALESCE(rc.open_report_count, 0) > 0)")
	}

	if opts.Visible != nil && opts.IncludeUnchecked {
		add(fmt.Sprintf("(r.visible = %s OR r.unchecked)", nextArg(*opts.Visible)))
	} else {
		addBool("r.visible", opts.Visible)
	}
	addBool("r.reviewed", opts.Reviewed)
	addBool("r.positive", opts.Positive)
	addBool("r.student_verified", opts.StudentVerified)
	addBool("r.uaeu_origin", opts.UaeuOrigin)

	switch opts.Media {
	case "with_media":
		add("(r.attachment IS NOT NULL OR r.gif IS NOT NULL)")
	case "without_media":
		add("r.attachment IS NULL AND r.gif IS NULL")
	case "attachment":
		add("r.attachment IS NOT NULL")
	case "gif":
		add("r.gif IS NOT NULL")
	}
	addPresenceCondition := func(column, mode string) {
		switch mode {
		case "has":
			add(column + " IS NOT NULL")
		case "none":
			add(column + " IS NULL")
		}
	}
	addPresenceCondition("r.session_id", opts.HasSession)
	addPresenceCondition("r.user_id", opts.HasUser)
	addPresenceCondition("r.ip_address", opts.HasIP)
	switch opts.HasFingerprint {
	case "has":
		add("(r.thumbmark_fingerprint IS NOT NULL OR r.creep_fingerprint IS NOT NULL OR r.browser_fingerprint IS NOT NULL)")
	case "none":
		add("r.thumbmark_fingerprint IS NULL AND r.creep_fingerprint IS NULL AND r.browser_fingerprint IS NULL")
	}

	switch opts.OpenReports {
	case "has":
		add("COALESCE(rc.open_report_count, 0) > 0")
	case "none":
		add("COALESCE(rc.open_report_count, 0) = 0")
	}

	if opts.Search != "" {
		param := nextArg("%" + opts.Search + "%")
		add(fmt.Sprintf(`(
			r.id::text ILIKE %[1]s
			OR r.professor_email ILIKE %[1]s
			OR COALESCE(p.name, '') ILIKE %[1]s
			OR COALESCE(p.college, '') ILIKE %[1]s
			OR COALESCE(p.university, '') ILIKE %[1]s
			OR r.content ILIKE %[1]s
			OR COALESCE(r.course_taken, '') ILIKE %[1]s
			OR COALESCE(r.grade_received, '') ILIKE %[1]s
			OR r.language ILIKE %[1]s
			OR COALESCE(r.moderation_reason_code, '') ILIKE %[1]s
			OR COALESCE(r.moderation_note, '') ILIKE %[1]s
			OR COALESCE(r.thumbmark_fingerprint, '') ILIKE %[1]s
			OR COALESCE(r.creep_fingerprint, '') ILIKE %[1]s
			OR COALESCE(r.browser_fingerprint::text, '') ILIKE %[1]s
		)`, param))
	}

	if opts.ReviewID != nil {
		add(fmt.Sprintf("r.id = %s", nextArg(*opts.ReviewID)))
	}
	addText("r.professor_email", opts.ProfessorEmail)
	addText("COALESCE(p.name, '')", opts.ProfessorName)
	addText("COALESCE(p.college, '')", opts.ProfessorCollege)
	addText("COALESCE(p.university, '')", opts.ProfessorUniversity)
	addExactText("r.language", opts.Language)
	addText("COALESCE(r.course_taken, '')", opts.CourseTaken)
	addText("COALESCE(r.grade_received, '')", opts.GradeReceived)
	addExactText("COALESCE(r.moderation_reason_code, '')", opts.ModerationReasonCode)
	if opts.ReviewerUserID != nil {
		add(fmt.Sprintf("r.reviewer_user_id = %s", nextArg(*opts.ReviewerUserID)))
	}
	if opts.SessionID != nil {
		add(fmt.Sprintf("r.session_id = %s", nextArg(*opts.SessionID)))
	}
	if opts.UserID != nil {
		add(fmt.Sprintf("r.user_id = %s", nextArg(*opts.UserID)))
	}
	if opts.IPAddress != "" {
		add(fmt.Sprintf("r.ip_address::text ILIKE %s", nextArg("%"+opts.IPAddress+"%")))
	}
	if opts.Fingerprint != "" {
		param := nextArg("%" + opts.Fingerprint + "%")
		add(fmt.Sprintf(`(
			COALESCE(r.thumbmark_fingerprint, '') ILIKE %[1]s
			OR COALESCE(r.creep_fingerprint, '') ILIKE %[1]s
			OR COALESCE(r.browser_fingerprint::text, '') ILIKE %[1]s
		)`, param))
	}
	addText("COALESCE(r.thumbmark_fingerprint, '')", opts.ThumbmarkFingerprint)
	addText("COALESCE(r.creep_fingerprint, '')", opts.CreepFingerprint)

	addIntMin("r.score", opts.ScoreMin)
	addIntMax("r.score", opts.ScoreMax)
	addIntMin("r.like_count", opts.LikeMin)
	addIntMax("r.like_count", opts.LikeMax)
	addIntMin("r.dislike_count", opts.DislikeMin)
	addIntMax("r.dislike_count", opts.DislikeMax)
	addInt64Min("r.reply_count", opts.ReplyMin)
	addInt64Max("r.reply_count", opts.ReplyMax)
	addTimeMin("r.created_at", opts.CreatedFrom)
	addTimeMax("r.created_at", opts.CreatedTo)
	addTimeMin("r.reviewed_at", opts.ReviewedFrom)
	addTimeMax("r.reviewed_at", opts.ReviewedTo)

	where := "TRUE"
	if len(conditions) > 0 {
		where = strings.Join(conditions, "\n\t\t\tAND ")
	}
	orderBy := reviewListOrderBy(opts.Sort)
	if opts.Sort == "random" {
		seedArg := nextArg(opts.RandomSeed)
		orderBy = fmt.Sprintf("md5(r.id::text || ':' || %s::text), r.id", seedArg)
	}

	query := fmt.Sprintf(`
		WITH report_counts AS (
			SELECT
				review_id,
				count(*) FILTER (WHERE resolved = false) AS open_report_count,
				max(created_at) FILTER (WHERE resolved = false) AS latest_open_report_at
			FROM professor.review_report
			GROUP BY review_id
		)
		SELECT r.id, count(*) OVER() AS total_count
		FROM professor.review r
		LEFT JOIN professor.professor p ON p.email = r.professor_email
		LEFT JOIN report_counts rc ON rc.review_id = r.id
		WHERE %s
		ORDER BY %s
		LIMIT $1 OFFSET $2`, where, orderBy)

	rows, err := db.db.Pool.Query(ctx, query, args...)
	if err != nil {
		return nil, 0, err
	}
	defer rows.Close()

	ids := make([]int64, 0)
	var total int64
	for rows.Next() {
		var id int64
		if err := rows.Scan(&id, &total); err != nil {
			return nil, 0, err
		}
		ids = append(ids, id)
	}

	if err := rows.Err(); err != nil {
		return nil, 0, err
	}
	return ids, total, nil
}

func reviewListOrderBy(sort string) string {
	switch sort {
	case "oldest":
		return "r.created_at ASC, r.id ASC"
	case "most_reports":
		return "COALESCE(rc.open_report_count, 0) DESC, r.created_at DESC, r.id DESC"
	case "new_reports":
		return "rc.latest_open_report_at DESC NULLS LAST, r.created_at DESC, r.id DESC"
	case "random":
		return "random()"
	default:
		return "r.created_at DESC, r.id DESC"
	}
}

func (db *AdminDB) loadReviews(ctx context.Context, ids []int64) ([]v1.AdminReview, error) {
	if len(ids) == 0 {
		return []v1.AdminReview{}, nil
	}

	rows, err := db.db.Pool.Query(ctx, `
		SELECT
			r.sort_index,
			r.id,
			r.professor_email,
			COALESCE(p.name, r.professor_email) AS professor_name,
			p.college,
			p.university,
			r.score,
			r.positive,
			r.content,
			r.created_at,
			r.language,
			r.like_count,
			r.dislike_count,
			r.reply_count,
			r.grade_received,
			r.course_taken,
			r.gif,
			r.visible,
			r.reviewed,
			r.unchecked,
			r.reviewed_at,
			r.reviewer_user_id,
			r.deleted_at,
			r.uaeu_origin,
			r.student_verified,
			r.session_id,
			r.user_id,
			r.browser_fingerprint,
			r.thumbmark_fingerprint,
			r.creep_fingerprint,
			r.moderation_reason_code,
			r.moderation_note,
			COALESCE(p.pinned_review_id = r.id, false),
			a.id,
			a.mime_type,
			a.size,
			a.width,
			a.height,
			COALESCE(a.visible, false),
			a.reviewed,
			a.reviewed_at,
			a.reviewer_user_id,
			a.moderation_reason_code,
			a.moderation_note,
			a.created_at,
			a.blob_name,`+senderColumns("a", "s")+`,`+senderColumns("r", "s")+`
		FROM professor.review r
		LEFT JOIN professor.professor p ON p.email = r.professor_email
		LEFT JOIN account.session s ON s.id = r.session_id
		LEFT JOIN professor.review_attachment a ON a.id = r.attachment
		WHERE r.id = ANY($1::bigint[])`,
		ids,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	reviewsByID := make(map[int64]*v1.AdminReview, len(ids))
	for rows.Next() {
		var (
			review v1.AdminReview

			attachmentID                   *int64
			attachmentMimeType             *string
			attachmentSize                 *int
			attachmentWidth                *int
			attachmentHeight               *int
			attachmentVisible              *bool
			attachmentReviewed             *bool
			attachmentReviewedAt           *time.Time
			attachmentReviewerUserID       *int64
			attachmentModerationReasonCode *string
			attachmentModerationNote       *string
			attachmentCreatedAt            *time.Time
			attachmentBlobName             *string
			attachmentSender               v1.AdminSender
			browserFingerprint             []byte
		)

		if err := rows.Scan(append(append([]any{
			&review.SortIndex,
			&review.ID,
			&review.ProfessorEmail,
			&review.ProfessorName,
			&review.ProfessorCollege,
			&review.ProfessorUniversity,
			&review.Score,
			&review.Positive,
			&review.Text,
			&review.CreatedAt,
			&review.Language,
			&review.LikeCount,
			&review.DislikeCount,
			&review.ReplyCount,
			&review.GradeReceived,
			&review.CourseTaken,
			&review.Gif,
			&review.Visible,
			&review.Reviewed,
			&review.Unchecked,
			&review.ReviewedAt,
			&review.ReviewerUserID,
			&review.DeletedAt,
			&review.UaeuOrigin,
			&review.StudentVerified,
			&review.SessionID,
			&review.UserID,
			&browserFingerprint,
			&review.ThumbmarkFingerprint,
			&review.CreepFingerprint,
			&review.ModerationReasonCode,
			&review.ModerationNote,
			&review.Pinned,
			&attachmentID,
			&attachmentMimeType,
			&attachmentSize,
			&attachmentWidth,
			&attachmentHeight,
			&attachmentVisible,
			&attachmentReviewed,
			&attachmentReviewedAt,
			&attachmentReviewerUserID,
			&attachmentModerationReasonCode,
			&attachmentModerationNote,
			&attachmentCreatedAt,
			&attachmentBlobName,
		}, senderTargets(&attachmentSender)...), senderTargets(&review.AdminSender)...)...); err != nil {
			return nil, err
		}

		review.Reports = []v1.AdminReviewReport{}
		review.Replies = []v1.AdminReviewReply{}
		review.Ratings = []v1.AdminReviewRating{}
		review.ActionHistory = []v1.AdminModerationAction{}
		if len(browserFingerprint) > 0 {
			raw := json.RawMessage(append([]byte(nil), browserFingerprint...))
			review.BrowserFingerprint = &raw
		}

		if attachmentID != nil && attachmentMimeType != nil && attachmentSize != nil && attachmentWidth != nil && attachmentHeight != nil && attachmentVisible != nil && attachmentReviewed != nil && attachmentCreatedAt != nil && attachmentBlobName != nil {
			review.Attachment = &v1.AdminReviewAttachment{
				ID:                   *attachmentID,
				MimeType:             *attachmentMimeType,
				Size:                 *attachmentSize,
				Width:                *attachmentWidth,
				Height:               *attachmentHeight,
				Visible:              *attachmentVisible,
				Reviewed:             *attachmentReviewed,
				ReviewedAt:           attachmentReviewedAt,
				ReviewerUserID:       attachmentReviewerUserID,
				ModerationReasonCode: attachmentModerationReasonCode,
				ModerationNote:       attachmentModerationNote,
				CreatedAt:            *attachmentCreatedAt,
				URL:                  db.formatAttachmentURL(*attachmentBlobName),
				BlobName:             *attachmentBlobName,
				AdminSender:          attachmentSender,
			}
		}

		reviewsByID[review.ID] = &review
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}

	// Each one fills in a different field.
	group, groupCtx := errgroup.WithContext(ctx)
	for _, attach := range []func(context.Context, []int64, map[int64]*v1.AdminReview) error{
		db.attachReports, db.attachReplies, db.attachRatings, db.attachActionHistory,
	} {
		group.Go(func() error { return attach(groupCtx, ids, reviewsByID) })
	}
	if err := group.Wait(); err != nil {
		return nil, err
	}

	reviews := make([]v1.AdminReview, 0, len(ids))
	for _, id := range ids {
		if review, ok := reviewsByID[id]; ok {
			reviews = append(reviews, *review)
		}
	}

	return reviews, nil
}

func (db *AdminDB) attachReports(ctx context.Context, ids []int64, reviewsByID map[int64]*v1.AdminReview) error {
	rows, err := db.db.Pool.Query(ctx, `
		SELECT
			rp.id,
			rp.review_id,
			rp.reason,
			rp.session_id,
			rp.user_id,
			rp.created_at,
			rp.resolved,
			rp.resolved_at,
			rp.resolver_user_id,
			rp.resolution_action,
			rp.resolution_reason_code,
			rp.resolution_note,`+senderColumns("rp", "s")+`
		FROM professor.review_report rp
		LEFT JOIN account.session s ON s.id = rp.session_id
		WHERE rp.review_id = ANY($1::bigint[])
		ORDER BY rp.resolved ASC, rp.created_at DESC`,
		ids,
	)
	if err != nil {
		return err
	}
	defer rows.Close()

	for rows.Next() {
		var report v1.AdminReviewReport
		if err := rows.Scan(append([]any{
			&report.ID,
			&report.ReviewID,
			&report.Reason,
			&report.SessionID,
			&report.UserID,
			&report.CreatedAt,
			&report.Resolved,
			&report.ResolvedAt,
			&report.ResolverUserID,
			&report.ResolutionAction,
			&report.ResolutionReasonCode,
			&report.ResolutionNote,
		}, senderTargets(&report.AdminSender)...)...); err != nil {
			return err
		}
		if review, ok := reviewsByID[report.ReviewID]; ok {
			review.Reports = append(review.Reports, report)
		}
	}

	return rows.Err()
}

func (db *AdminDB) attachReplies(ctx context.Context, ids []int64, reviewsByID map[int64]*v1.AdminReview) error {
	rows, err := db.db.Pool.Query(ctx, `
		SELECT
			r.id,
			r.review_id,
			r.content,
			r.gif,
			r.visible,
			r.reviewed,
			r.reviewed_at,
			r.reviewer_user_id,
			r.moderation_reason_code,
			r.moderation_note,
			r.deleted_at,
			r.created_at,
			rn.name AS author,
			mentioned.name AS mention,
			r.op,
			r.like_count,
			r.session_id,
			r.user_id,
			(SELECT count(*) FROM professor.reply_report rp WHERE rp.reply_id = r.id AND rp.resolved_at IS NULL),`+senderColumns("r", "s")+`
		FROM professor.review_reply r
		LEFT JOIN professor.reply_name rn
			ON rn.review_id = r.review_id AND rn.session_id = r.session_id
		LEFT JOIN professor.review_reply mention_reply
			ON mention_reply.id = r.mention_id
		LEFT JOIN professor.reply_name mentioned
			ON mentioned.review_id = r.review_id AND mentioned.session_id = mention_reply.session_id
		LEFT JOIN account.session s ON s.id = r.session_id
		WHERE r.review_id = ANY($1::bigint[])
		ORDER BY r.created_at ASC, r.id ASC`,
		ids,
	)
	if err != nil {
		return err
	}
	defer rows.Close()

	for rows.Next() {
		var reply v1.AdminReviewReply
		if err := rows.Scan(append([]any{
			&reply.ID,
			&reply.ReviewID,
			&reply.Text,
			&reply.Gif,
			&reply.Visible,
			&reply.Reviewed,
			&reply.ReviewedAt,
			&reply.ReviewerUserID,
			&reply.ModerationReasonCode,
			&reply.ModerationNote,
			&reply.DeletedAt,
			&reply.CreatedAt,
			&reply.Author,
			&reply.Mention,
			&reply.Op,
			&reply.LikeCount,
			&reply.SessionID,
			&reply.UserID,
			&reply.OpenReportCount,
		}, senderTargets(&reply.AdminSender)...)...); err != nil {
			return err
		}
		if review, ok := reviewsByID[reply.ReviewID]; ok {
			review.Replies = append(review.Replies, reply)
		}
	}

	return rows.Err()
}

func (db *AdminDB) attachRatings(ctx context.Context, ids []int64, reviewsByID map[int64]*v1.AdminReview) error {
	rows, err := db.db.Pool.Query(ctx, `
		SELECT
			rt.review_id,
			CASE WHEN rt.value = true THEN 'like' ELSE 'dislike' END AS value,
			rt.session_id,
			rt.user_id,
			rt.created_at,`+senderColumns("rt", "s")+`
		FROM professor.review_rating rt
		LEFT JOIN account.session s ON s.id = rt.session_id
		WHERE rt.review_id = ANY($1::bigint[])
		ORDER BY rt.created_at DESC`,
		ids,
	)
	if err != nil {
		return err
	}
	defer rows.Close()

	for rows.Next() {
		var rating v1.AdminReviewRating
		if err := rows.Scan(append([]any{
			&rating.ReviewID,
			&rating.Value,
			&rating.SessionID,
			&rating.UserID,
			&rating.CreatedAt,
		}, senderTargets(&rating.AdminSender)...)...); err != nil {
			return err
		}
		if review, ok := reviewsByID[rating.ReviewID]; ok {
			review.Ratings = append(review.Ratings, rating)
		}
	}

	return rows.Err()
}

func (db *AdminDB) attachActionHistory(ctx context.Context, ids []int64, reviewsByID map[int64]*v1.AdminReview) error {
	targetIDs := make([]string, 0, len(ids))
	for _, id := range ids {
		targetIDs = append(targetIDs, strconv.FormatInt(id, 10))
	}

	rows, err := db.db.Pool.Query(ctx, `
		SELECT
			id,
			actor_user_id,
			target_type,
			target_id,
			action,
			reason_code,
			note,
			previous_state,
			next_state,
			created_at
		FROM moderation.action_log
		WHERE target_type = 'professor_review'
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

		reviewID, err := strconv.ParseInt(action.TargetID, 10, 64)
		if err != nil {
			return fmt.Errorf("parse action target id %q: %w", action.TargetID, err)
		}
		if review, ok := reviewsByID[reviewID]; ok {
			review.ActionHistory = append(review.ActionHistory, action)
		}
	}

	return rows.Err()
}

type actionLogInput struct {
	ActorUserID   *int64
	TargetType    string
	TargetID      string
	Action        string
	ReasonCode    *string
	Note          *string
	PreviousState []byte
	NextState     []byte
}

type txRunner interface {
	Exec(ctx context.Context, sql string, arguments ...any) (pgconn.CommandTag, error)
}

func insertActionLog(ctx context.Context, tx txRunner, input actionLogInput) error {
	_, err := tx.Exec(ctx, `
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
		VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8::jsonb)`,
		input.ActorUserID,
		input.TargetType,
		input.TargetID,
		input.Action,
		input.ReasonCode,
		input.Note,
		jsonbParam(input.PreviousState),
		jsonbParam(input.NextState),
	)
	return err
}

func resolveOpenReviewReports(ctx context.Context, tx txRunner, decision ReviewVisibilityDecision, resolutionAction string) (int64, error) {
	tag, err := tx.Exec(ctx, `
		WITH targets AS (
			SELECT
				id,
				jsonb_build_object(
					'resolved', resolved,
					'resolved_at', resolved_at,
					'resolver_user_id', resolver_user_id,
					'resolution_action', resolution_action,
					'resolution_reason_code', resolution_reason_code,
					'resolution_note', resolution_note
				) AS previous_state
			FROM professor.review_report
			WHERE review_id = $1 AND resolved = false
			FOR UPDATE
		),
		updated AS (
			UPDATE professor.review_report rr
			SET
				resolved = true,
				resolved_at = now(),
				resolver_user_id = $2,
				resolution_action = $3,
				resolution_reason_code = $4,
				resolution_note = $5
			FROM targets
			WHERE rr.id = targets.id
			RETURNING
				rr.id,
				targets.previous_state,
				jsonb_build_object(
					'resolved', rr.resolved,
					'resolved_at', rr.resolved_at,
					'resolver_user_id', rr.resolver_user_id,
					'resolution_action', rr.resolution_action,
					'resolution_reason_code', rr.resolution_reason_code,
					'resolution_note', rr.resolution_note
				) AS next_state
		)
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
			$2,
			'review_report',
			id::text,
			'resolve',
			$4,
			$5,
			previous_state,
			next_state
		FROM updated`,
		decision.ReviewID,
		decision.ActorUserID,
		resolutionAction,
		decision.ReasonCode,
		decision.Note,
	)
	if err != nil {
		return 0, err
	}
	return tag.RowsAffected(), nil
}

func reviewVisibilityAction(previousVisible, nextVisible bool) string {
	if nextVisible {
		if previousVisible {
			return "approve"
		}
		return "restore"
	}
	return "hide"
}

func pairVisibilityAction(nextVisible bool, results ...*visibilityUpdateResult) string {
	allSkipped := len(results) > 0
	previousVisible := false
	for _, result := range results {
		if result == nil {
			allSkipped = false
			continue
		}
		if result.PreviousVisible {
			previousVisible = true
		}
		if !result.Skipped {
			allSkipped = false
		}
	}
	if !nextVisible && allSkipped {
		return "skipped"
	}
	return reviewVisibilityAction(previousVisible, nextVisible)
}

func rawJSONPtr(data []byte) *json.RawMessage {
	if len(data) == 0 {
		return nil
	}
	msg := json.RawMessage(data)
	return &msg
}

func jsonbParam(data []byte) any {
	if len(data) == 0 {
		return nil
	}
	return string(data)
}
