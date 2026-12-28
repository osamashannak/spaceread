package database

import (
	"context"
	"errors"
	"os"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	admindb "github.com/osamashannak/uaeu-space/services/internal/admin/database"
	"github.com/osamashannak/uaeu-space/services/pkg/database"
)

// Set TEST_DATABASE_URL to a migrated, disposable database to run this test.
func TestUploads(t *testing.T) {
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
	store, admin := New(db), admindb.New(db)

	exec := func(sql string, args ...any) {
		t.Helper()
		if _, err := pool.Exec(ctx, sql, args...); err != nil {
			t.Fatal(err)
		}
	}
	cleanUp := func() {
		exec(`DELETE FROM moderation.action_log WHERE target_id LIKE '95000_'`)
		exec(`DELETE FROM course.file WHERE course_tag = 'UPTEST'`)
		exec(`DELETE FROM course.course WHERE tag = 'UPTEST'`)
		exec(`DELETE FROM account."user" WHERE id IN (950001, 950002)`)
	}
	cleanUp()
	defer cleanUp()

	const student, other = int64(950001), int64(950002)
	exec(`INSERT INTO account."user" (id, username, primary_email) VALUES
		(950001, 'uploadstest1', '1@uploads.test'), (950002, 'uploadstest2', '2@uploads.test')`)
	exec(`INSERT INTO course.course (tag, name) VALUES ('UPTEST', 'Uploads')`)
	exec(`INSERT INTO course.file (id, blob_name, name, type, size, visible, reviewed, reviewed_at, moderation_reason_code, scan_status, sha256, user_id, course_tag, created_at) VALUES
		(950001, 'b', 'public.pdf',    'application/pdf', 1, true,  true,  '2026-01-01Z', NULL,    'clean',   'same', 950001, 'UPTEST', '2026-01-01Z'),
		(950002, 'b', 'waiting.pdf',   'application/pdf', 1, false, false, NULL,          NULL,    'pending', NULL,   950001, 'UPTEST', '2026-01-02Z'),
		(950003, 'b', 'copy.pdf',      'application/pdf', 1, false, true,  '2026-01-01Z', NULL,    'clean',   'same', 950001, 'UPTEST', '2026-01-03Z'),
		(950004, 'b', 'rejected.pdf',  'application/pdf', 1, false, true,  '2026-01-01Z', 'other', 'clean',   'bad',  950001, 'UPTEST', '2026-01-04Z'),
		(950005, 'b', 'other.pdf',     'application/pdf', 1, true,  true,  '2026-01-01Z', NULL,    'clean',   'else', 950002, 'UPTEST', '2026-01-05Z'),
		(950006, 'b', 'anonymous.pdf', 'application/pdf', 1, true,  true,  '2026-01-01Z', NULL,    'clean',   'anon', NULL,   'UPTEST', '2026-01-06Z')`)

	expect := func(what string, user int64, want string) {
		t.Helper()
		uploads, err := store.GetUploads(ctx, user)
		if err != nil {
			t.Fatal(err)
		}
		var lines []string
		for _, upload := range uploads {
			lines = append(lines, upload.Name+" "+upload.Status)
		}
		if got := strings.Join(lines, ", "); got != want {
			t.Errorf("%s:\n got %s\nwant %s", what, got, want)
		}
	}
	expect("own files", student, "rejected.pdf not_published, copy.pdf duplicate, waiting.pdf in_review, public.pdf public")
	expect("someone else's files", other, "other.pdf public")

	for _, id := range []int64{950005, 950006, 950099} {
		if err := store.DeleteUpload(ctx, id, student); !errors.Is(err, ErrFileNotFound) {
			t.Errorf("deleting file %d of someone else: %v", id, err)
		}
	}
	expect("after a stranger tried to delete it", other, "other.pdf public")

	// A public file with an open report, and one that was never scanned or reviewed.
	exec(`INSERT INTO course.file_report (file_id, reason) VALUES (950001, 'other')`)
	for _, id := range []int64{950001, 950002} {
		if err := store.DeleteUpload(ctx, id, student); err != nil {
			t.Fatal(err)
		}
		if err := store.DeleteUpload(ctx, id, student); !errors.Is(err, ErrFileNotFound) {
			t.Errorf("deleting file %d twice: %v", id, err)
		}
	}
	expect("after deleting", student, "rejected.pdf not_published, copy.pdf not_published")
	_, files, err := store.GetCourseWithFiles(ctx, "UPTEST")
	if err != nil {
		t.Fatal(err)
	}
	for _, file := range files {
		if file.ID == 950001 {
			t.Error("the course still shows a deleted file")
		}
	}
	if file, err := store.GetCourseFileForPreview(ctx, "950001"); err != nil || file != nil {
		t.Errorf("a deleted file can still be opened: %+v, %v", file, err)
	}

	// Moderators see that it's deleted, have nothing to do, and can't publish it again.
	queue, err := admin.ListCourseFiles(ctx, admindb.ListCourseFileOptions{NeedsAttention: true, CourseTag: "UPTEST", Limit: 10})
	if err != nil || len(queue) != 0 {
		t.Errorf("deleted files need attention: %+v, %v", queue, err)
	}
	if file, err := admin.GetCourseFile(ctx, 950001); err != nil || file.DeletedAt == nil {
		t.Errorf("moderators can't see that the file was deleted: %+v, %v", file, err)
	}
	if _, err := admin.SetCourseFileVisibility(ctx, admindb.CourseFileVisibilityDecision{FileID: 950001, Visible: true}); !errors.Is(err, admindb.ErrCourseFileDeleted) {
		t.Errorf("approving a deleted file: %v", err)
	}
	if _, err := admin.ReopenCourseFile(ctx, 950001, true, nil); !errors.Is(err, admindb.ErrCourseFileDeleted) {
		t.Errorf("undoing the decision on a deleted file: %v", err)
	}

	// Undoing a decision on several copies leaves the ones deleted since then alone.
	exec(`UPDATE course.file SET visible = false, reviewed = false, reviewed_at = NULL, moderation_reason_code = NULL, sha256 = 'twins'
		WHERE id IN (950003, 950004)`)
	if _, err := admin.SetCourseFileVisibility(ctx, admindb.CourseFileVisibilityDecision{FileID: 950003, Visible: true, IncludeCopies: true}); err != nil {
		t.Fatal(err)
	}
	if err := store.DeleteUpload(ctx, 950004, student); err != nil {
		t.Fatal(err)
	}
	if _, err := admin.ReopenCourseFile(ctx, 950003, false, nil); err != nil {
		t.Fatal(err)
	}
	var state string
	if err := pool.QueryRow(ctx, `SELECT concat(visible, ' ', reviewed) FROM course.file WHERE id = 950004`).Scan(&state); err != nil || state != "f t" {
		t.Errorf("undo changed a deleted copy: %s, %v", state, err)
	}
	expect("after undo", student, "copy.pdf in_review")
}
