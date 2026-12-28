package database

import (
	"context"

	v1 "github.com/osamashannak/uaeu-space/services/internal/api/v1"
)

// The same reviews that make up the score on a professor's page. Fewer than three say too little.
const recentReviews = `
	JOIN LATERAL (
		SELECT AVG(r.score)::float8 AS score,
		       COUNT(*) AS count,
		       COUNT(DISTINCT r.session_id) FILTER (WHERE r.created_at >= NOW() - INTERVAL '7 days') AS this_week
		FROM professor.review r
		WHERE r.professor_email = p.email
		  AND r.visible
		  AND r.deleted_at IS NULL
		  AND r.created_at >= NOW() - INTERVAL '2 years'
	) recent ON recent.count >= 3`

// Counts five average reviews in, so three perfect ones don't beat two hundred good ones.
const bestFirst = `(recent.score * recent.count + 3.5 * 5) / (recent.count + 5) DESC, p.email`

// GetPopularProfessors returns well-rated professors at a university. Those reviewed by the most people this week
// come first, then those with the most reviews, as smaller universities can go a week without any.
func (db *ProfessorDB) GetPopularProfessors(ctx context.Context, university string) ([]v1.ProfessorSummary, error) {
	return db.professorSummaries(ctx, `
		SELECT p.email, p.name, p.college, recent.score, recent.count, ''
		FROM professor.professor p`+recentReviews+`
		WHERE p.visible AND p.university = $1 AND recent.score >= 3.5
		ORDER BY recent.this_week DESC, recent.count DESC, p.email
		LIMIT 5`, university)
}

// GetCourseProfessors returns the best-rated professors who teach a course.
func (db *ProfessorDB) GetCourseProfessors(ctx context.Context, tag string) ([]v1.ProfessorSummary, error) {
	return db.professorSummaries(ctx, `
		SELECT p.email, p.name, p.college, recent.score, recent.count, ''
		FROM professor.professor_course_history h
		JOIN professor.professor p ON p.email = h.email AND p.visible`+recentReviews+`
		WHERE h.course_tag = $1
		ORDER BY `+bestFirst+`
		LIMIT 5`, tag)
}

// GetAlternativeProfessors returns the best-rated professors who share a course with this one, and that course.
func (db *ProfessorDB) GetAlternativeProfessors(ctx context.Context, email string) ([]v1.ProfessorSummary, error) {
	return db.professorSummaries(ctx, `
		WITH shared AS (
			SELECT other.email, MIN(other.course_tag) AS course_tag
			FROM professor.professor_course_history own
			JOIN professor.professor_course_history other
			  ON other.course_tag = own.course_tag AND other.email <> own.email
			WHERE own.email = $1
			GROUP BY other.email
		)
		SELECT p.email, p.name, p.college, recent.score, recent.count, COALESCE(NULLIF(c.name, ''), shared.course_tag)
		FROM shared
		JOIN professor.professor p ON p.email = shared.email AND p.visible`+recentReviews+`
		LEFT JOIN course.course c ON c.tag = shared.course_tag
		ORDER BY `+bestFirst+`
		LIMIT 3`, email)
}

func (db *ProfessorDB) professorSummaries(ctx context.Context, query, value string) ([]v1.ProfessorSummary, error) {
	rows, err := db.Db.Pool.Query(ctx, query, value)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	professors := make([]v1.ProfessorSummary, 0)
	for rows.Next() {
		var p v1.ProfessorSummary
		if err := rows.Scan(&p.Email, &p.Name, &p.College, &p.Score, &p.ReviewsCount, &p.CourseName); err != nil {
			return nil, err
		}
		professors = append(professors, p)
	}
	return professors, rows.Err()
}

// LatestVisibilityChanges returns a text that changes whenever an admin hides, restores, edits or merges
// professors or reviews, or adds a professor that students asked for. It covers several decisions, as two
// saved at the same time can show up out of order.
func (db *ProfessorDB) LatestVisibilityChanges(ctx context.Context) (string, error) {
	var latest string
	err := db.Db.Pool.QueryRow(ctx, `
		SELECT COALESCE(string_agg(id::text, ',' ORDER BY id), '')
		FROM (
			SELECT id FROM moderation.action_log
			WHERE (target_type IN ('professor', 'professor_review') AND action IN ('hide', 'restore', 'edit', 'merge'))
				OR (target_type = 'professor_request' AND action = 'approve')
			ORDER BY id DESC
			LIMIT 20
		) decisions`).Scan(&latest)
	return latest, err
}
