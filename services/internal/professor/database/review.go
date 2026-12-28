package database

import (
	"context"
	"errors"
	"fmt"
	"github.com/jackc/pgx/v5"
	"github.com/osamashannak/uaeu-space/services/internal/professor/model"
)

// publicReview is true for the reviews that anyone can open: not deleted, not held or hidden,
// and of a professor who is not hidden either. Queries that use it call the review r.
const publicReview = `(r.visible AND r.deleted_at IS NULL AND EXISTS (
	SELECT 1 FROM professor.professor p WHERE p.email = r.professor_email AND p.visible))`

// GetReview also returns reviews that only their author can see. Use GetPublicReview for everyone else.
func (db *ProfessorDB) GetReview(ctx context.Context, id int64) (*model.Review, error) {
	return db.getReview(ctx, id, `r.deleted_at IS NULL`)
}

func (db *ProfessorDB) GetPublicReview(ctx context.Context, id int64) (*model.Review, error) {
	return db.getReview(ctx, id, publicReview)
}

func (db *ProfessorDB) IsPublicReview(ctx context.Context, id int64) (bool, error) {
	var public bool
	err := db.Db.Pool.QueryRow(ctx,
		`SELECT EXISTS (SELECT 1 FROM professor.review r WHERE r.id = $1 AND `+publicReview+`)`, id).Scan(&public)
	return public, err
}

func (db *ProfessorDB) getReview(ctx context.Context, id int64, condition string) (*model.Review, error) {
	var review model.Review

	err := db.Db.Pool.QueryRow(ctx,
		`SELECT r.id, r.score, r.positive, r.content, r.attachment, r.professor_email, r.session_id, r.user_id, r.language
		 FROM professor.review r WHERE r.id = $1 AND `+condition, id).Scan(
		&review.ID,
		&review.Score,
		&review.Positive,
		&review.Content,
		&review.Attachment,
		&review.ProfessorEmail,
		&review.SessionId,
		&review.UserId,
		&review.Language)

	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, nil
		}
		return nil, err
	}

	return &review, nil
}

func (db *ProfessorDB) GetCourseName(ctx context.Context, tag string) (*string, error) {
	var name *string
	err := db.Db.Pool.QueryRow(ctx, `SELECT NULLIF(name, '') FROM course.course WHERE tag = $1`, tag).Scan(&name)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	return name, err
}

func (db *ProfessorDB) ExistsReviewIdentity(ctx context.Context, email string, sessionId int64, userId *int64) (bool, error) {
	return existsReviewIdentity(ctx, db.Db.Pool, email, sessionId, userId)
}

type rowQuerier interface {
	QueryRow(ctx context.Context, sql string, args ...any) pgx.Row
}

func existsReviewIdentity(ctx context.Context, db rowQuerier, email string, sessionId int64, userId *int64) (bool, error) {
	var exists bool

	err := db.QueryRow(ctx,
		`SELECT EXISTS(
			SELECT 1
			FROM professor.review
			WHERE professor_email = $1
			  AND deleted_at IS NULL
			  AND (session_id = $2 OR ($3::bigint IS NOT NULL AND user_id = $3))
		)`, email, sessionId, userId).Scan(&exists)
	if err != nil {
		return false, err
	}

	return exists, nil
}

// ErrAlreadyReviewed means the visitor already has a review of this professor.
var ErrAlreadyReviewed = errors.New("the visitor already reviewed this professor")

// InsertReview returns ErrAlreadyReviewed instead of saving a second review of the same visitor.
func (db *ProfessorDB) InsertReview(ctx context.Context, review *model.Review) error {
	return pgx.BeginFunc(ctx, db.Db.Pool, func(tx pgx.Tx) error {
		// Two submissions at once wait for each other here. Everyone locks the session before the
		// user, so that they never wait in a circle.
		identities := []string{fmt.Sprintf("session %d", *review.SessionId)}
		if review.UserId != nil {
			identities = append(identities, fmt.Sprintf("user %d", *review.UserId))
		}
		for _, identity := range identities {
			if _, err := tx.Exec(ctx, `SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`,
				"review of "+review.ProfessorEmail+" by "+identity); err != nil {
				return err
			}
		}

		// This has to be a statement of its own, to see what was saved while waiting.
		exists, err := existsReviewIdentity(ctx, tx, review.ProfessorEmail, *review.SessionId, review.UserId)
		if err != nil {
			return err
		}
		if exists {
			return ErrAlreadyReviewed
		}
		return insertReview(ctx, tx, review)
	})
}

func insertReview(ctx context.Context, tx pgx.Tx, review *model.Review) error {
	_, err := tx.Exec(ctx,
		`INSERT INTO professor.review (
			sort_index, id, score, positive, content, attachment, professor_email, ip_address, session_id, user_id,
			visible, uaeu_origin, language, created_at, gif, grade_received, course_taken,
			browser_fingerprint, thumbmark_fingerprint, creep_fingerprint, user_agent, ip_checked, unchecked
		)
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18::jsonb, $19, $20, $21, true, $22)`,
		review.SortIndex,
		review.ID,
		review.Score,
		review.Positive,
		review.Content,
		review.Attachment,
		review.ProfessorEmail,
		review.Sender.IPAddress,
		review.SessionId,
		review.UserId,
		review.Visible,
		review.UaeuOrigin,
		review.Language,
		review.CreatedAt,
		review.Gif,
		review.GradeReceived,
		review.CourseTaken,
		review.BrowserFingerprint,
		review.ThumbmarkFingerprint,
		review.CreepFingerprint,
		review.Sender.UserAgent,
		review.Unchecked)
	return err
}

