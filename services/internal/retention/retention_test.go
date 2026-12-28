package retention

import (
	"context"
	"errors"
	"os"
	"slices"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	admindb "github.com/osamashannak/uaeu-space/services/internal/admin/database"
	"github.com/osamashannak/uaeu-space/services/pkg/database"
)

type storage struct {
	deleted []string
	broken  string
}

func (s *storage) DeleteObject(_ context.Context, name string) error {
	if name == s.broken {
		return errors.New("storage is down")
	}
	s.deleted = append(s.deleted, name)
	return nil
}

// connect returns a migrated, disposable database, and skips the test unless TEST_DATABASE_URL has one.
func connect(t *testing.T) *database.DB {
	t.Helper()
	url := os.Getenv("TEST_DATABASE_URL")
	if url == "" {
		t.Skip("TEST_DATABASE_URL is not set")
	}
	config, err := pgxpool.ParseConfig(url)
	if err != nil {
		t.Fatal(err)
	}
	// Match the services, which connect through the simple protocol.
	config.ConnConfig.DefaultQueryExecMode = pgx.QueryExecModeSimpleProtocol
	pool, err := pgxpool.NewWithConfig(context.Background(), config)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)
	return &database.DB{Pool: pool}
}

func execer(t *testing.T, db *database.DB) func(sql string, args ...any) {
	return func(sql string, args ...any) {
		t.Helper()
		if _, err := db.Pool.Exec(context.Background(), sql, args...); err != nil {
			t.Fatal(err)
		}
	}
}

// text returns the only column of a query, separated by commas.
func text(t *testing.T, db *database.DB, sql string) string {
	t.Helper()
	rows, err := db.Pool.Query(context.Background(), sql)
	if err != nil {
		t.Fatal(err)
	}
	values, err := pgx.CollectRows(rows, pgx.RowTo[string])
	if err != nil {
		t.Fatal(err)
	}
	return strings.Join(values, ", ")
}

func TestEraseRejectedFiles(t *testing.T) {
	db, ctx := connect(t), context.Background()
	exec := execer(t, db)
	cleanUp := func() {
		exec(`DELETE FROM moderation.action_log WHERE target_id LIKE '9600__'`)
		exec(`DELETE FROM course.file WHERE course_tag = 'ERASETEST'`)
		exec(`DELETE FROM course.course WHERE tag = 'ERASETEST'`)
		exec(`DELETE FROM account.session WHERE id = 960001`)
	}
	cleanUp()
	defer cleanUp()

	exec(`INSERT INTO course.course (tag, name) VALUES ('ERASETEST', 'Erase test')`)
	exec(`INSERT INTO account.session (id, token, ip_address) VALUES (960001, 't', '192.0.2.1')`)
	exec(`
		INSERT INTO course.file (id, blob_name, name, type, size, visible, reviewed, reviewed_at, moderation_reason_code, scan_status, scan_report, sha256, session_id, ip_address, user_agent, course_tag, created_at, deleted_at)
		SELECT id, 'blob' || id, 'student name.pdf', 'application/pdf', 1, visible, reviewed, reviewed_at, reason, 'clean', '{}', sha256, 960001, '192.0.2.1', 'browser', 'ERASETEST', now() - interval '3 years', deleted_at
		FROM (VALUES
			(960001, false, true,  now() - interval '13 months', 'other', 'bad',      NULL),
			(960002, false, true,  now() - interval '11 months', 'other', 'recent',   NULL),
			(960003, true,  true,  now() - interval '13 months', NULL,    'public',   NULL),
			(960004, false, false, NULL::timestamptz,            NULL,    'waiting',  NULL),
			(960005, false, true,  now() - interval '13 months', 'other', 'reported', NULL),
			(960006, false, true,  now() - interval '2 years',   NULL,    'public',   NULL),
			(960007, false, true,  NULL,                         NULL,    'undated',  NULL),
			(960008, false, true,  now() - interval '13 months', NULL,    'deleted',  now() - interval '13 months'),
			(960009, false, true,  now() - interval '13 months', 'other', 'both',     now() - interval '12 months'),
			(960010, false, true,  now() - interval '13 months', 'other', 'broken',   NULL),
			(960011, false, true,  now() - interval '13 months', 'other', 'recent',   NULL)
		) AS file (id, visible, reviewed, reviewed_at, reason, sha256, deleted_at)`)
	exec(`INSERT INTO course.file_report (file_id, session_id, reason) VALUES (960005, 960001, 'other')`)
	// Hiding a copy of a public file doesn't change when it was reviewed.
	exec(`INSERT INTO moderation.action_log (target_type, target_id, action, created_at) VALUES ('course_file', '960006', 'mark_duplicate', now() - interval '1 month')`)

	files, previews := &storage{broken: "blob960010"}, &storage{}
	if err := eraseRejectedFiles(ctx, db, files, previews); err == nil || !strings.Contains(err.Error(), "960010") {
		t.Errorf("got error %v, want one about the file that couldn't be deleted", err)
	}
	if want := []string{"blob960001", "blob960007", "blob960009", "blob960011"}; !slices.Equal(files.deleted, want) {
		t.Errorf("deleted files %v, want %v", files.deleted, want)
	}
	// File 960002 has the same contents as 960011, so it still needs the preview.
	if want := []string{"bad.pdf", "undated.pdf", "both.pdf"}; !slices.Equal(previews.deleted, want) {
		t.Errorf("deleted previews %v, want %v", previews.deleted, want)
	}
	const erased = "960001, 960007, 960009, 960011"
	if got := text(t, db, `
		SELECT id::text FROM course.file
		WHERE course_tag = 'ERASETEST' AND erased_at IS NOT NULL AND name = 'Erased file' AND sha256 IS NOT NULL
		  AND session_id IS NULL AND ip_address IS NULL AND user_agent IS NULL AND scan_report IS NULL ORDER BY id`); got != erased {
		t.Errorf("erased %s, want %s", got, erased)
	}
	if got := text(t, db, `
		SELECT id::text FROM course.file
		WHERE course_tag = 'ERASETEST' AND (erased_at IS NOT NULL OR name = 'Erased file' OR session_id IS NULL) ORDER BY id`); got != erased {
		t.Errorf("changed %s, want %s", got, erased)
	}
	if got := text(t, db, `SELECT target_id FROM moderation.action_log WHERE action = 'delete' AND target_id LIKE '9600__' ORDER BY target_id`); got != erased {
		t.Errorf("logged %s, want %s", got, erased)
	}

	// There is nothing left to publish or scan.
	admin := admindb.New(db)
	if _, err := admin.SetCourseFileVisibility(ctx, admindb.CourseFileVisibilityDecision{FileID: 960001, Visible: true}); !errors.Is(err, admindb.ErrCourseFileErased) {
		t.Errorf("publishing an erased file: got %v", err)
	}
	if _, err := admin.ReopenCourseFile(ctx, 960001, false, nil); !errors.Is(err, admindb.ErrCourseFileErased) {
		t.Errorf("reopening an erased file: got %v", err)
	}
	if _, err := admin.RescanCourseFile(ctx, 960001); !errors.Is(err, admindb.ErrNotFound) {
		t.Errorf("rescanning an erased file: got %v", err)
	}

	// The one that failed is tried again, and the others are left alone.
	files, previews = &storage{}, &storage{}
	if err := eraseRejectedFiles(ctx, db, files, previews); err != nil {
		t.Fatal(err)
	}
	if want := []string{"blob960010"}; !slices.Equal(files.deleted, want) {
		t.Errorf("second run deleted %v, want %v", files.deleted, want)
	}
}

