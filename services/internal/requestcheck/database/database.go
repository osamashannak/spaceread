// Package database loads the requests to add a professor, and saves what the check found.
package database

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"

	admindb "github.com/osamashannak/uaeu-space/services/internal/admin/database"
	"github.com/osamashannak/uaeu-space/services/internal/requestcheck"
	"github.com/osamashannak/uaeu-space/services/pkg/database"
)

type DB struct {
	db    *database.DB
	admin *admindb.AdminDB
}

func New(db *database.DB) *DB {
	return &DB{db: db, admin: admindb.New(db)}
}

// Requests returns the requests that are waiting, oldest first.
func (d *DB) Requests(ctx context.Context) ([]requestcheck.Request, error) {
	rows, err := d.db.Pool.Query(ctx, `
		SELECT id, professor_name, COALESCE(professor_email, ''), university, session_id
		FROM professor.professor_request
		WHERE status = 'pending'
		ORDER BY created_at, id`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var requests []requestcheck.Request
	for rows.Next() {
		var request requestcheck.Request
		if err := rows.Scan(&request.ID, &request.Name, &request.Email, &request.University, &request.SessionID); err != nil {
			return nil, err
		}
		requests = append(requests, request)
	}
	return requests, rows.Err()
}

func (d *DB) Professors(ctx context.Context) ([]requestcheck.Professor, error) {
	rows, err := d.db.Pool.Query(ctx, `
		SELECT name, COALESCE(aliases, '{}'), email, university, college, visible
		FROM professor.professor
		ORDER BY email`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var professors []requestcheck.Professor
	for rows.Next() {
		var professor requestcheck.Professor
		if err := rows.Scan(&professor.Name, &professor.Aliases, &professor.Email, &professor.University, &professor.College, &professor.Visible); err != nil {
			return nil, err
		}
		professors = append(professors, professor)
	}
	return professors, rows.Err()
}

// Teachers returns everyone in the class search. It doesn't say which college they are in, so
// that comes from the professors who teach the same subjects.
func (d *DB) Teachers(ctx context.Context) ([]requestcheck.Teacher, error) {
	rows, err := d.db.Pool.Query(ctx, `
		WITH teaches AS (
			SELECT instructor.name, lower(instructor.email) AS email, instructor.professor_email, section.subject, count(*) AS sections
			FROM schedule.section_instructor instructor
			JOIN schedule.section section USING (term, crn)
			GROUP BY 1, 2, 3, 4
		),
		subject_college AS (
			SELECT DISTINCT ON (teaches.subject) teaches.subject, professor.college
			FROM teaches
			JOIN professor.professor professor ON professor.email = teaches.professor_email
			WHERE professor.college NOT IN ('Unknown', 'University College')
			GROUP BY teaches.subject, professor.college
			ORDER BY teaches.subject, count(DISTINCT professor.email) DESC, professor.college
		)
		SELECT DISTINCT ON (teaches.name)
			btrim(split_part(teaches.name, ',', 2) || ' ' || split_part(teaches.name, ',', 1)),
			COALESCE(max(teaches.email) OVER (PARTITION BY teaches.name), ''),
			COALESCE(subject_college.college, '')
		FROM teaches
		LEFT JOIN subject_college USING (subject)
		ORDER BY teaches.name, subject_college.college IS NULL, teaches.sections DESC`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var teachers []requestcheck.Teacher
	for rows.Next() {
		var teacher requestcheck.Teacher
		if err := rows.Scan(&teacher.Name, &teacher.Email, &teacher.College); err != nil {
			return nil, err
		}
		teachers = append(teachers, teacher)
	}
	return teachers, rows.Err()
}

// Save replaces what earlier checks found about the same requests.
func (d *DB) Save(ctx context.Context, checks []requestcheck.Check) error {
	type row struct {
		RequestID  int64               `json:"request_id"`
		Result     requestcheck.Result `json:"result"`
		Note       string              `json:"note"`
		Name       string              `json:"name"`
		Email      string              `json:"email"`
		University string              `json:"university"`
		College    string              `json:"college"`
		URL        string              `json:"url"`
	}
	rows := make([]row, 0, len(checks))
	for _, check := range checks {
		rows = append(rows, row(check))
	}
	data, err := json.Marshal(rows)
	if err != nil {
		return err
	}
	_, err = d.db.Pool.Exec(ctx, `
		INSERT INTO professor.professor_request_check (request_id, result, note, name, email, university, college, url)
		SELECT found.request_id, found.result, found.note, found.name, found.email, found.university, found.college, found.url
		FROM jsonb_to_recordset($1::jsonb) AS found(
			request_id bigint, result text, note text, name text, email text, university text, college text, url text)
		JOIN professor.professor_request request ON request.id = found.request_id
		ON CONFLICT (request_id) DO UPDATE SET
			result = excluded.result,
			note = excluded.note,
			name = excluded.name,
			email = excluded.email,
			university = excluded.university,
			college = excluded.college,
			url = excluded.url,
			checked_at = now()`, string(data))
	return err
}

// Settle does what a moderator would do with a request, and returns whether that is done. It leaves
// a request alone when a moderator was faster.
func (d *DB) Settle(ctx context.Context, check requestcheck.Check) (bool, error) {
	note := "Checked automatically. " + check.Note
	if check.URL != "" {
		note += " " + check.URL
	}
	decision := admindb.ProfessorRequestDecision{RequestID: check.RequestID, Note: &note}
	switch check.Result {
	case requestcheck.Add:
		decision.Decision = "approve"
		decision.ProfessorName, decision.ProfessorEmail = &check.Name, &check.Email
		decision.University, decision.College = &check.University, &check.College
	case requestcheck.Listed:
		decision.Decision, decision.ResolvedProfessorEmail = "mark_duplicate", &check.Email
	case requestcheck.Dismiss:
		decision.Decision = "dismiss"
	default:
		return false, nil
	}

	_, err := d.admin.DecideProfessorRequest(ctx, decision)
	if errors.Is(err, admindb.ErrProfessorAlreadyExists) {
		// Somebody else asked for the same professor, who was added just now.
		decision.Decision, decision.ResolvedProfessorEmail = "mark_duplicate", &check.Email
		decision.ProfessorName, decision.ProfessorEmail, decision.University, decision.College = nil, nil, nil, nil
		_, err = d.admin.DecideProfessorRequest(ctx, decision)
	}
	if errors.Is(err, admindb.ErrProfessorRequestAlreadyDecided) || errors.Is(err, admindb.ErrNotFound) {
		return false, nil
	}
	if err != nil {
		return false, fmt.Errorf("settle request %d: %w", check.RequestID, err)
	}
	return true, nil
}
