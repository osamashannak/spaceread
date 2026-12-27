package migrations

import (
	"context"
	"errors"
	"io/fs"
	"os"
	"strings"
	"testing"
	"testing/fstest"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

type fakeDB struct {
	version int
	dirty   bool
	err     error
}

func (f fakeDB) QueryRow(context.Context, string, ...any) pgx.Row { return f }

func (f fakeDB) Scan(dest ...any) error {
	if f.err != nil {
		return f.err
	}
	*dest[0].(*int), *dest[1].(*bool) = f.version, f.dirty
	return nil
}

func TestCheck(t *testing.T) {
	required, err := newestRequired(files)
	if err != nil {
		t.Fatal(err)
	}
	if required < 28 {
		t.Fatalf("got %d, but migration 28 is needed", required)
	}

	for name, test := range map[string]struct {
		db   fakeDB
		stop bool
	}{
		"up to date":                    {fakeDB{version: required}, false},
		"ahead":                         {fakeDB{version: required + 1}, false},
		"a newer one is running":        {fakeDB{version: required + 1, dirty: true}, false},
		"behind":                        {fakeDB{version: required - 1}, true},
		"the needed one failed halfway": {fakeDB{version: required, dirty: true}, true},
		"the table can't be read":       {fakeDB{err: errors.New("no such table")}, false},
	} {
		t.Run(name, func(t *testing.T) {
			if err := Check(context.Background(), test.db); (err != nil) != test.stop {
				t.Fatalf("got error %v, want one: %t", err, test.stop)
			}
		})
	}
}

func TestNewestRequired(t *testing.T) {
	file := func(content string) *fstest.MapFile { return &fstest.MapFile{Data: []byte(content)} }
	fsys := fstest.MapFS{
		"000001_first.up.sql":  file("CREATE TABLE a ();"),
		"000002_second.up.sql": file("-- After deploying the planner, this got slow.\nCREATE TABLE b ();"),
		"000003_third.up.sql":  file("-- After deploy\nDROP TABLE a;"),
	}
	if got, err := newestRequired(fsys); err != nil || got != 2 {
		t.Fatalf("got %d, %v, want 2: a migration for after the deploy can't hold it up", got, err)
	}
	if got, err := newest(fsys, true); err != nil || got != 3 {
		t.Fatalf("got %d, %v, want 3 once the deploy is done", got, err)
	}
	entries, err := fs.ReadDir(upTo{fsys, 2}, ".")
	if err != nil || len(entries) != 2 || entries[1].Name() != "000002_second.up.sql" {
		t.Fatalf("got %v, %v, want the first two", entries, err)
	}

	fsys["000004_fourth.up.sql"] = file("CREATE TABLE c ();")
	if got, err := newestRequired(fsys); err != nil || got != 4 {
		t.Fatalf("got %d, %v, want 4", got, err)
	}

	fsys["fifth.up.sql"] = file("")
	if _, err := newestRequired(fsys); err == nil {
		t.Fatal("a file without a number should be an error")
	}
}

func TestEveryMigrationCanBeUndone(t *testing.T) {
	ups, err := files.ReadDir(".")
	if err != nil {
		t.Fatal(err)
	}
	seen := map[string]string{}
	for _, up := range ups {
		number, _, _ := strings.Cut(up.Name(), "_")
		if other := seen[number]; other != "" {
			t.Errorf("%s and %s have the same number", other, up.Name())
		}
		seen[number] = up.Name()
		if _, err := os.Stat(strings.Replace(up.Name(), ".up.sql", ".down.sql", 1)); err != nil {
			t.Errorf("%s has no .down.sql file", up.Name())
		}
	}
}

// Set TEST_DATABASE_URL to a migrated, disposable database to run this test.
func TestCheckReadsTheRealTable(t *testing.T) {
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

	if err := Check(ctx, pool); err != nil {
		t.Fatalf("a migrated database should pass: %v", err)
	}

	// Pretend that most migrations are missing. The rollback puts them back.
	tx, err := pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = tx.Rollback(ctx) }()
	tag, err := tx.Exec(ctx, `UPDATE schema_migrations SET version = 1`)
	if err != nil {
		t.Fatal(err)
	}
	if tag.RowsAffected() != 1 {
		t.Fatalf("schema_migrations has %d rows, want 1", tag.RowsAffected())
	}
	if err := Check(ctx, tx); err == nil {
		t.Fatal("a database at migration 1 should not pass")
	}
}
