package database

import (
	"context"
	"fmt"
	"os"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	v1 "github.com/osamashannak/uaeu-space/services/internal/api/v1"
	"github.com/osamashannak/uaeu-space/services/pkg/database"
)

// testStore connects the way the API does. Set TEST_DATABASE_URL to a migrated,
// disposable database to run the tests that use it.
func testStore(t *testing.T) (*ProfessorDB, *pgxpool.Pool) {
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
	t.Cleanup(pool.Close)
	return New(&database.DB{Pool: pool}), pool
}

func TestProfessorSummaries(t *testing.T) {
	store, pool := testStore(t)
	ctx := context.Background()

	exec := func(sql string, args ...any) {
		t.Helper()
		if _, err := pool.Exec(ctx, sql, args...); err != nil {
			t.Fatal(err)
		}
	}
	cleanUp := func() {
		exec(`DELETE FROM professor.review WHERE id BETWEEN 970000 AND 970999`)
		exec(`DELETE FROM professor.professor_course_history WHERE course_tag LIKE 'SUMTEST%'`)
		exec(`DELETE FROM professor.professor WHERE email LIKE '%@summary.test'`)
		exec(`DELETE FROM course.course WHERE tag LIKE 'SUMTEST%'`)
		exec(`DELETE FROM account.session WHERE id BETWEEN 970000 AND 970999`)
	}
	cleanUp()
	defer cleanUp()

	exec(`INSERT INTO course.course (tag, name) VALUES ('SUMTEST1', 'First course'), ('SUMTEST2', '')`)
	next := 970000
	professor := func(name string, visible bool, courses ...string) {
		t.Helper()
		exec(`INSERT INTO professor.professor (email, name, college, university, visible) VALUES ($1, $2, 'College', 'Summary University', $3)`,
			name+"@summary.test", name, visible)
		for _, course := range courses {
			exec(`INSERT INTO professor.professor_course_history (email, course_tag) VALUES ($1, $2)`, name+"@summary.test", course)
		}
	}
	// Each review comes from someone else.
	reviews := func(name string, count, score int, age string) {
		t.Helper()
		for range count {
			next++
			exec(`INSERT INTO account.session (id, token, ip_address) VALUES ($1, $2, '192.0.2.1')`, next, fmt.Sprint("summary-test-", next))
			exec(`INSERT INTO professor.review (id, score, positive, content, professor_email, session_id, created_at, visible, sort_index)
				VALUES ($1, $2, true, 'text', $3, $1, NOW() - $4::interval, true, $1)`, next, score, name+"@summary.test", age)
		}
	}

	professor("asked", true, "SUMTEST1", "SUMTEST2")
	reviews("asked", 3, 4, "30 days")
	professor("steady", true, "SUMTEST1")
	reviews("steady", 40, 5, "60 days")
	reviews("steady", 10, 4, "60 days")
	professor("perfect", true, "SUMTEST2")
	reviews("perfect", 3, 5, "1 day")
	professor("harsh", true, "SUMTEST1")
	reviews("harsh", 6, 1, "1 day")
	professor("few", true, "SUMTEST1")
	reviews("few", 2, 5, "1 day")
	professor("old", true, "SUMTEST1")
	reviews("old", 9, 5, "3 years")
	professor("hidden", false, "SUMTEST1")
	reviews("hidden", 9, 5, "1 day")
	professor("removed", true, "SUMTEST1")
	reviews("removed", 9, 5, "1 day")
	exec(`UPDATE professor.review SET visible = false WHERE professor_email = 'removed@summary.test' AND id % 2 = 0`)
	exec(`UPDATE professor.review SET deleted_at = NOW() WHERE professor_email = 'removed@summary.test' AND id % 2 = 1`)

	check := func(what string, got []v1.ProfessorSummary, err error, want string) {
		t.Helper()
		if err != nil {
			t.Fatalf("%s: %v", what, err)
		}
		lines := make([]string, len(got))
		for i, p := range got {
			lines[i] = strings.TrimSpace(fmt.Sprintf("%s %.1f %d %s", p.Name, p.Score, p.ReviewsCount, p.CourseName))
		}
		if list := strings.Join(lines, ", "); list != want {
			t.Errorf("%s:\n got %s\nwant %s", what, list, want)
		}
	}

	got, err := store.GetPopularProfessors(ctx, "Summary University")
	check("popular", got, err, "perfect 5.0 3, steady 4.8 50, asked 4.0 3")
	exec(`UPDATE professor.professor SET college = 'College of Law' WHERE email = 'perfect@summary.test'`)
	got, err = store.GetCollegeProfessors(ctx, "Summary University")
	check("colleges", got, err, "steady 4.8 50, asked 4.0 3, perfect 5.0 3")
	if len(got) == 3 && got[2].College != "Law" {
		t.Errorf("college: got %q, want Law", got[2].College)
	}
	got, err = store.GetCourseProfessors(ctx, "SUMTEST1")
	check("teaching", got, err, "steady 4.8 50, asked 4.0 3, harsh 1.0 6")
	got, err = store.GetAlternativeProfessors(ctx, "asked@summary.test")
	check("alternatives", got, err, "steady 4.8 50 First course, perfect 5.0 3 SUMTEST2, harsh 1.0 6 First course")
	got, err = store.GetAlternativeProfessors(ctx, "nobody@summary.test")
	check("unknown professor", got, err, "")
	got, err = store.GetPopularProfessors(ctx, "' OR true --")
	check("unknown university", got, err, "")
}
