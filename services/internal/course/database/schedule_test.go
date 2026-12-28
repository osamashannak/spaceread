package database

import (
	"context"
	"encoding/json"
	"os"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/osamashannak/uaeu-space/services/pkg/database"
)

// Set TEST_DATABASE_URL to a migrated, disposable database to run this test.
func TestScheduleQueries(t *testing.T) {
	url := os.Getenv("TEST_DATABASE_URL")
	if url == "" {
		t.Skip("TEST_DATABASE_URL is not set")
	}
	ctx := context.Background()
	config, err := pgxpool.ParseConfig(url)
	if err != nil {
		t.Fatal(err)
	}
	config.ConnConfig.DefaultQueryExecMode = pgx.QueryExecModeSimpleProtocol
	pool, err := pgxpool.NewWithConfig(ctx, config)
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()
	store := &CourseDB{Db: &database.DB{Pool: pool}}

	const term = "999910"
	exec := func(sql string, args ...any) {
		t.Helper()
		if _, err := pool.Exec(ctx, sql, args...); err != nil {
			t.Fatal(err)
		}
	}
	cleanUp := func() {
		exec(`DELETE FROM schedule.term WHERE code = $1`, term)
		exec(`DELETE FROM professor.review WHERE professor_email LIKE '%@schedule-test.example'`)
		exec(`DELETE FROM professor.professor WHERE email LIKE '%@schedule-test.example'`)
	}
	cleanUp()
	defer cleanUp()

	exec(`INSERT INTO professor.professor (email, name, college, university, visible) VALUES
		('shown@schedule-test.example', 'Shown', 'Law', 'Test', true),
		('hidden@schedule-test.example', 'Hidden', 'Law', 'Test', false)`)
	exec(`INSERT INTO professor.review (id, score, positive, professor_email, visible, created_at, deleted_at) VALUES
		(970001, 5, true, 'shown@schedule-test.example', true, now(), NULL),
		(970002, 4, true, 'shown@schedule-test.example', true, now(), NULL),
		(970003, 1, false, 'shown@schedule-test.example', false, now(), NULL),
		(970004, 1, false, 'shown@schedule-test.example', true, now(), now()),
		(970005, 1, false, 'shown@schedule-test.example', true, now() - INTERVAL '3 years', NULL),
		(970006, 5, true, 'hidden@schedule-test.example', true, now(), NULL)`)
	exec(`INSERT INTO schedule.term (code, name, synced_at) VALUES ($1, 'Test term', now())`, term)
	exec(`INSERT INTO schedule.section (term, crn, course_tag, subject, course_number, title, sequence, campus, schedule_type,
			part_of_term, credit_hours, seats_available, max_enrollment, enrollment, attributes, meetings, linked,
			links, restrictions, prerequisites, corequisites) VALUES
		($1, '1', 'TEST101', 'TEST', '101', 'Lecture', '01', 'Male_Campus', 'Lecture', '1', 3, 5, 9, 4, '{}', '[]', true,
			'[["2"],["3"]]', '[{"kind":"college","allowed":true,"values":[{"code":"LW","name":"Law"}]},{"kind":"major","allowed":true,"values":[]}]',
			'[{"course_tag":"TEST100"}]', '[{"course_tag":"TEST202"}]'),
		($1, '2', 'TEST101', 'TEST', '101', 'Lab', '51', 'Male_Campus', 'Lab', '1', 0, 5, 9, 4, '{}', '[]', true, NULL, NULL, NULL, NULL),
		($1, '3', 'TEST191', 'TEST', '191', 'Lab', '51', 'Male_Campus', 'Lab', '1', 0, 5, 9, 4, '{}', '[]', true, NULL, '[]', NULL, NULL),
		($1, '4', 'TEST202', 'TEST', '202', 'Other', '01', 'Male_Campus', 'Lecture', '1', 3, 5, 9, 4, '{}', '[]', false, NULL, '[]', NULL, NULL)`, term)
	exec(`INSERT INTO schedule.section_instructor (term, crn, position, name, is_primary, professor_email) VALUES
		($1, '1', 0, 'Shown', true, 'shown@schedule-test.example'),
		($1, '1', 1, 'Hidden', false, 'hidden@schedule-test.example'),
		($1, '1', 2, 'Unknown', false, NULL)`, term)

	sections, err := store.GetScheduleSections(ctx, term, []string{"TEST101"})
	if err != nil {
		t.Fatal(err)
	}
	var crns []string
	for _, section := range sections {
		crns = append(crns, section.CRN)
	}
	if len(crns) != 3 || crns[0] != "1" || crns[1] != "2" || crns[2] != "3" {
		t.Fatalf("expected the course and its lab from another course, got %v", crns)
	}
	instructors := sections[0].Instructors
	if len(instructors) != 3 || instructors[0].Score == nil || *instructors[0].Score != 4.5 || instructors[0].ReviewCount != 2 {
		t.Errorf("expected only visible reviews from the last two years to count: %+v", instructors)
	}
	for _, instructor := range instructors[1:] {
		if instructor.Score != nil || instructor.ProfessorEmail != nil || instructor.ReviewCount != 0 {
			t.Errorf("expected no professor page: %+v", instructor)
		}
	}
	var rules []struct{ Kind string }
	if err := json.Unmarshal(sections[0].Restrictions, &rules); err != nil || len(rules) != 1 || rules[0].Kind != "college" {
		t.Errorf("unexpected restrictions: %s", sections[0].Restrictions)
	}
	if string(sections[1].Restrictions) != "null" || string(sections[2].Restrictions) != "[]" || string(sections[1].Links) != "null" {
		t.Errorf("unknown rules must stay null: %s %s %s", sections[1].Restrictions, sections[2].Restrictions, sections[1].Links)
	}

	catalog, err := store.GetScheduleCatalog(ctx, term)
	if err != nil {
		t.Fatal(err)
	}
	if len(catalog) != 4 || catalog[0].Prerequisites[0].CourseTag != "TEST100" || catalog[0].Corequisites[0].CourseTag != "TEST202" || len(catalog[0].Restrictions) != 1 || len(catalog[1].Restrictions) != 0 {
		t.Errorf("unexpected catalog: %+v", catalog)
	}
	version := func() string {
		t.Helper()
		terms, err := store.GetScheduleTerms(ctx)
		if err != nil {
			t.Fatal(err)
		}
		for _, saved := range terms {
			if saved.Code == term && saved.Name == "Test term" {
				return saved.Version
			}
		}
		t.Fatalf("term is missing: %+v", terms)
		return ""
	}
	saved := version()
	if saved == "" || version() != saved {
		t.Error("the version should stay the same while nothing changes")
	}
	exec(`UPDATE schedule.section SET details_checked_at = now() WHERE term = $1 AND crn = '2'`, term)
	withDetails := version()
	if withDetails == saved {
		t.Error("new details should change the version")
	}
	exec(`UPDATE schedule.section SET details_checked_at = now() - INTERVAL '6 days' WHERE term = $1 AND crn = '3'`, term)
	if version() == withDetails {
		t.Error("details that are due again sooner should change the version too")
	}
	withDetails = version()
	exec(`UPDATE schedule.term SET synced_at = now() WHERE code = $1`, term)
	if version() == withDetails {
		t.Error("new sections should change the version")
	}

	refreshes := func(age, sinceStarted string, moving bool) bool {
		t.Helper()
		exec(`UPDATE schedule.term SET synced_at = now() - $2::interval, refresh_started_at = now() - $3::interval, seats_moving = $4 WHERE code = $1`,
			term, age, sinceStarted, moving)
		due, err := store.ClaimScheduleRefresh(ctx, term, time.Hour, 3*time.Hour)
		if err != nil {
			t.Fatal(err)
		}
		return due
	}
	if refreshes("2 hours", "5 hours", false) || !refreshes("4 hours", "5 hours", false) {
		t.Error("a calm schedule should be copied after three hours")
	}
	if refreshes("50 minutes", "5 hours", true) || !refreshes("2 hours", "5 hours", true) {
		t.Error("a moving schedule should be copied after an hour")
	}
	if again, err := store.ClaimScheduleRefresh(ctx, term, time.Hour, 3*time.Hour); err != nil || again {
		t.Errorf("a copy that just started shouldn't start again, error %v", err)
	}
	if refreshes("2 days", "10 minutes", false) {
		t.Error("a copy that failed should wait before the next try")
	}
}
