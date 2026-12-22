package database

import (
	"context"
	"os"
	"testing"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	admindb "github.com/osamashannak/uaeu-space/services/internal/admin/database"
	"github.com/osamashannak/uaeu-space/services/internal/filepreview"
	"github.com/osamashannak/uaeu-space/services/pkg/database"
)

// Set TEST_DATABASE_URL to a migrated, disposable database to run this test.
func TestPreviews(t *testing.T) {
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
	exec := func(sql string, args ...any) {
		t.Helper()
		if _, err := pool.Exec(ctx, sql, args...); err != nil {
			t.Fatal(err)
		}
	}
	reset := func() {
		exec(`DELETE FROM course.file WHERE course_tag = 'PREVTEST'`)
		exec(`DELETE FROM course.course WHERE tag = 'PREVTEST'`)
	}
	reset()
	defer reset()
	exec(`INSERT INTO course.course (tag, name) VALUES ('PREVTEST', 'Previews')`)
	const docx = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
	add := func(id int, contentType, sha256, status string, reviewed bool) {
		t.Helper()
		exec(`INSERT INTO course.file (id, name, blob_name, type, size, course_tag, visible, reviewed, scan_status, sha256, scan_report)
			VALUES ($1, 'file', $2, $3, 1, 'PREVTEST', $4, $4, $5, $2, '{"findings": [], "scanner": "x"}')`, id, sha256, contentType, reviewed, status)
	}
	add(980001, "application/pdf", "prev-pdf", "clean", false)
	add(980002, docx, "prev-docx", "clean", false)
	add(980003, docx, "prev-docx", "clean", false)
	add(980004, docx, "prev-pending", "pending", false)
	add(980005, docx, "prev-reviewed", "clean", true)
	add(980006, docx, "prev-reported", "clean", true)
	add(980007, "image/png", "prev-image", "clean", false)
	exec(`INSERT INTO course.file_report (file_id, reason) VALUES (980006, 'other')`)

	previews := New(&database.DB{Pool: pool})
	pending := func() string {
		t.Helper()
		files, err := previews.PendingFiles(ctx)
		if err != nil {
			t.Fatal(err)
		}
		names := ""
		for _, file := range files {
			if len(file.SHA256) > 5 && file.SHA256[:5] == "prev-" {
				names += file.SHA256[5:] + " "
			}
		}
		return names
	}
	expect := func(want string) {
		t.Helper()
		if got := pending(); got != want {
			t.Errorf("pending = %q, want %q", got, want)
		}
	}
	expect("reported docx docx pdf ")

	if err := previews.StartPreview(ctx, "prev-docx"); err != nil {
		t.Fatal(err)
	}
	expect("reported pdf docx docx ")
	for range filepreview.MaxAttempts - 1 {
		if err := previews.StartPreview(ctx, "prev-docx"); err != nil {
			t.Fatal(err)
		}
	}
	expect("reported pdf ")

	if err := previews.SavePreview(ctx, "prev-docx", filepreview.Preview{
		Version: filepreview.Version, Status: filepreview.StatusReady, Converted: true,
		Hidden: []filepreview.Item{{Kind: filepreview.KindComment, Page: 4, Text: `it's "quoted"`}},
	}); err != nil {
		t.Fatal(err)
	}
	for _, id := range []int64{980002, 980003} {
		file, err := admindb.New(&database.DB{Pool: pool}).GetCourseFile(ctx, id)
		if err != nil {
			t.Fatal(err)
		}
		preview := file.Scan.Preview
		if preview == nil || preview.Status != "ready" || !preview.Converted || len(preview.Hidden) != 1 || preview.Hidden[0].Page != 4 || preview.Hidden[0].Text != `it's "quoted"` {
			t.Errorf("file %d preview = %+v", id, preview)
		}
	}
}
