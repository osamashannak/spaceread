package database

import (
	"context"
	"os"
	"slices"
	"testing"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/osamashannak/uaeu-space/services/internal/requestcheck"
	"github.com/osamashannak/uaeu-space/services/pkg/database"
)

// testDB connects the way the services do. Set TEST_DATABASE_URL to a migrated,
// disposable database to run the tests that need it.
func testDB(t *testing.T) (db *database.DB, exec func(sql string)) {
	t.Helper()
	url := os.Getenv("TEST_DATABASE_URL")
	if url == "" {
		t.Skip("TEST_DATABASE_URL is not set")
	}
	config, err := pgxpool.ParseConfig(url)
	if err != nil {
		t.Fatal(err)
	}
	config.ConnConfig.DefaultQueryExecMode = pgx.QueryExecModeSimpleProtocol
	pool, err := pgxpool.NewWithConfig(context.Background(), config)
	if err != nil {
		t.Fatal(err)
	}
	exec = func(sql string) {
		t.Helper()
		if _, err := pool.Exec(context.Background(), sql); err != nil {
			t.Fatal(err)
		}
	}
	clean := func() {
		exec(`DELETE FROM moderation.action_log WHERE target_id IN ('970001', '970002', '970003', '970004', '970005')`)
		exec(`DELETE FROM professor.professor_request WHERE id BETWEEN 970001 AND 970005`)
		exec(`DELETE FROM schedule.term WHERE code = 'check-test'`)
		exec(`DELETE FROM professor.professor WHERE email LIKE '%@check.test'`)
		exec(`DELETE FROM account.session WHERE id = 970000`)
	}
	clean()
	t.Cleanup(func() {
		clean()
		pool.Close()
	})
	exec(`INSERT INTO account.session (id, ip_address) VALUES (970000, '192.0.2.1')`)
	exec(`INSERT INTO professor.professor (email, name, college, university) VALUES ('listed@check.test', 'Listed Person', 'College of Checks', 'Check University')`)
	exec(`INSERT INTO professor.professor_request (id, professor_name, professor_email, university, session_id, created_at) VALUES
		(970001, 'new persn', 'wrong@check.test', 'Other University', 970000, '2026-01-01'),
		(970002, 'Person, New', NULL, 'Check University', 970000, '2026-01-02'),
		(970003, 'listed', NULL, 'Check University', 970000, '2026-01-03'),
		(970004, 'TBA', NULL, 'Check University', 970000, '2026-01-04'),
		(970005, 'Who Knows', NULL, 'Check University', 970000, '2026-01-05')`)
	return &database.DB{Pool: pool}, exec
}

func TestSettle(t *testing.T) {
	ctx := t.Context()
	pool, _ := testDB(t)
	db := New(pool)

	added := requestcheck.Check{Result: requestcheck.Add, Note: "On the list.", Name: "New Person", Email: "new@check.test", University: "Check University", College: "College of Checks", URL: "https://list"}
	checks := []requestcheck.Check{added, added,
		{Result: requestcheck.Listed, Note: "Listed.", Email: "listed@check.test"},
		{Result: requestcheck.Dismiss, Note: "Nobody."},
		{Result: requestcheck.Unclear, Note: "Unknown."},
	}
	for i := range checks {
		checks[i].RequestID = int64(970001 + i)
	}
	// A later check replaces an earlier one, and a request that is gone is left out.
	if err := db.Save(ctx, []requestcheck.Check{{RequestID: 970005, Result: requestcheck.Add, Note: "Before"}, {RequestID: 970099, Result: requestcheck.Add}}); err != nil {
		t.Fatal(err)
	}
	if err := db.Save(ctx, checks); err != nil {
		t.Fatal(err)
	}
	var saved int
	var note string
	if err := pool.Pool.QueryRow(ctx, `SELECT count(*), max(note) FILTER (WHERE request_id = 970005) FROM professor.professor_request_check WHERE request_id BETWEEN 970001 AND 970099`).Scan(&saved, &note); err != nil || saved != 5 || note != "Unknown." {
		t.Errorf("saved %d checks, the last one says %q: %v", saved, note, err)
	}

	for i, check := range checks {
		if done, err := db.Settle(ctx, check); err != nil || done != (i < 4) {
			t.Errorf("request %d: settled %v, %v", check.RequestID, done, err)
		}
	}
	if done, err := db.Settle(ctx, checks[0]); done || err != nil {
		t.Errorf("settled a request twice: %v, %v", done, err)
	}

	var got []string
	rows, err := pool.Pool.Query(ctx, `
		SELECT status || ' ' || COALESCE(resolved_professor_email, '-') || ' ' || COALESCE(moderation_note, '-')
		FROM professor.professor_request WHERE id BETWEEN 970001 AND 970005 ORDER BY id`)
	if err == nil {
		got, err = pgx.CollectRows(rows, pgx.RowTo[string])
	}
	want := []string{
		"approved new@check.test Checked automatically. On the list. https://list",
		"dismissed new@check.test Checked automatically. On the list. https://list",
		"dismissed listed@check.test Checked automatically. Listed.",
		"dismissed - Checked automatically. Nobody.",
		"pending - -",
	}
	if err != nil || !slices.Equal(got, want) {
		t.Errorf("got %q, %v", got, err)
	}

	professors, err := db.Professors(ctx)
	if err != nil || !slices.ContainsFunc(professors, func(professor requestcheck.Professor) bool {
		return professor.Name == "New Person" && professor.Email == "new@check.test" && professor.University == "Check University" && professor.College == "College of Checks" && professor.Visible
	}) {
		t.Errorf("the new professor wasn't added: %v", err)
	}
	requests, err := db.Requests(ctx)
	if err != nil || !slices.Contains(requests, requestcheck.Request{ID: 970005, Name: "Who Knows", University: "Check University", SessionID: 970000}) ||
		slices.ContainsFunc(requests, func(request requestcheck.Request) bool { return request.ID == 970001 }) {
		t.Errorf("got %+v, %v", requests, err)
	}
}

func TestTeachers(t *testing.T) {
	pool, exec := testDB(t)
	exec(`INSERT INTO schedule.term (code, name, synced_at) VALUES ('check-test', 'Check', now())`)
	exec(`INSERT INTO schedule.section (term, crn, course_tag, subject, course_number, title, sequence, campus, schedule_type, part_of_term, credit_hours,
			seats_available, max_enrollment, enrollment, attributes, meetings, linked)
		SELECT 'check-test', crn, 'CHECK1', 'CHECK', '1', '', '', '', '', '', 3, 0, 0, 0, '{}', '[]', false FROM unnest(ARRAY['1', '2']) crn`)
	exec(`INSERT INTO schedule.section_instructor (term, crn, position, name, email, is_primary, professor_email) VALUES
		('check-test', '1', 0, 'Person, Listed', NULL, true, 'listed@check.test'),
		('check-test', '1', 1, 'Teacher, Very New', NULL, false, NULL),
		('check-test', '2', 0, 'Teacher, Very New', 'Very.New@check.test', true, NULL)`)

	teachers, err := New(pool).Teachers(t.Context())
	if err != nil || !slices.Contains(teachers, requestcheck.Teacher{Name: "Very New Teacher", Email: "very.new@check.test", College: "College of Checks"}) {
		t.Errorf("got %+v, %v", teachers, err)
	}
}
