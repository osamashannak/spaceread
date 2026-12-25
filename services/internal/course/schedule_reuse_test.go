package course

import (
	"context"
	"encoding/json"
	"net/http/httptest"
	"os"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	v1 "github.com/osamashannak/uaeu-space/services/internal/api/v1"
	coursedb "github.com/osamashannak/uaeu-space/services/internal/course/database"
	"github.com/osamashannak/uaeu-space/services/pkg/cache"
	"github.com/osamashannak/uaeu-space/services/pkg/database"
)

// Set TEST_DATABASE_URL to a migrated, disposable database to run this test.
func TestScheduleIsLoadedAgainOnlyAfterItChanged(t *testing.T) {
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

	const term = "999820"
	exec := func(sql string) {
		t.Helper()
		if _, err := pool.Exec(ctx, sql, term); err != nil {
			t.Fatal(err)
		}
	}
	exec(`DELETE FROM schedule.term WHERE code = $1`)
	defer exec(`DELETE FROM schedule.term WHERE code = $1`)
	exec(`INSERT INTO schedule.term (code, name, synced_at) VALUES ($1, 'Test term', now())`)
	exec(`INSERT INTO schedule.section (term, crn, course_tag, subject, course_number, title, sequence, campus, schedule_type,
			part_of_term, credit_hours, seats_available, max_enrollment, enrollment, attributes, meetings, linked) VALUES
		($1, '1', 'TEST101', 'TEST', '101', 'Before', '01', 'Male_Campus', 'Lecture', '1', 3, 5, 9, 4, '{}', '[]', false)`)

	server := &Server{
		db: coursedb.New(&database.DB{Pool: pool}),
		// Nothing stays in this one, as if five minutes passed between requests.
		catalogs:  cache.New[v1.ScheduleCatalogResponse](-time.Second),
		schedules: cache.New[loadedSchedule](time.Hour),
	}
	title := func() string {
		t.Helper()
		recorder := httptest.NewRecorder()
		server.GetScheduleCatalog().ServeHTTP(recorder, httptest.NewRequest("GET", "/schedule/courses?term="+term, nil))
		var response v1.ScheduleCatalogResponse
		if err := json.Unmarshal(recorder.Body.Bytes(), &response); err != nil || len(response.Courses) != 1 || response.UpdatedAt == "" {
			t.Fatalf("status %d: %s (%v)", recorder.Code, recorder.Body, err)
		}
		return response.Courses[0].Title
	}

	if got := title(); got != "Before" {
		t.Errorf("first request: %q", got)
	}
	// A sync never changes a section without a new time, so this shows the saved copy is used.
	exec(`UPDATE schedule.section SET title = 'Reused' WHERE term = $1`)
	if got := title(); got != "Before" {
		t.Errorf("without a new version: %q, want the copy", got)
	}
	exec(`UPDATE schedule.section SET title = 'New rules', details_checked_at = now() WHERE term = $1`)
	if got := title(); got != "New rules" {
		t.Errorf("after new details: %q", got)
	}
	exec(`UPDATE schedule.section SET title = 'New seats' WHERE term = $1`)
	exec(`UPDATE schedule.term SET synced_at = now() WHERE code = $1`)
	if got := title(); got != "New seats" {
		t.Errorf("after a new sync: %q", got)
	}
}
