package database

import (
	"context"
	"errors"
	"os"
	"testing"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/osamashannak/uaeu-space/services/pkg/database"
)

// Set TEST_DATABASE_URL to a migrated, disposable database to run this test.
func TestEraseUser(t *testing.T) {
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
	admin := New(&database.DB{Pool: pool})

	exec := func(sql string, args ...any) {
		t.Helper()
		if _, err := pool.Exec(ctx, sql, args...); err != nil {
			t.Fatal(err)
		}
	}
	cleanUp := func() {
		exec(`DELETE FROM moderation.action_log WHERE target_id LIKE '97000_'`)
		exec(`DELETE FROM course.file WHERE course_tag = 'ERASEUSER'`)
		exec(`DELETE FROM course.course WHERE tag = 'ERASEUSER'`)
		exec(`DELETE FROM professor.review_rating WHERE review_id = 970001`)
		exec(`DELETE FROM professor.review WHERE id = 970001`)
		exec(`DELETE FROM professor.professor WHERE email = 'erase@user.test'`)
		exec(`DELETE FROM account."user" WHERE id IN (970001, 970002)`)
		exec(`DELETE FROM account.session WHERE id = 970001`)
	}
	cleanUp()
	defer cleanUp()

	const student, moderator = int64(970001), int64(970002)
	exec(`INSERT INTO account."user" (id, username, primary_email, role) VALUES
		(970001, 'erasestudent', '1@user.test', 'user'), (970002, 'eraseadmin', '2@user.test', 'admin')`)
	exec(`INSERT INTO account.session (id, token, ip_address, user_id) VALUES (970001, 't', '192.0.2.1', 970001)`)
	exec(`INSERT INTO account.identity (id, user_id, provider, provider_subject, email) VALUES (970001, 970001, 'google', 'erase', '1@user.test')`)
	exec(`INSERT INTO account.login_session (id, user_id, session_id, token_hash, expires_at) VALUES (970001, 970001, 970001, 'eraseuser', now() + interval '1 day')`)
	exec(`INSERT INTO professor.professor (email, name, college, university) VALUES ('erase@user.test', 'Erase', 'Test', 'Test')`)
	exec(`INSERT INTO professor.review (id, professor_email, content, score, positive, session_id, user_id) VALUES (970001, 'erase@user.test', 'Good', 5, true, 970001, 970001)`)
	exec(`INSERT INTO professor.review_rating (review_id, session_id, user_id, value, ip_address) VALUES (970001, 970001, 970001, true, '192.0.2.1')`)
	exec(`INSERT INTO course.course (tag, name) VALUES ('ERASEUSER', 'Erase user')`)
	exec(`INSERT INTO course.file (id, blob_name, name, type, size, visible, reviewed, user_id, course_tag) VALUES (970001, 'b', 'a.pdf', 'application/pdf', 1, true, true, 970001, 'ERASEUSER')`)

	actor := moderator
	if err := admin.EraseUser(ctx, moderator, &actor); !errors.Is(err, ErrAdminAccount) {
		t.Errorf("erasing an admin: got %v", err)
	}
	if err := admin.EraseUser(ctx, student, &actor); err != nil {
		t.Fatal(err)
	}
	if err := admin.EraseUser(ctx, student, &actor); !errors.Is(err, ErrNotFound) {
		t.Errorf("erasing twice: got %v", err)
	}

	var gone, kept, logged int
	if err := pool.QueryRow(ctx, `
		SELECT
			(SELECT count(*) FROM account."user" WHERE id = 970001)
				+ (SELECT count(*) FROM account.identity WHERE id = 970001)
				+ (SELECT count(*) FROM account.login_session WHERE id = 970001),
			(SELECT count(*) FROM professor.review WHERE id = 970001 AND user_id IS NULL)
				+ (SELECT count(*) FROM professor.review_rating WHERE review_id = 970001 AND user_id IS NULL)
				+ (SELECT count(*) FROM course.file WHERE id = 970001 AND user_id IS NULL AND visible)
				+ (SELECT count(*) FROM account.session WHERE id = 970001 AND user_id IS NULL),
			(SELECT count(*) FROM moderation.action_log
				WHERE target_type = 'account' AND target_id = '970001' AND action = 'delete' AND actor_user_id = 970002)`).
		Scan(&gone, &kept, &logged); err != nil {
		t.Fatal(err)
	}
	if gone != 0 || kept != 4 || logged != 1 {
		t.Errorf("%d account records left, %d posts and visits kept, logged %d times", gone, kept, logged)
	}
}
