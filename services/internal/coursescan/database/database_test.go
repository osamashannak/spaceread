package database

import (
	"context"
	"os"
	"testing"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	admindb "github.com/osamashannak/uaeu-space/services/internal/admin/database"
	"github.com/osamashannak/uaeu-space/services/internal/coursescan"
	"github.com/osamashannak/uaeu-space/services/pkg/database"
	"github.com/osamashannak/uaeu-space/services/pkg/virustotal"
)

// Set TEST_DATABASE_URL to a migrated, disposable database to run this test.
func TestScanResultsControlApproval(t *testing.T) {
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
	db := &database.DB{Pool: pool}
	store, admin := New(db), admindb.New(db)

	const first, second, public = int64(990001), int64(990002), int64(990003)
	cleanUp := func() {
		_, _ = pool.Exec(ctx, `DELETE FROM moderation.action_log WHERE target_id IN ('990001', '990002', '990003')`)
		_, _ = pool.Exec(ctx, `DELETE FROM course.file WHERE course_tag = 'SCANTEST'`)
		_, _ = pool.Exec(ctx, `DELETE FROM course.course WHERE tag = 'SCANTEST'`)
	}
	cleanUp()
	defer cleanUp()
	if _, err := pool.Exec(ctx, `INSERT INTO course.course (tag, name) VALUES ('SCANTEST', 'Scan test')`); err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(ctx, `
		INSERT INTO course.file (id, blob_name, name, type, size, visible, reviewed, course_tag)
		VALUES (990001, 'a', 'a.pdf', 'application/pdf', 1, false, false, 'SCANTEST'),
			(990002, 'b', 'b.pdf', 'application/pdf', 1, false, false, 'SCANTEST'),
			(990003, 'c', 'c.pdf', 'application/pdf', 1, true, true, 'SCANTEST')`); err != nil {
		t.Fatal(err)
	}
	// Its uploader deleted this one before it was scanned.
	if _, err := pool.Exec(ctx, `
		INSERT INTO course.file (id, blob_name, name, type, size, visible, reviewed, course_tag, deleted_at)
		VALUES (990004, 'd', 'd.pdf', 'application/pdf', 1, false, true, 'SCANTEST', now())`); err != nil {
		t.Fatal(err)
	}
	must := func(err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}
	approve := func(id int64) error {
		_, err := admin.SetCourseFileVisibility(ctx, admindb.CourseFileVisibilityDecision{FileID: id, Visible: true})
		return err
	}

	files, err := store.UnscannedFiles(ctx)
	must(err)
	if len(files) != 3 || files[2].ID != public {
		t.Fatalf("the review queue should be scanned before public files, got %+v", files)
	}
	_, err = pool.Exec(ctx, `INSERT INTO course.file_report (file_id, reason) VALUES ($1, 'harmful')`, public)
	must(err)
	files, err = store.UnscannedFiles(ctx)
	must(err)
	if len(files) != 3 || files[0].ID != public {
		t.Fatalf("reported files should be scanned first, got %+v", files)
	}
	_, err = pool.Exec(ctx, `DELETE FROM course.file_report WHERE file_id = $1`, public)
	must(err)
	if err := approve(first); err != admindb.ErrCourseFileNotClean {
		t.Fatalf("approving an unscanned file: %v", err)
	}

	// Two identical uploads: the second reuses the running analysis, then the result.
	must(store.SaveHash(ctx, first, "hash"))
	must(store.SaveHash(ctx, second, "hash"))
	must(store.SaveAnalysis(ctx, first, "analysis", coursescan.Report{Scanner: "test"}))
	found, err := store.FindCopy(ctx, second, "hash")
	must(err)
	if found == nil || found.AnalysisID != "analysis" || found.VirusTotal != nil {
		t.Fatalf("copy = %+v", found)
	}
	awaiting, err := store.AwaitingAnalysis(ctx)
	must(err)
	if len(awaiting) != 1 || awaiting[0].Report.Scanner != "test" {
		t.Fatalf("awaiting = %+v", awaiting)
	}
	stats := &virustotal.Stats{Undetected: 60}
	must(store.SaveResult(ctx, first, coursescan.Result{Status: coursescan.StatusClean, VirusTotal: stats}))
	found, err = store.FindCopy(ctx, second, "hash")
	must(err)
	if found == nil || found.VirusTotal == nil || found.VirusTotal.Undetected != 60 {
		t.Fatalf("copy = %+v", found)
	}
	must(approve(first))

	file, err := admin.GetCourseFile(ctx, first)
	must(err)
	if !file.Visible || file.Scan.Status != "clean" || file.Scan.DuplicateCount != 1 || file.Scan.Findings == nil {
		t.Fatalf("file = %+v", file)
	}

	// Undo returns the file to the queue with its earlier visibility.
	file, err = admin.ReopenCourseFile(ctx, first, false, nil)
	must(err)
	if file.Visible || file.Reviewed || file.ReviewedAt != nil {
		t.Fatalf("reopened = %+v", file)
	}
	must(approve(first))

	// Suspicious files can't be approved, but can still be rejected.
	must(store.SaveResult(ctx, second, coursescan.Result{Status: coursescan.StatusSuspicious, Report: coursescan.Report{
		Findings: []coursescan.Finding{{Code: "macros", Message: "Macros", Severity: coursescan.SeveritySuspicious}},
	}}))
	if err := approve(second); err != admindb.ErrCourseFileNotClean {
		t.Fatalf("approving a suspicious file: %v", err)
	}
	if _, err := admin.ReopenCourseFile(ctx, second, true, nil); err != admindb.ErrCourseFileNotClean {
		t.Fatalf("reopening a suspicious file as public: %v", err)
	}
	listed, err := admin.ListCourseFiles(ctx, admindb.ListCourseFileOptions{ScanStatus: "suspicious", CourseTag: "SCANTEST"})
	must(err)
	if len(listed) != 1 || len(listed[0].Scan.Findings) != 1 {
		t.Fatalf("listed = %+v", listed)
	}
	_, err = admin.SetCourseFileVisibility(ctx, admindb.CourseFileVisibilityDecision{FileID: second, Visible: false})
	must(err)

	// Malware in a public file takes it down and returns it to the queue.
	must(store.SaveResult(ctx, public, coursescan.Result{Status: coursescan.StatusMalicious}))
	file, err = admin.GetCourseFile(ctx, public)
	must(err)
	if file.Visible || file.Reviewed || len(file.ActionHistory) != 1 || file.ActionHistory[0].Action != "hide" {
		t.Fatalf("public malware = %+v", file)
	}

	// A rescan starts over, and repeated failures end in an error.
	file, err = admin.RescanCourseFile(ctx, first)
	must(err)
	if file.Scan.Status != "pending" || !file.Visible {
		t.Fatalf("rescanned = %+v", file)
	}
	must(store.SaveFailure(ctx, first, "unavailable", 2))
	file, err = admin.GetCourseFile(ctx, first)
	must(err)
	if file.Scan.Status != "pending" || file.Scan.Error != "unavailable" {
		t.Fatalf("after one failure = %+v", file.Scan)
	}
	must(store.SaveFailure(ctx, first, "unavailable", 2))
	file, err = admin.GetCourseFile(ctx, first)
	must(err)
	if file.Scan.Status != "error" {
		t.Fatalf("after two failures = %+v", file.Scan)
	}
}
