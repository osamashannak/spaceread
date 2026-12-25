package database

import (
	"context"
	"os"
	"testing"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/osamashannak/uaeu-space/services/pkg/database"
)

// Set TEST_DATABASE_URL to a migrated, disposable database to run this test.
func TestCourseWithFiles(t *testing.T) {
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

	exec := func(sql string) {
		t.Helper()
		if _, err := pool.Exec(ctx, sql); err != nil {
			t.Fatal(err)
		}
	}
	cleanUp := func() {
		exec(`DELETE FROM course.file WHERE course_tag LIKE 'VIEWTEST%'`)
		exec(`DELETE FROM course.course WHERE tag LIKE 'VIEWTEST%'`)
	}
	cleanUp()
	defer cleanUp()

	exec(`INSERT INTO course.course (tag, name) VALUES ('VIEWTEST1', 'One'), ('VIEWTEST2', 'Two')`)
	exec(`INSERT INTO course.file (id, blob_name, name, type, size, visible, course_tag, created_at) VALUES
		(961001, 'b', 'old.pdf', 'application/pdf', 1, true, 'VIEWTEST1', NOW() - INTERVAL '1 day'),
		(961002, 'b', 'new.pdf', 'application/pdf', 1, true, 'VIEWTEST1', NOW()),
		(961003, 'b', 'hidden.pdf', 'application/pdf', 1, false, 'VIEWTEST1', NOW())`)

	course, files, err := store.GetCourseWithFiles(ctx, "viewtest1")
	if err != nil || course == nil || course.Tag != "VIEWTEST1" || course.Name != "One" {
		t.Fatalf("course = %v, %v", course, err)
	}
	if len(files) != 2 || files[0].Name != "new.pdf" || files[1].Name != "old.pdf" {
		t.Errorf("files = %v, want the two visible ones, newest first", files)
	}

	course, files, err = store.GetCourseWithFiles(ctx, "VIEWTEST2")
	if err != nil || course == nil || files == nil || len(files) != 0 {
		t.Errorf("without files = %v, %v, %v, want an empty list", course, files, err)
	}
	if course, err := store.GetCourse(ctx, "viewtest2"); err != nil || course == nil || course.Name != "Two" {
		t.Errorf("course = %v, %v", course, err)
	}

	course, _, err = store.GetCourseWithFiles(ctx, "VIEWTEST3")
	if err != nil || course != nil {
		t.Errorf("missing course = %v, %v, want nothing", course, err)
	}

	for tag, want := range map[string]int{"VIEWTEST1": 1, "VIEWTEST2": 2} {
		var views int
		if err := pool.QueryRow(ctx, `SELECT views FROM course.course WHERE tag = $1`, tag).Scan(&views); err != nil || views != want {
			t.Errorf("%s has %d views, want %d (%v)", tag, views, want, err)
		}
	}
}
