package database

import (
	"context"
	"errors"
	"github.com/jackc/pgx/v5"
	v1 "github.com/osamashannak/uaeu-space/services/internal/api/v1"
	"github.com/osamashannak/uaeu-space/services/internal/professor/model"
)

func (db *ProfessorDB) GetProfessors(ctx context.Context, university string) ([]v1.ProfessorInList, error) {
	var professors = make([]v1.ProfessorInList, 0)

	rows, err := db.Db.Pool.Query(ctx, `SELECT email, name FROM professor.professor WHERE visible AND university = $1 ORDER BY views DESC`, university)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	for rows.Next() {
		var (
			email string
			name  string
		)

		err := rows.Scan(&email, &name)
		if err != nil {
			return nil, err
		}

		professors = append(professors, v1.ProfessorInList{
			Email: email,
			Name:  name,
		})
	}

	return professors, nil
}

func (db *ProfessorDB) GetProfessor(ctx context.Context, email string) (*model.Professor, error) {
	var prof model.Professor

	err := db.Db.Pool.QueryRow(ctx,
		`SELECT email, name, university, college 
		 FROM professor.professor 
		 WHERE visible AND email = LOWER($1)`, email).
		Scan(&prof.Email, &prof.Name, &prof.University, &prof.College)

	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, nil
		}
		return nil, err
	}

	if err := db.incrementProfessorViews(ctx, email); err != nil {
		return nil, err
	}

	return &prof, nil
}

// GetSimilarProfessors returns the three professors that the most students from
// the given sessions also reviewed.
func (db *ProfessorDB) GetSimilarProfessors(ctx context.Context, sessions []int64, professorEmail, university string) ([]v1.SimilarProfessor, error) {
	similarProfessors := make([]v1.SimilarProfessor, 0)
	if len(sessions) == 0 {
		return similarProfessors, nil
	}

	// This runs on most professor pages, so it groups the reviews before it looks up any professor.
	rows, err := db.Db.Pool.Query(ctx, `
		WITH shared AS (
			SELECT r.professor_email, COUNT(DISTINCT r.session_id) AS students
			FROM professor.review r
			WHERE r.session_id = ANY($1::bigint[])
				AND r.professor_email != $2
				AND r.visible
				AND r.deleted_at IS NULL
				AND r.created_at >= NOW() - INTERVAL '2 years'
			GROUP BY r.professor_email
		),
		similar_professors AS (
			SELECT p.email, p.name, p.college
			FROM shared
			JOIN professor.professor p ON p.email = shared.professor_email
			WHERE p.university = $3 AND p.visible
			ORDER BY shared.students DESC, p.email
			LIMIT 3
		)
		SELECT p.email, p.name, p.college, totals.reviews, totals.score
		FROM similar_professors p
		CROSS JOIN LATERAL (
			SELECT COUNT(*) AS reviews, COALESCE(AVG(r.score), 0) AS score
			FROM professor.review r
			WHERE r.professor_email = p.email
				AND r.visible
				AND r.deleted_at IS NULL
				AND r.created_at >= NOW() - INTERVAL '2 years'
		) totals
		ORDER BY p.email`, sessions, professorEmail, university)

	if err != nil {
		return nil, err
	}
	defer rows.Close()

	for rows.Next() {
		var sp v1.SimilarProfessor

		if err := rows.Scan(
			&sp.ProfessorEmail,
			&sp.ProfessorName,
			&sp.ProfessorCollege,
			&sp.ReviewsCount,
			&sp.Score,
		); err != nil {
			return nil, err
		}

		similarProfessors = append(similarProfessors, sp)
	}

	return similarProfessors, rows.Err()
}

func (db *ProfessorDB) incrementProfessorViews(ctx context.Context, email string) error {
	_, err := db.Db.Pool.Exec(ctx, `UPDATE professor.professor SET views = views + 1 WHERE email = $1`, email)
	return err
}

func (db *ProfessorDB) GetProfessorCourses(ctx context.Context, email string) ([]v1.CourseInList, error) {
	query := `SELECT h.course_tag, COALESCE(c.name, '')
		FROM professor.professor_course_history h
		LEFT JOIN course.course c ON c.tag = h.course_tag
		WHERE h.email = $1
		ORDER BY h.course_tag`

	rows, err := db.Db.Pool.Query(ctx, query, email)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	courses := make([]v1.CourseInList, 0)
	for rows.Next() {
		var course v1.CourseInList
		if err := rows.Scan(&course.Tag, &course.Name); err != nil {
			return nil, err
		}
		courses = append(courses, course)
	}
	return courses, rows.Err()
}