func TestEraseSignIns(t *testing.T) {
	db := connect(t)
	exec := execer(t, db)
	cleanUp := func() {
		exec(`DELETE FROM account."user" WHERE id = 961001`)
		exec(`DELETE FROM account.session WHERE id = 961001`)
	}
	cleanUp()
	defer cleanUp()

	exec(`INSERT INTO account.session (id, token, ip_address) VALUES (961001, 't', '192.0.2.1')`)
	exec(`INSERT INTO account."user" (id, username, primary_email) VALUES (961001, 'erasetest', '1@erase.test')`)
	exec(`
		INSERT INTO account.login_session (id, user_id, session_id, token_hash, expires_at, revoked_at) VALUES
			(961001, 961001, 961001, 'erase1', now() + interval '1 day',     NULL),
			(961002, 961001, 961001, 'erase2', now() - interval '11 months', NULL),
			(961003, 961001, 961001, 'erase3', now() - interval '13 months', NULL),
			(961004, 961001, 961001, 'erase4', now() - interval '6 months',  now() - interval '13 months'),
			(961005, 961001, 961001, 'erase5', now() + interval '1 day',     now() - interval '11 months')`)
	if err := eraseSignIns(context.Background(), db); err != nil {
		t.Fatal(err)
	}
	if got, want := text(t, db, `SELECT id::text FROM account.login_session WHERE user_id = 961001 ORDER BY id`), "961001, 961002, 961005"; got != want {
		t.Errorf("kept %s, want %s", got, want)
	}
}

