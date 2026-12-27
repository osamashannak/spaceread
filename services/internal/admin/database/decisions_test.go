package database

import (
	"context"
	"errors"
	"os"
	"reflect"
	"slices"
	"sync"
	"testing"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/osamashannak/uaeu-space/services/pkg/database"
)

// testDB connects the way the services do. Set TEST_DATABASE_URL to a migrated,
// disposable database to run the tests that need it.
func testDB(t *testing.T) *database.DB {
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
	return &database.DB{Pool: pool}
}

// testProfessors adds two professors with a review each, and removes them after the test.
func testProfessors(t *testing.T, db *database.DB) (exec func(sql string)) {
	t.Helper()
	exec = func(sql string) {
		t.Helper()
		if _, err := db.Pool.Exec(context.Background(), sql); err != nil {
			t.Fatal(err)
		}
	}
	clean := func() {
		exec(`DELETE FROM moderation.action_log WHERE target_id IN ('980001', '980002', '980011', '980012', '980021', '980022', '980023', '980024', 'admin-a@test', 'admin-b@test')`)
		exec(`DELETE FROM professor.review_report WHERE review_id IN (980001, 980002)`)
		exec(`DELETE FROM professor.review WHERE id IN (980001, 980002)`)
		exec(`DELETE FROM professor.review_attachment WHERE id IN (980021, 980022, 980023, 980024)`)
		exec(`DELETE FROM professor.professor_course_history WHERE email IN ('admin-a@test', 'admin-b@test')`)
		exec(`DELETE FROM professor.professor WHERE email IN ('admin-a@test', 'admin-b@test')`)
		exec(`DELETE FROM analytics.daily_count WHERE target IN ('admin-a@test', 'admin-b@test')`)
		exec(`DELETE FROM course.course WHERE tag IN ('ADMINT1', 'ADMINT2')`)
		exec(`DELETE FROM account.session WHERE id = 980000`)
	}
	clean()
	t.Cleanup(clean)
	exec(`INSERT INTO account.session (id, ip_address) VALUES (980000, '192.0.2.1')`)
	exec(`INSERT INTO professor.professor (email, name, college, university, views, aliases) VALUES
		('admin-a@test', 'Old Name', 'Science', 'Test University', 5, '{Nickname}'), ('admin-b@test', 'Kept Name', 'Science', 'Test University', 7, NULL)`)
	exec(`INSERT INTO professor.review (id, score, positive, content, professor_email, session_id) VALUES
		(980001, 5, true, 'First', 'admin-a@test', 980000), (980002, 1, false, 'Second', 'admin-b@test', 980000)`)
	return exec
}

func TestReopenReviewRestoresTheStateBefore(t *testing.T) {
	ctx := context.Background()
	db := testDB(t)
	admin := New(db)
	exec := testProfessors(t, db)
	exec(`INSERT INTO professor.review_report (id, review_id, reason, session_id, resolved, resolved_at) VALUES
		(980011, 980001, 'spam', 980000, false, NULL), (980012, 980001, 'spam', 980000, true, '2026-01-02T03:04:05.678901Z')`)

	expect := func(what string, visible, reviewed bool, openReports int) {
		t.Helper()
		var gotVisible, gotReviewed bool
		var gotReports int
		if err := db.Pool.QueryRow(ctx, `
			SELECT visible, reviewed, (SELECT count(*) FROM professor.review_report WHERE review_id = r.id AND NOT resolved)
			FROM professor.review r WHERE id = 980001`).Scan(&gotVisible, &gotReviewed, &gotReports); err != nil {
			t.Fatal(err)
		}
		if gotVisible != visible || gotReviewed != reviewed || gotReports != openReports {
			t.Fatalf("%s: got visible=%v reviewed=%v open reports=%d", what, gotVisible, gotReviewed, gotReports)
		}
	}
	decide := func(visible bool) {
		t.Helper()
		if _, err := admin.SetReviewVisibility(ctx, ReviewVisibilityDecision{ReviewID: 980001, Visible: visible, ResolveReports: true}); err != nil {
			t.Fatal(err)
		}
	}
	undo := func() {
		t.Helper()
		if _, err := admin.ReopenReview(ctx, 980001, nil); err != nil {
			t.Fatal(err)
		}
	}

	decide(false)
	expect("hidden", false, true, 0)
	entries, _, err := admin.ListActivity(ctx, ListActivityOptions{Limit: 1, TargetTypes: []string{"professor_review"}})
	if err != nil {
		t.Fatal(err)
	}
	if len(entries) != 1 || entries[0].Action != "hide" || entries[0].Count != 1 || entries[0].ReportCount != 1 || entries[0].Targets[0].ID != "980001" {
		t.Fatalf("activity: got %+v", entries)
	}
	undo()
	// The report that was closed before this decision stays closed.
	expect("undone", true, false, 1)
	if _, err := admin.ReopenReview(ctx, 980001, nil); !errors.Is(err, ErrNothingToUndo) {
		t.Fatalf("undo without a decision: got %v", err)
	}

	decide(true)
	decide(false)
	undo()
	expect("second decision undone", true, true, 0)
	undo()
	expect("both undone", true, false, 1)
}

