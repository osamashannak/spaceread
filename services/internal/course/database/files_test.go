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

// Set TEST_DATABASE_URL to a migrated, disposable database to run this test.
func TestCourseFileCounts(t *testing.T) {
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
	store := New(&database.DB{Pool: pool})

	exec := func(sql string, args ...any) {
		t.Helper()
		if _, err := pool.Exec(ctx, sql, args...); err != nil {
			t.Fatal(err)
		}
	}
	cleanUp := func() {
		exec(`DELETE FROM analytics.daily_count WHERE target LIKE '9600__'`)
		exec(`DELETE FROM course.file WHERE course_tag LIKE 'CNTTEST%'`)
		exec(`DELETE FROM course.course WHERE tag LIKE 'CNTTEST%'`)
	}
	cleanUp()
	defer cleanUp()

	next := 960000
	file := func(course string, visible bool) int {
		t.Helper()
		next++
		exec(`INSERT INTO course.file (id, blob_name, name, type, size, visible, course_tag) VALUES ($1, 'b', 'f.pdf', 'application/pdf', 1, $2, $3)`,
			next, visible, course)
		return next
	}
	downloads := func(file, count, daysAgo int) {
		t.Helper()
		exec(`INSERT INTO analytics.daily_count (day, kind, target, count)
			VALUES ((NOW() AT TIME ZONE 'Asia/Dubai')::date - $1::int, 'file_download', $2, $3)`, daysAgo, fmt.Sprint(file), count)
	}

	exec(`INSERT INTO course.course (tag, name) VALUES ('CNTTEST1', 'One'), ('CNTTEST2', 'Two'), ('CNTTEST3', 'Three'), ('CNTTEST4', 'Four')`)
	downloads(file("CNTTEST1", true), 2, 0)
	file("CNTTEST1", true)
	hidden := file("CNTTEST1", false)
	downloads(hidden, 900, 0)
	two := file("CNTTEST2", true)
	downloads(two, 3, 6)
	downloads(two, 4, 0)
	downloads(file("CNTTEST3", true), 500, 7)
	file("CNTTEST4", false)

	check := func(what string, got []v1.CourseFileCount, err error, want string) {
		t.Helper()
		if err != nil {
			t.Fatalf("%s: %v", what, err)
		}
		var lines []string
		for _, c := range got {
			if strings.HasPrefix(c.Tag, "CNTTEST") {
				lines = append(lines, fmt.Sprintf("%s %s %d", c.Tag, c.Name, c.Files))
			}
		}
		if list := strings.Join(lines, ", "); list != want {
			t.Errorf("%s:\n got %s\nwant %s", what, list, want)
		}
	}

	got, err := store.GetCoursesWithFiles(ctx)
	check("with files", got, err, "CNTTEST1 One 2, CNTTEST2 Two 1, CNTTEST3 Three 1")
	got, err = store.GetMostDownloadedCourses(ctx)
	check("most downloaded", got, err, "CNTTEST2 Two 1, CNTTEST1 One 2")
}
