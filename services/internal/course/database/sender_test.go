package database

import (
	"context"
	"errors"
	"fmt"
	"os"
	"testing"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/osamashannak/uaeu-space/services/internal/course/model"
	"github.com/osamashannak/uaeu-space/services/pkg/database"
	"github.com/osamashannak/uaeu-space/services/pkg/utils"
)

func TestFilesAndReportsKeepTheirOwnAddress(t *testing.T) {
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
	store := &CourseDB{Db: &database.DB{Pool: pool}}
	exec := func(sql string, args ...any) {
		t.Helper()
		if _, err := pool.Exec(ctx, sql, args...); err != nil {
			t.Fatal(err)
		}
	}
	cleanUp := func() {
		exec(`DELETE FROM moderation.action_log WHERE target_id = '981001'`)
		exec(`DELETE FROM course.pending_upload WHERE course_tag = 'SENDTEST'`)
		exec(`DELETE FROM course.file WHERE course_tag = 'SENDTEST'`)
		exec(`DELETE FROM course.course WHERE tag = 'SENDTEST'`)
		exec(`DELETE FROM account.session WHERE id BETWEEN 981000 AND 981099`)
	}
	cleanUp()
	defer cleanUp()
	exec(`INSERT INTO course.course (tag, name) VALUES ('SENDTEST', 'Sender test')`)
	// Everyone's first visit was from the same network.
	for i := range 6 {
		exec(`INSERT INTO account.session (id, token, ip_address) VALUES ($1, $2, '192.0.2.1')`, 981001+i, fmt.Sprint("sender-test-", i))
	}

	session := int64(981001)
	exec(`INSERT INTO course.pending_upload (id, session_id, course_tag, name) VALUES (981001, 981001, 'SENDTEST', 's.pdf')`)
	if err := store.FinishUpload(ctx, &model.CourseFile{
		ID: "981001", BlobName: "s", Name: "s.pdf", Type: "application/pdf", Size: 1, CourseTag: "SENDTEST", SessionId: &session,
		Sender: utils.Sender{IPAddress: "2001:db8::1", UserAgent: "Browser"},
	}); err != nil {
		t.Fatal(err)
	}
	var address, browser string
	var checked bool
	if err := pool.QueryRow(ctx, `SELECT host(ip_address), user_agent, ip_checked FROM course.file WHERE id = 981001`).Scan(&address, &browser, &checked); err != nil {
		t.Fatal(err)
	}
	if address != "2001:db8::1" || browser != "Browser" || !checked {
		t.Errorf("file: got %s, %s, checked %v", address, browser, checked)
	}

	exec(`UPDATE course.file SET visible = true WHERE id = 981001`)
	visible := func() (visible bool) {
		t.Helper()
		if err := pool.QueryRow(ctx, `SELECT visible FROM course.file WHERE id = 981001`).Scan(&visible); err != nil {
			t.Fatal(err)
		}
		return visible
	}
	report := func(session int64, address string) error {
		return store.InsertFileReport(ctx, FileReport{FileID: 981001, Reason: "other", SessionID: session,
			Sender: utils.Sender{IPAddress: address, UserAgent: "Browser"}})
	}
	// One home connection has many IPv6 addresses.
	for i, address := range []string{"2001:db8:1:1::1", "2001:db8:1:1::2", "2001:db8:1:1:ffff::3", "203.0.113.1"} {
		if err := report(int64(981001+i), address); err != nil {
			t.Fatal(err)
		}
	}
	if !visible() {
		t.Error("two networks hid the file")
	}
	if err := report(981005, "203.0.113.2"); err != nil {
		t.Fatal(err)
	}
	if visible() {
		t.Error("three networks didn't hide the file")
	}

	exec(`UPDATE course.file SET visible = true WHERE id = 981001`)
	exec(`INSERT INTO course.file_report (file_id, reason, session_id, resolved_at, ip_address)
		SELECT 981001, 'other', 981001, now(), '203.0.113.9' FROM generate_series(1, 30)`)
	if err := report(981006, "203.0.113.9"); !errors.Is(err, ErrTooManyReports) {
		t.Errorf("over the daily limit: %v", err)
	}
	if err := report(981006, "203.0.113.10"); err != nil {
		t.Errorf("from another network: %v", err)
	}
}
