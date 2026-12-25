package database

import (
	"context"
	"errors"
	"os"
	"reflect"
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
		exec(`DELETE FROM moderation.action_log WHERE target_id IN ('980001', '980002', '980011', '980012', '980021', '980022', '980023', 'admin-a@test', 'admin-b@test')`)
		exec(`DELETE FROM professor.review_report WHERE review_id IN (980001, 980002)`)
		exec(`DELETE FROM professor.review WHERE id IN (980001, 980002)`)
		exec(`DELETE FROM professor.review_attachment WHERE id IN (980021, 980022, 980023)`)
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

func TestDeleteAttachment(t *testing.T) {
	ctx := context.Background()
	db := testDB(t)
	testPhotos(t, db)
	admin := New(db)

	var files []string
	deleteFile := func(_ context.Context, blobName string) error {
		files = append(files, blobName)
		return nil
	}
	count := func(sql string) (n int) {
		t.Helper()
		if err := db.Pool.QueryRow(ctx, sql).Scan(&n); err != nil {
			t.Fatal(err)
		}
		return n
	}
	const photos = `SELECT count(*) FROM professor.review_attachment WHERE id BETWEEN 980021 AND 980023`
	const logged = `SELECT count(*) FROM moderation.action_log WHERE target_type = 'review_attachment' AND target_id = '980023'
		AND action = 'delete' AND previous_state->>'blob_name' = 'admin-test-3'`

	for _, id := range []int64{980021, 980022} {
		if err := admin.DeleteAttachment(ctx, id, nil, deleteFile); !errors.Is(err, ErrAttachmentInUse) {
			t.Fatalf("photo %d on a review: got %v", id, err)
		}
	}
	unavailable := errors.New("storage is unavailable")
	if err := admin.DeleteAttachment(ctx, 980023, nil, func(context.Context, string) error { return unavailable }); !errors.Is(err, unavailable) {
		t.Fatalf("file not deleted: got %v", err)
	}
	if len(files) != 0 || count(photos) != 3 || count(logged) != 0 {
		t.Fatalf("nothing should have changed: files %v, %d photos, %d logged", files, count(photos), count(logged))
	}

	if err := admin.DeleteAttachment(ctx, 980023, nil, deleteFile); err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual(files, []string{"admin-test-3"}) || count(photos) != 2 || count(logged) != 1 {
		t.Fatalf("got files %v, %d photos, %d logged", files, count(photos), count(logged))
	}
	if err := admin.DeleteAttachment(ctx, 980023, nil, deleteFile); !errors.Is(err, ErrNotFound) {
		t.Fatalf("second delete: got %v", err)
	}
}