func (db *ProfessorDB) SoftDeleteReview(ctx context.Context, reviewId int64) error {
	_, err := db.Db.Pool.Exec(ctx,
		`UPDATE professor.review SET deleted_at = now() WHERE id = $1`, reviewId)
	return err
}

func (db *ProfessorDB) GetTranslatedReview(ctx context.Context, reviewId int64) (*model.ReviewTranslation, error) {
	var translation model.ReviewTranslation

	err := db.Db.Pool.QueryRow(ctx,
		`SELECT review_id, target, translated_text, created_at
		 FROM professor.review_translation WHERE review_id = $1`, reviewId).Scan(
		&translation.ReviewId,
		&translation.Target,
		&translation.TranslatedText,
		&translation.CreatedAt)

	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, nil
		}
		return nil, err
	}

	return &translation, nil
}

func (db *ProfessorDB) InsertReviewTranslation(ctx context.Context, translation *model.ReviewTranslation) error {
	_, err := db.Db.Pool.Exec(ctx,
		`INSERT INTO professor.review_translation (review_id, target, translated_text)
			VALUES ($1, $2, $3)`,
		translation.ReviewId, translation.Target, translation.TranslatedText)
	return err
}

func (db *ProfessorDB) InsertReviewReport(ctx context.Context, report *model.ReviewReport) error {
	_, err := db.Db.Pool.Exec(ctx,
		`INSERT INTO professor.review_report (id, review_id, reason, session_id, ip_address, user_agent, ip_checked)
			VALUES ($1, $2, $3, $4, NULLIF($5, '')::inet, $6, true)`,
		report.ID, report.ReviewId, report.Reason, report.SessionId, report.Sender.IPAddress, report.Sender.UserAgent)
	return err
}

func (db *ProfessorDB) InsertReviewAttachment(ctx context.Context, attachment *model.ReviewAttachment) error {
	_, err := db.Db.Pool.Exec(ctx,
		`INSERT INTO professor.review_attachment (id, mime_type, size, width, height, visible, blob_name, ip_address, user_agent, ip_checked)
			VALUES ($1, $2, $3, $4, $5, $6, $7, NULLIF($8, '')::inet, $9, true)`,
		attachment.ID, attachment.MimeType, attachment.Size, attachment.Width, attachment.Height, attachment.Visible, attachment.BlobName,
		attachment.Sender.IPAddress, attachment.Sender.UserAgent)
	return err
}

// GetUnusedReviewAttachment returns a photo that no review has had yet, or nil. Otherwise the photo of
// a removed review could be published again with a new one.
func (db *ProfessorDB) GetUnusedReviewAttachment(ctx context.Context, attachmentId int64) (*model.ReviewAttachment, error) {
	var attachment model.ReviewAttachment

	err := db.Db.Pool.QueryRow(ctx,
		`SELECT a.id, a.mime_type, a.size, a.width, a.height, COALESCE(a.visible, false), a.blob_name
		 FROM professor.review_attachment a
		 WHERE a.id = $1 AND NOT EXISTS (SELECT 1 FROM professor.review r WHERE r.attachment = a.id)`, attachmentId).Scan(
		&attachment.ID,
		&attachment.MimeType,
		&attachment.Size,
		&attachment.Width,
		&attachment.Height,
		&attachment.Visible,
		&attachment.BlobName)

	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, nil
		}
		return nil, err
	}

	return &attachment, nil
}

func (db *ProfessorDB) ExistsReviewRatingFromIdentity(ctx context.Context, reviewId, sessionId int64, userId *int64) (*bool, error) {
	var exists bool

	err := db.Db.Pool.QueryRow(ctx,
		`SELECT EXISTS(
			SELECT 1
			FROM professor.review_rating
			WHERE review_id = $1
			  AND (session_id = $2 OR ($3::bigint IS NOT NULL AND user_id = $3))
		)`, reviewId, sessionId, userId).Scan(&exists)

	if err != nil {
		return nil, err
	}

	return &exists, nil
}

func (db *ProfessorDB) InsertReviewRating(ctx context.Context, rating *model.ReviewRating) error {
	_, err := db.Db.Pool.Exec(ctx,
		`INSERT INTO professor.review_rating (
			value, ip_address, review_id, session_id, user_id,
			browser_fingerprint, thumbmark_fingerprint, creep_fingerprint, user_agent, ip_checked
		)
		 VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $8, $9, true)`,
		rating.Value,
		rating.Sender.IPAddress,
		rating.ReviewId,
		rating.SessionId,
		rating.UserId,
		rating.BrowserFingerprint,
		rating.ThumbmarkFingerprint,
		rating.CreepFingerprint,
		rating.Sender.UserAgent)
	return err
}

func (db *ProfessorDB) DeleteReviewRating(ctx context.Context, reviewId int64, sessionId int64, userId *int64) error {
	_, err := db.Db.Pool.Exec(ctx,
		`DELETE FROM professor.review_rating
		 WHERE review_id = $1
		   AND (session_id = $2 OR ($3::bigint IS NOT NULL AND user_id = $3))`, reviewId, sessionId, userId)
	return err
}
