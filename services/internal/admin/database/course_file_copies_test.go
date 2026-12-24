package database

import (
	"context"
	"fmt"
	"os"
	"testing"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/osamashannak/uaeu-space/services/internal/coursescan"
	scandb "github.com/osamashannak/uaeu-space/services/internal/coursescan/database"
	"github.com/osamashannak/uaeu-space/services/pkg/database"
)

// Set TEST_DATABASE_URL to a migrated, disposable database to run this test.
func TestIdenticalCopiesShareADecision(t *testing.T) {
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
	admin, scans := New(db), scandb.New(db)

	exec := func(sql string, args ...any) {
		t.Helper()
		if _, err := pool.Exec(ctx, sql, args...); err != nil {
			t.Fatal(err)
		}
	}
	reset := func() {
		exec(`DELETE FROM moderation.action_log WHERE target_id LIKE '97000_'`)
		exec(`DELETE FROM course.file WHERE course_tag IN ('COPYTEST', 'COPYOTHER')`)
	}
	reset()
	exec(`DELETE FROM course.course WHERE tag IN ('COPYTEST', 'COPYOTHER')`)
	exec(`INSERT INTO course.course (tag, name) VALUES ('COPYTEST', 'Copies'), ('COPYOTHER', 'Copies elsewhere')`)
	defer func() {
		reset()
		exec(`DELETE FROM course.course WHERE tag IN ('COPYTEST', 'COPYOTHER')`)
	}()

	// Files are numbered from 1. All have the same contents except the "other" ones.
	type file struct {
		visible, reviewed bool
		status            string
		course, hash      string
	}
	waiting := file{status: "clean"}
	set := func(files ...file) {
		t.Helper()
		reset()
		for i, f := range files {
			if f.course == "" {
				f.course = "COPYTEST"
			}
			if f.hash == "" {
				f.hash = "copy-test"
			}
			exec(`INSERT INTO course.file (id, blob_name, name, type, size, visible, reviewed, reviewed_at, scan_status, sha256, course_tag, moderation_note)
				VALUES ($1, $2, 'notes.pdf', 'application/pdf', 1, $3, $4, CASE WHEN $4 THEN '2026-01-02T03:04:05.678901Z'::timestamptz END, $5, $6, $7, 'old note')`,
				970001+i, fmt.Sprint("copy-", i), f.visible, f.reviewed, f.status, f.hash, f.course)
		}
	}
	// state describes each file as public/hidden and done/waiting, such as "P. h?".
	state := func() string {
		t.Helper()
		var text string
		if err := pool.QueryRow(ctx, `
			SELECT string_agg(CASE WHEN visible THEN 'P' ELSE 'h' END || CASE WHEN reviewed THEN '.' ELSE '?' END, ' ' ORDER BY id)
			FROM course.file WHERE id BETWEEN 970001 AND 970009`).Scan(&text); err != nil {
			t.Fatal(err)
		}
		return text
	}
	expect := func(what, want string) {
		t.Helper()
		if got := state(); got != want {
			t.Fatalf("%s: got %q, want %q", what, got, want)
		}
	}
	decide := func(id int64, visible, copies bool) string {
		t.Helper()
		result, err := admin.SetCourseFileVisibility(ctx, CourseFileVisibilityDecision{FileID: 970000 + id, Visible: visible, IncludeCopies: copies})
		if err != nil {
			t.Fatal(err)
		}
		return result.Action
	}
	undo := func(id int64, visible bool) {
		t.Helper()
		if _, err := admin.ReopenCourseFile(ctx, 970000+id, visible, nil); err != nil {
			t.Fatal(err)
		}
	}

	pending := file{status: "pending"}
	group := []file{waiting, waiting, pending, {status: "clean", course: "COPYOTHER"}, {status: "clean", hash: "different"}}
	set(group...)
	summary, err := admin.GetCourseFile(ctx, 970001)
	if err != nil || summary.Scan.CopyCount != 2 || summary.Scan.PublicCopyCount != 0 || summary.Scan.DuplicateCount != 3 {
		t.Fatalf("scan = %+v, err = %v", summary.Scan, err)
	}
	if action := decide(1, true, true); action != "approve" {
		t.Fatalf("action = %s", action)
	}
	expect("approve publishes one copy and leaves other courses and contents alone", "P. h. h. h? h?")
	undo(1, false)
	expect("undo approve", "h? h? h? h? h?")
	decide(1, false, true)
	expect("reject covers waiting copies", "h. h. h. h? h?")
	undo(1, false)
	expect("undo reject", "h? h? h? h? h?")
	decide(1, true, false)
	expect("the full queue decides one file", "P. h? h? h? h?")

	// A copy that is already public stays the public one.
	public, approved := file{visible: true, status: "clean"}, file{visible: true, reviewed: true, status: "clean"}
	set(waiting, public, waiting)
	if action := decide(1, true, true); action != "mark_duplicate" {
		t.Fatalf("action = %s", action)
	}
	expect("approve keeps the public copy", "h. P. h.")
	undo(1, false)
	expect("undo restores the public copy's review", "h? P? h?")

	// Only one of several public copies stays public: the most downloaded one.
	set(public, public, waiting)
	decide(1, true, true)
	expect("approve keeps one public copy", "P. h. h.")
	undo(1, true)
	expect("undo republishes the other copy", "P? P? h?")
	exec(`UPDATE course.file SET download_count = 5 WHERE id = 970002`)
	if action := decide(1, true, true); action != "mark_duplicate" {
		t.Fatalf("action = %s", action)
	}
	expect("approve keeps the most downloaded copy", "h. P. h.")
	undo(1, true)
	expect("undo republishes the reviewed copy", "P? P? h?")

	// That includes copies that were approved separately before.
	set(waiting, approved, approved)
	decide(1, true, true)
	expect("approve hides an extra approved copy", "h. P. h.")
	kept, err := admin.GetCourseFile(ctx, 970002)
	if err != nil || len(kept.ActionHistory) != 0 {
		t.Fatalf("the approved copy should not be decided again: %+v, %v", kept.ActionHistory, err)
	}
	undo(1, false)
	expect("undo republishes the extra approved copy", "h? P. P.")

	// Rejecting takes approved copies down too, and undo restores them exactly.
	set(waiting, approved)
	exec(`INSERT INTO course.file_report (file_id, reason) VALUES (970002, 'copyright')`)
	decide(1, false, true)
	expect("reject takes down public copies", "h. h.")
	undo(1, false)
	expect("undo republishes them", "h? P.")
	var restored bool
	if err := pool.QueryRow(ctx, `
		SELECT f.reviewed_at = '2026-01-02T03:04:05.678901Z' AND f.moderation_note = 'old note' AND r.resolved_at IS NULL
		FROM course.file f JOIN course.file_report r ON r.file_id = f.id WHERE f.id = 970002`).Scan(&restored); err != nil || !restored {
		t.Fatalf("review details or report were not restored: %v, %v", restored, err)
	}

	// Undo leaves alone a copy that was decided again afterwards.
	set(waiting, waiting)
	decide(1, true, true)
	decide(2, true, false)
	undo(1, false)
	expect("undo after a later decision", "h? P.")

	// The scanner marks a new copy of an approved file, but not of an unapproved one.
	scan := func(id int64) {
		t.Helper()
		if err := scans.SaveResult(ctx, 970000+id, coursescan.Result{Status: coursescan.StatusClean}); err != nil {
			t.Fatal(err)
		}
	}
	set(approved, pending, file{status: "pending", course: "COPYOTHER"}, file{status: "pending", hash: "different"})
	scan(2)
	scan(3)
	scan(4)
	expect("scanner marks the copy", "P. h. h? h?")
	marked, err := admin.GetCourseFile(ctx, 970002)
	if err != nil || len(marked.ActionHistory) != 1 || marked.ActionHistory[0].Action != "mark_duplicate" {
		t.Fatalf("history = %+v, err = %v", marked.ActionHistory, err)
	}
	set(approved, file{visible: true, status: "pending"})
	scan(2)
	expect("scanner hides a public copy", "P. h.")
	set(public, pending)
	scan(2)
	expect("no approved copy yet", "P? h?")

	// A new copy of a rejected file is rejected for the same reason.
	rejected := file{reviewed: true, status: "clean"}
	reject := func(id int64) {
		t.Helper()
		exec(`UPDATE course.file SET moderation_reason_code = 'spam' WHERE id = $1`, 970000+id)
	}
	set(rejected, pending, file{status: "pending", course: "COPYOTHER"}, file{status: "pending", hash: "different"})
	reject(1)
	scan(2)
	scan(3)
	scan(4)
	expect("scanner rejects the copy of a rejected file", "h. h. h? h?")
	repeated, err := admin.GetCourseFile(ctx, 970002)
	if err != nil || repeated.ModerationReasonCode == nil || *repeated.ModerationReasonCode != "spam" ||
		len(repeated.ActionHistory) != 1 || repeated.ActionHistory[0].Action != "reject" || *repeated.ActionHistory[0].ReasonCode != "spam" {
		t.Fatalf("rejected copy = %+v, err = %v", repeated, err)
	}
	undo(2, false)
	expect("an automatic rejection can be undone", "h. h? h? h?")

	set(rejected, pending)
	scan(2)
	expect("a hidden duplicate has no reason and is not a rejection", "h. h?")
	set(rejected, approved, pending)
	reject(1)
	scan(3)
	expect("a public copy counts more than a rejected one", "h. P. h.")
	set(rejected, file{visible: true, status: "pending"})
	reject(1)
	scan(2)
	expect("a public file is never rejected automatically", "h. P?")

	// Copies that were approved before they were scanned.
	unscanned := file{visible: true, reviewed: true, status: "pending"}
	set(approved, unscanned, unscanned)
	exec(`UPDATE course.file SET download_count = 5 WHERE id = 970002`)
	scan(2)
	expect("scanner keeps the most downloaded copy and waits for the rest", "h. P. P.")
	scan(3)
	expect("scanner hides the next copy", "h. P. h.")
	var datesKept bool
	if err := pool.QueryRow(ctx, `
		SELECT bool_and(reviewed_at = '2026-01-02T03:04:05.678901Z') FROM course.file WHERE id BETWEEN 970001 AND 970003`).Scan(&datesKept); err != nil || !datesKept {
		t.Fatalf("review dates changed: %v, %v", datesKept, err)
	}
	set(approved, file{visible: true, reviewed: true, status: "pending", course: "COPYOTHER"}, file{visible: true, reviewed: true, status: "pending", hash: "different"})
	scan(2)
	scan(3)
	expect("other courses and contents stay public", "P. P. P.")
}
