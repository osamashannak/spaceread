package database

import (
	"context"
	"os"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/osamashannak/uaeu-space/services/internal/schedule"
	"github.com/osamashannak/uaeu-space/services/pkg/database"
	"github.com/osamashannak/uaeu-space/services/pkg/schedule/models"
)

// Set TEST_DATABASE_URL to a migrated, disposable database to run this test.
func TestSavingSections(t *testing.T) {
	url := os.Getenv("TEST_DATABASE_URL")
	if url == "" {
		t.Skip("TEST_DATABASE_URL is not set")
	}
	ctx := context.Background()
	config, err := pgxpool.ParseConfig(url)
	if err != nil {
		t.Fatal(err)
	}
	// Match the services, which connect through the simple protocol.
	config.ConnConfig.DefaultQueryExecMode = pgx.QueryExecModeSimpleProtocol
	pool, err := pgxpool.NewWithConfig(ctx, config)
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()
	store := New(&database.DB{Pool: pool})

	const professor = "schedule.test@uaeu.ac.ae"
	cleanUp := func() {
		_, _ = pool.Exec(ctx, `DELETE FROM schedule.term WHERE code IN ('TEST10', 'TEST20')`)
		_, _ = pool.Exec(ctx, `DELETE FROM professor.professor WHERE email = $1`, professor)
	}
	cleanUp()
	defer cleanUp()
	must := func(err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}
	count := func(query string, args ...any) int {
		t.Helper()
		var n int
		must(pool.QueryRow(ctx, query, args...).Scan(&n))
		return n
	}
	_, err = pool.Exec(ctx, `INSERT INTO professor.professor (email, name, college, university) VALUES ($1, 'Schedule Test', '', $2)`, professor, university)
	must(err)

	professors, err := store.Professors(ctx)
	must(err)
	found := false
	for _, p := range professors {
		found = found || p.Email == professor && p.Name == "Schedule Test"
	}
	if !found {
		t.Fatal("professor is not listed")
	}

	start, end, maxCredits := 750, 825, 6.0
	term := models.Term{Code: "TEST10", Name: "Test term"}
	lecture := models.Section{
		CRN: "1", Subject: "TEST", CourseNumber: "111", Title: `Quotes "and" 'apostrophes' \ $1`, Linked: true, SeatsAvailable: -8,
		CreditHours: 1.5, CreditHoursMax: &maxCredits, Attributes: []string{"ENGL", "NLAB"},
		Instructors: []models.Instructor{{Name: "Test, Schedule", ProfessorEmail: professor, Primary: true}, {Name: "Gone", ProfessorEmail: "gone@uaeu.ac.ae"}},
		Meetings:    []models.Meeting{{Kind: models.MeetingClass, Days: []time.Weekday{time.Tuesday}, Start: &start, End: &end}},
	}
	lab := models.Section{CRN: "2", Subject: "TEST", CourseNumber: "111", Linked: true, Attributes: []string{}, Meetings: []models.Meeting{}}
	must(store.SaveSections(ctx, term, []models.Section{lecture, lab}))
	must(store.SaveSections(ctx, models.Term{Code: "TEST20", Name: "Other"}, []models.Section{lab}))

	if n := count(`SELECT count(*) FROM schedule.section WHERE term = 'TEST10' AND crn = '1' AND course_tag = 'TEST111'
		AND title = $1 AND seats_available = -8 AND credit_hours = 1.5 AND credit_hours_max = 6
		AND attributes = '{ENGL,NLAB}' AND meetings->0->>'start' = '750' AND meetings->0->'days' = '[2]' AND restrictions IS NULL`, lecture.Title); n != 1 {
		t.Fatal("section was not saved as given")
	}
	if n := count(`SELECT count(*) FROM schedule.section_instructor WHERE term = 'TEST10' AND professor_email = $1 AND email IS NULL AND is_primary`, professor); n != 1 {
		t.Fatal("instructor was not linked to the professor")
	}
	if n := count(`SELECT count(*) FROM schedule.section_instructor WHERE term = 'TEST10' AND name = 'Gone' AND professor_email IS NULL`); n != 1 {
		t.Fatal("instructor whose professor is gone should be kept without a link")
	}

	needing := func(before time.Time) []schedule.SectionRef {
		t.Helper()
		refs, err := store.SectionsNeedingDetails(ctx, "TEST10", before)
		must(err)
		return refs
	}
	hourAgo := time.Now().Add(-time.Hour)
	if refs := needing(hourAgo); len(refs) != 2 || refs[0] != (schedule.SectionRef{CRN: "1", Linked: true}) {
		t.Fatalf("new sections need details, got %+v", refs)
	}
	must(store.SaveDetails(ctx, "TEST10", []schedule.SectionDetails{{CRN: "1", Details: models.Details{
		Links:         [][]string{{"2"}},
		Restrictions:  []models.Restriction{{Kind: "college", Allowed: true, Values: []models.RestrictionValue{{Code: "LW", Name: "Law"}}}},
		Prerequisites: []models.Prerequisite{},
		Corequisites:  []models.Corequisite{{Subject: "Test", CourseNumber: "102", CourseTag: "TEST102"}},
	}}, {CRN: "2", Details: models.Details{Links: [][]string{{"1"}}, Prerequisites: []models.Prerequisite{}}}}))
	if refs := needing(hourAgo); len(refs) != 0 {
		t.Fatalf("details were just saved, got %+v", refs)
	}
	if n := count(`SELECT count(*) FROM schedule.section WHERE term = 'TEST10' AND crn = '2' AND restrictions IS NULL AND prerequisites = '[]'`); n != 1 {
		t.Fatal("rules that could not be read should be unknown, not empty")
	}
	must(store.SaveDetails(ctx, "TEST10", []schedule.SectionDetails{{CRN: "1", Details: models.Details{Links: [][]string{{"2"}}, Prerequisites: []models.Prerequisite{}}}}))
	if n := count(`SELECT count(*) FROM schedule.section WHERE term = 'TEST10' AND crn = '1' AND restrictions->0->>'kind' = 'college' AND corequisites->0->>'course_tag' = 'TEST102'`); n != 1 {
		t.Fatal("a failed check should keep the rules already saved")
	}
	if refs := needing(time.Now().Add(time.Hour)); len(refs) != 2 {
		t.Fatalf("old details should be refreshed, got %+v", refs)
	}

	// Details that could not be read are due a day later instead of a week, and nothing saved is lost.
	const week, day = 7 * 24 * time.Hour, 24 * time.Hour
	must(store.SaveDetails(ctx, "TEST10", []schedule.SectionDetails{{CRN: "1", Backdate: week - day}, {CRN: "2", Backdate: week - day}}))
	if refs := needing(time.Now().Add(-week)); len(refs) != 0 {
		t.Fatalf("failed sections should not be due on the next run, got %+v", refs)
	}
	refs := needing(time.Now().Add(day + time.Hour - week))
	if len(refs) != 2 || refs[0].Incomplete || !refs[1].Incomplete {
		t.Fatalf("both failed sections should be due after a day, and only the second still misses rules, got %+v", refs)
	}
	if n := count(`SELECT count(*) FROM schedule.section WHERE term = 'TEST10' AND crn = '1' AND links = '[["2"]]' AND prerequisites = '[]'
		AND restrictions->0->>'kind' = 'college' AND corequisites->0->>'course_tag' = 'TEST102'`); n != 1 {
		t.Fatal("a failed check should keep every rule already saved")
	}
	must(store.SaveDetails(ctx, "TEST10", []schedule.SectionDetails{{CRN: "1"}, {CRN: "2"}}))

	moving := func() int {
		t.Helper()
		return count(`SELECT count(*) FROM schedule.term WHERE code = 'TEST10' AND seats_moving`)
	}
	must(store.SaveSections(ctx, term, []models.Section{lecture, lab}))
	if moving() != 0 {
		t.Fatal("no seats changed")
	}

	// The lab is cancelled, and the lecture changes and is no longer linked.
	lecture.SeatsAvailable, lecture.Linked = 4, false
	must(store.SaveSections(ctx, term, []models.Section{lecture}))
	if moving() != 1 {
		t.Fatal("seats changed")
	}
	if n, err := store.SectionCount(ctx, "TEST10"); err != nil || n != 1 {
		t.Fatalf("got %d sections, error %v", n, err)
	}
	if n := count(`SELECT count(*) FROM schedule.section WHERE term = 'TEST10' AND seats_available = 4 AND restrictions->0->'values'->0->>'code' = 'LW'`); n != 1 {
		t.Fatal("saving sections should update seats and keep the rules")
	}
	if refs := needing(hourAgo); len(refs) != 1 {
		t.Fatalf("an unlinked section needs its rules again, got %+v", refs)
	}
	if n := count(`SELECT count(*) FROM schedule.section WHERE term = 'TEST20'`); n != 1 {
		t.Fatal("other terms should not change")
	}

	// Several copies on one day leave one row per section, with the last numbers.
	if n := count(`SELECT count(*) FROM schedule.seat_history WHERE term = 'TEST10'`); n != 2 {
		t.Fatalf("got %d rows of seat history, want one for each section", n)
	}
	if n := count(`SELECT count(*) FROM schedule.seat_history WHERE term = 'TEST10' AND crn = '1' AND seats_available = 4 AND enrollment = 0`); n != 1 {
		t.Fatal("the seat history should have the day's last numbers")
	}
	if n := count(`SELECT count(*) FROM schedule.seat_history WHERE term = 'TEST10' AND crn = '2' AND enrollment IS NULL AND seats_available IS NULL`); n != 1 {
		t.Fatal("a cancelled section should have a row without numbers")
	}

	// On later days, only a section that changed gets another row.
	nextDay := func() {
		t.Helper()
		_, err := pool.Exec(ctx, `UPDATE schedule.seat_history SET day = day - 1 WHERE term = 'TEST10'`)
		must(err)
	}
	nextDay()
	must(store.SaveSections(ctx, term, []models.Section{lecture}))
	if n := count(`SELECT count(*) FROM schedule.seat_history WHERE term = 'TEST10'`); n != 2 {
		t.Fatalf("got %d rows of seat history, but nothing changed", n)
	}
	lecture.SeatsAvailable, lecture.Enrollment = 3, 1
	must(store.SaveSections(ctx, term, []models.Section{lecture, lab}))
	if n := count(`SELECT count(*) FROM schedule.seat_history WHERE term = 'TEST10' AND crn = '1'`); n != 2 {
		t.Fatalf("got %d rows of seat history for a section that changed on the second day", n)
	}
	if n := count(`SELECT count(*) FROM schedule.seat_history WHERE term = 'TEST10' AND crn = '2' AND enrollment = 0`); n != 1 {
		t.Fatal("a section that came back should have numbers again")
	}

	_, err = pool.Exec(ctx, `DELETE FROM professor.professor WHERE email = $1`, professor)
	must(err)
	if n := count(`SELECT count(*) FROM schedule.section_instructor WHERE term = 'TEST10' AND professor_email IS NULL`); n != 2 {
		t.Fatal("deleting a professor should keep the schedule")
	}
}