func TestEraseVisits(t *testing.T) {
	db, ctx := connect(t), context.Background()
	exec := execer(t, db)
	// Ids are snowflakes, so these say 100 and 80 days ago.
	const snowflake = `((extract(epoch FROM now() - interval '%d days') * 1000)::bigint - 1491696000000 << 22)`
	undatedOld := strings.ReplaceAll(snowflake, "%d", "100")
	undatedRecent := strings.ReplaceAll(snowflake, "%d", "80")
	cleanUp := func() {
		exec(`DELETE FROM professor.review_rating WHERE session_id = 962003`)
		exec(`DELETE FROM professor.review WHERE id = 962001`)
		exec(`DELETE FROM professor.professor WHERE email = 'erase@visits.test'`)
		exec(`DELETE FROM account.session WHERE token = 'erasevisits'`)
		exec(`DELETE FROM account."user" WHERE id = 962001`)
		exec(`DELETE FROM analytics.daily_count WHERE kind = 'new_visitor'`)
	}
	cleanUp()
	defer cleanUp()

	exec(`INSERT INTO account."user" (id, username, primary_email) VALUES (962001, 'erasevisits', '1@visits.test')`)
	exec(`
		INSERT INTO account.session (id, token, ip_address, user_agent, user_id, created_at) VALUES
			(962001, 'erasevisits', '192.0.2.1', 'old',           NULL,   now() AT TIME ZONE 'UTC' - interval '100 days'),
			(962002, 'erasevisits', '192.0.2.1', 'old too',       NULL,   now() AT TIME ZONE 'UTC' - interval '100 days'),
			(962003, 'erasevisits', '192.0.2.1', 'voted',         NULL,   now() AT TIME ZONE 'UTC' - interval '100 days'),
			(962004, 'erasevisits', '192.0.2.1', 'has account',   962001, now() AT TIME ZONE 'UTC' - interval '100 days'),
			(962005, 'erasevisits', '192.0.2.1', 'recent',        NULL,   now() AT TIME ZONE 'UTC' - interval '80 days'),
			(962006, 'erasevisits', '192.0.2.1', 'reviewed',      NULL,   now() AT TIME ZONE 'UTC' - interval '100 days'),
			(` + undatedOld + `,    'erasevisits', '192.0.2.1', 'undated old',    NULL, NULL),
			(` + undatedRecent + `, 'erasevisits', '192.0.2.1', 'undated recent', NULL, NULL)`)
	exec(`INSERT INTO professor.professor (email, name, college, university) VALUES ('erase@visits.test', 'Erase', 'Test', 'Test')`)
	exec(`INSERT INTO professor.review (id, professor_email, content, score, positive, session_id) VALUES (962001, 'erase@visits.test', 'Good', 5, true, 962006)`)
	exec(`INSERT INTO professor.review_rating (review_id, session_id, value, ip_address) VALUES (962001, 962003, true, '192.0.2.1')`)
	exec(`INSERT INTO analytics.daily_count (day, kind, target, count) VALUES ((now() AT TIME ZONE 'Asia/Dubai' - interval '100 days')::date, 'new_visitor', '', 5)`)

	for range 2 {
		if err := eraseVisits(ctx, db); err != nil {
			t.Fatal(err)
		}
		if got, want := text(t, db, `SELECT user_agent FROM account.session WHERE token = 'erasevisits' ORDER BY user_agent`),
			"has account, recent, reviewed, undated recent, voted"; got != want {
			t.Errorf("kept %s, want %s", got, want)
		}
		// The undated ones were counted by the migration.
		if got := text(t, db, `SELECT count::text FROM analytics.daily_count WHERE kind = 'new_visitor'`); got != "7" {
			t.Errorf("daily total is %s, want 7", got)
		}
	}
}

// A table that points to visits and isn't listed would lose them.
func TestVisitUses(t *testing.T) {
	got := text(t, connect(t), `
		SELECT table_schema || '.' || table_name FROM information_schema.columns
		WHERE column_name = 'session_id' AND table_schema IN ('account', 'course', 'moderation', 'professor', 'public', 'schedule', 'analytics')
		ORDER BY 1`)
	if want := strings.Join(visitUses, ", "); got != want {
		t.Errorf("tables with a session_id:\n got %s\nwant %s", got, want)
	}
}

func TestEraseUnfinishedUploads(t *testing.T) {
	db, ctx := connect(t), context.Background()
	exec := execer(t, db)
	cleanUp := func() { exec(`DELETE FROM course.pending_upload WHERE course_tag = 'ERASETEST'`) }
	cleanUp()
	defer cleanUp()
	exec(`
		INSERT INTO course.pending_upload (id, session_id, course_tag, name, created_at) VALUES
			(960101, 1, 'ERASETEST', 'old.pdf',    now() - interval '25 hours'),
			(960102, 1, 'ERASETEST', 'recent.pdf', now() - interval '23 hours'),
			(960103, 1, 'ERASETEST', 'broken.pdf', now() - interval '25 hours')`)

	files := &storage{broken: "960103"}
	if err := eraseUnfinishedUploads(ctx, db, files); err == nil || !strings.Contains(err.Error(), "960103") {
		t.Errorf("got error %v, want one about the file that couldn't be deleted", err)
	}
	if want := []string{"960101"}; !slices.Equal(files.deleted, want) {
		t.Errorf("deleted files %v, want %v", files.deleted, want)
	}
	// The one that couldn't be deleted is tried again in the next run.
	if got := text(t, db, `SELECT name FROM course.pending_upload WHERE course_tag = 'ERASETEST' ORDER BY id`); got != "recent.pdf, broken.pdf" {
		t.Errorf("left %s", got)
	}
}
