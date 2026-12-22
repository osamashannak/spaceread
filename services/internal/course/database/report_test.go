package database

import (
	"context"
	"errors"
	"fmt"
	"os"
	"testing"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	admindb "github.com/osamashannak/uaeu-space/services/internal/admin/database"
	"github.com/osamashannak/uaeu-space/services/internal/filedigest"
	"github.com/osamashannak/uaeu-space/services/pkg/database"
)

// Set TEST_DATABASE_URL to a migrated, disposable database to run this test.
func TestFileReports(t *testing.T) {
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
	db := &database.DB{Pool: pool}
	store, admin := &CourseDB{Db: db}, admindb.New(db)

	const fileID = int64(980001)
	exec := func(sql string, args ...any) {
		t.Helper()
		if _, err := pool.Exec(ctx, sql, args...); err != nil {
			t.Fatal(err)
		}
	}
	cleanUp := func() {
		exec(`DELETE FROM moderation.action_log WHERE target_id = '980001'`)
		exec(`DELETE FROM course.file WHERE course_tag = 'REPTEST'`)
		exec(`DELETE FROM course.course WHERE tag = 'REPTEST'`)
		exec(`DELETE FROM account.session WHERE id BETWEEN 980000 AND 980099`)
	}
	cleanUp()
	defer cleanUp()
	exec(`INSERT INTO course.course (tag, name) VALUES ('REPTEST', 'Report test')`)
	exec(`INSERT INTO course.file (id, blob_name, name, type, size, visible, reviewed, scan_status, course_tag)
		VALUES (980001, 'r', 'r.pdf', 'application/pdf', 1, true, true, 'clean', 'REPTEST')`)
	// Sessions 1 and 2 share an address.
	for i, address := range []string{"192.0.2.1", "192.0.2.1", "192.0.2.2", "192.0.2.3"} {
		exec(`INSERT INTO account.session (id, token, ip_address) VALUES ($1, $2, $3::inet)`, 980001+i, fmt.Sprint("report-test-", i), address)
	}
	report := func(session int64) {
		t.Helper()
		if err := store.InsertFileReport(ctx, FileReport{FileID: fileID, Reason: "exam_leak", Details: "Final exam", SessionID: session}); err != nil {
			t.Fatal(err)
		}
	}
	get := func() (visible bool, open int) {
		t.Helper()
		file, err := admin.GetCourseFile(ctx, fileID)
		if err != nil {
			t.Fatal(err)
		}
		return file.Visible, len(file.OpenReports)
	}

	report(980001)
	report(980001) // Reporting twice counts once.
	report(980002)
	report(980003)
	if visible, open := get(); !visible || open != 3 {
		t.Fatalf("two addresses: visible = %v, open = %d", visible, open)
	}
	queue, err := admin.ListCourseFiles(ctx, admindb.ListCourseFileOptions{NeedsAttention: true, CourseTag: "REPTEST"})
	if err != nil || len(queue) != 1 {
		t.Fatalf("a reported file should need attention: %+v, %v", queue, err)
	}
	counts, err := filedigest.Load(ctx, db)
	if err != nil || counts.Reported < 1 {
		t.Fatalf("digest counts = %+v, err = %v", counts, err)
	}

	report(980004)
	if visible, _ := get(); visible {
		t.Fatal("three addresses should hide the file")
	}
	if err := store.InsertFileReport(ctx, FileReport{FileID: fileID, Reason: "other", SessionID: 980004}); !errors.Is(err, ErrFileNotFound) {
		t.Fatalf("reporting a hidden file: %v", err)
	}

	// Approving answers the reports; undo brings them back.
	if _, err := admin.SetCourseFileVisibility(ctx, admindb.CourseFileVisibilityDecision{FileID: fileID, Visible: true}); err != nil {
		t.Fatal(err)
	}
	if visible, open := get(); !visible || open != 0 {
		t.Fatalf("after approval: visible = %v, open = %d", visible, open)
	}
	if _, err := admin.ReopenCourseFile(ctx, fileID, false, nil); err != nil {
		t.Fatal(err)
	}
	if visible, open := get(); visible || open != 4 {
		t.Fatalf("after undo: visible = %v, open = %d", visible, open)
	}

	exec(`UPDATE course.file SET visible = true WHERE id = 980001`)
	exec(`INSERT INTO course.file_report (file_id, reason, session_id, resolved_at)
		SELECT 980001, 'other', 980001, now() FROM generate_series(1, 30)`)
	if err := store.InsertFileReport(ctx, FileReport{FileID: fileID, Reason: "other", SessionID: 980002}); !errors.Is(err, ErrTooManyReports) {
		t.Fatalf("over the daily limit: %v", err)
	}
}