func TestMergeProfessorsMovesEverything(t *testing.T) {
	ctx := context.Background()
	db := testDB(t)
	exec := testProfessors(t, db)
	exec(`INSERT INTO course.course (tag, name) VALUES ('ADMINT1', 'One'), ('ADMINT2', 'Two')`)
	exec(`INSERT INTO professor.professor_course_history (email, course_tag) VALUES ('admin-a@test', 'ADMINT1'), ('admin-a@test', 'ADMINT2'), ('admin-b@test', 'ADMINT2')`)
	exec(`INSERT INTO analytics.daily_count (day, kind, target, count) VALUES
		('2026-01-01', 'professor_view', 'admin-a@test', 2), ('2026-01-01', 'professor_view', 'admin-b@test', 3), ('2026-01-02', 'professor_view', 'admin-a@test', 4)`)

	merged, moved, err := New(db).MergeCatalogProfessors(ctx, CatalogProfessorMerge{SourceEmail: "admin-a@test", TargetEmail: "admin-b@test"})
	if err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual(moved, []int64{980001}) || merged.Views != 12 || len(merged.Courses) != 2 || !reflect.DeepEqual(merged.Aliases, []string{"Nickname", "Old Name"}) {
		t.Fatalf("got %+v, moved %v", merged, moved)
	}
	var left, views int
	if err := db.Pool.QueryRow(ctx, `SELECT
		(SELECT count(*) FROM professor.professor WHERE email = 'admin-a@test') + (SELECT count(*) FROM analytics.daily_count WHERE target = 'admin-a@test'),
		(SELECT sum(count) FROM analytics.daily_count WHERE target = 'admin-b@test')`).Scan(&left, &views); err != nil {
		t.Fatal(err)
	}
	if left != 0 || views != 9 {
		t.Fatalf("got %d rows left behind and %d daily views, want 0 and 9", left, views)
	}
}

func TestOneMatchMarksTheWholeRequestGroup(t *testing.T) {
	metadata := map[int64]professorRequestMetadata{1: {GroupID: 1}, 2: {GroupID: 1}, 3: {GroupID: 3}}
	markProfessorRequestExistingMatches(metadata, map[int64]struct{}{2: {}})
	if !metadata[1].LikelyDuplicate || !metadata[2].LikelyDuplicate || metadata[3].LikelyDuplicate {
		t.Fatalf("got %+v", metadata)
	}
}

// testPhotos adds three photos: 980021 is on a review, 980022 is on a deleted review
// and 980023 was never posted.
func testPhotos(t *testing.T, db *database.DB) {
	t.Helper()
	exec := testProfessors(t, db)
	exec(`INSERT INTO professor.review_attachment (id, mime_type, size, width, height, visible, blob_name, created_at)
		SELECT 980020 + n, 'image/png', 1, 1, 1, true, 'admin-test-' || n, now() + interval '1 day' * n FROM generate_series(1, 3) n`)
	exec(`UPDATE professor.review SET attachment = 980021 WHERE id = 980001`)
	exec(`UPDATE professor.review SET attachment = 980022, deleted_at = now() WHERE id = 980002`)
}

func TestAllUploadsIncludesPhotosWithoutAReview(t *testing.T) {
	ctx := context.Background()
	db := testDB(t)
	testPhotos(t, db)

	list := func(allUploads bool) (ids []int64, deleted []bool) {
		t.Helper()
		photos, _, err := New(db).ListReviewAttachments(ctx, FeedOptions{Limit: 1000, AllUploads: allUploads})
		if err != nil {
			t.Fatal(err)
		}
		for _, photo := range photos {
			if photo.ID > 980020 && photo.ID <= 980023 {
				ids, deleted = append(ids, photo.ID), append(deleted, photo.ReviewDeleted)
			}
		}
		return ids, deleted
	}
	if ids, _ := list(false); !reflect.DeepEqual(ids, []int64{980021}) {
		t.Fatalf("on reviews: got %v", ids)
	}
	if ids, deleted := list(true); !reflect.DeepEqual(ids, []int64{980023, 980022, 980021}) || !reflect.DeepEqual(deleted, []bool{false, true, false}) {
		t.Fatalf("all uploads: got %v, deleted %v", ids, deleted)
	}
}

func TestDeleteAttachments(t *testing.T) {
	ctx := context.Background()
	db := testDB(t)
	testPhotos(t, db)
	// A second photo that was never posted.
	if _, err := db.Pool.Exec(ctx, `INSERT INTO professor.review_attachment (id, mime_type, size, width, height, visible, blob_name)
		VALUES (980024, 'image/png', 1, 1, 1, true, 'admin-test-4')`); err != nil {
		t.Fatal(err)
	}
	admin := New(db)

	var mutex sync.Mutex
	var files []string
	broken := "admin-test-4"
	remove := func(ids ...int64) AttachmentDeleteResult {
		t.Helper()
		files = nil
		result, err := admin.DeleteAttachments(ctx, ids, nil, func(_ context.Context, blobName string) error {
			if blobName == broken {
				return errors.New("storage is unavailable")
			}
			mutex.Lock()
			defer mutex.Unlock()
			files = append(files, blobName)
			return nil
		})
		if err != nil {
			t.Fatal(err)
		}
		return *result
	}
	left := func() (ids []int64) {
		t.Helper()
		if err := db.Pool.QueryRow(ctx, `SELECT array_agg(id ORDER BY id) FROM professor.review_attachment WHERE id BETWEEN 980021 AND 980029`).Scan(&ids); err != nil {
			t.Fatal(err)
		}
		return ids
	}

	// A photo that is shown on a review is never touched, and one failure doesn't stop the others.
	got := remove(980021, 980022, 980023, 980024)
	want := AttachmentDeleteResult{Deleted: []int64{980022, 980023}, InUse: []int64{980021}, Failed: []int64{980024}}
	slices.Sort(files)
	if !reflect.DeepEqual(got, want) || !reflect.DeepEqual(files, []string{"admin-test-2", "admin-test-3"}) || !reflect.DeepEqual(left(), []int64{980021, 980024}) {
		t.Fatalf("got %+v, files %v, left %v", got, files, left())
	}

	// Trying again finishes the job. A photo that is already gone counts as deleted.
	broken = ""
	got = remove(980024, 980023, 980024)
	if !reflect.DeepEqual(got, AttachmentDeleteResult{Deleted: []int64{980024, 980023}}) || !reflect.DeepEqual(files, []string{"admin-test-4"}) || !reflect.DeepEqual(left(), []int64{980021}) {
		t.Fatalf("second try: got %+v, files %v, left %v", got, files, left())
	}
	var logged string
	if err := db.Pool.QueryRow(ctx, `SELECT string_agg(previous_state->>'blob_name', ' ' ORDER BY id) FROM moderation.action_log
		WHERE target_type = 'review_attachment' AND action = 'delete' AND target_id IN ('980021', '980022', '980023', '980024')`).Scan(&logged); err != nil {
		t.Fatal(err)
	}
	if logged != "admin-test-2 admin-test-3 admin-test-4" {
		t.Fatalf("logged %q", logged)
	}
}

func TestDeleteAttachmentsThatNobodyCanSee(t *testing.T) {
	ctx := context.Background()
	for name, hide := range map[string]string{
		"hidden photo":   `UPDATE professor.review_attachment SET visible = false WHERE id = 980021`,
		"hidden review":  `UPDATE professor.review SET visible = false WHERE id = 980001`,
		"deleted review": `UPDATE professor.review SET deleted_at = now() WHERE id = 980001`,
	} {
		t.Run(name, func(t *testing.T) {
			db := testDB(t)
			testPhotos(t, db)
			if _, err := db.Pool.Exec(ctx, hide); err != nil {
				t.Fatal(err)
			}
			result, err := New(db).DeleteAttachments(ctx, []int64{980021}, nil, func(context.Context, string) error { return nil })
			if err != nil || !reflect.DeepEqual(result.Deleted, []int64{980021}) {
				t.Fatalf("got %+v, err %v", result, err)
			}
			// The review stays without its photo, and the log says where the photo was.
			var content, reviews string
			var photo *int64
			if err := db.Pool.QueryRow(ctx, `SELECT content, attachment, (
				SELECT previous_state->>'review_ids' FROM moderation.action_log WHERE target_type = 'review_attachment' AND target_id = '980021')
				FROM professor.review WHERE id = 980001`).Scan(&content, &photo, &reviews); err != nil {
				t.Fatal(err)
			}
			if content != "First" || photo != nil || reviews != `["980001"]` {
				t.Fatalf("content %q, photo %v, logged reviews %s", content, photo, reviews)
			}
		})
	}
}

func TestPhotosDeletedTogetherAreOneActivity(t *testing.T) {
	ctx := context.Background()
	db := testDB(t)
	testPhotos(t, db)
	if _, err := db.Pool.Exec(ctx, `UPDATE professor.review SET attachment = NULL WHERE id IN (980001, 980002)`); err != nil {
		t.Fatal(err)
	}
	admin := New(db)
	if _, err := admin.DeleteAttachments(ctx, []int64{980021, 980022, 980023}, nil, func(context.Context, string) error { return nil }); err != nil {
		t.Fatal(err)
	}
	entries, _, err := admin.ListActivity(ctx, ListActivityOptions{Limit: 1, TargetTypes: []string{"review_attachment"}})
	if err != nil {
		t.Fatal(err)
	}
	if len(entries) != 1 || entries[0].Action != "delete" || entries[0].Count != 3 {
		t.Fatalf("got %+v", entries)
	}
}
