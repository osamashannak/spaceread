package migrator

import (
	"context"
	"net/url"
	"os"
	"testing"

	"github.com/jackc/pgx/v5"
	"github.com/osamashannak/uaeu-space/services/migrations"
)

// Set TEST_DATABASE_URL to run this test. It makes a database of its own next to that one.
func TestApply(t *testing.T) {
	testURL := os.Getenv("TEST_DATABASE_URL")
	if testURL == "" {
		t.Skip("TEST_DATABASE_URL is not set")
	}
	ctx := context.Background()
	admin, err := pgx.Connect(ctx, testURL)
	if err != nil {
		t.Fatal(err)
	}
	defer admin.Close(ctx)
	const name = "migrator_test"
	drop := func() {
		if _, err := admin.Exec(ctx, "DROP DATABASE IF EXISTS "+name); err != nil {
			t.Error(err)
		}
	}
	drop()
	if _, err := admin.Exec(ctx, "CREATE DATABASE "+name); err != nil {
		t.Fatal(err)
	}
	defer drop()

	address, err := url.Parse(testURL)
	if err != nil {
		t.Fatal(err)
	}
	address.Path = name
	db, err := pgx.Connect(ctx, address.String())
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close(ctx)

	expect := func(step string, want int) {
		t.Helper()
		var got int
		var dirty bool
		if err := db.QueryRow(ctx, `SELECT version, dirty FROM schema_migrations`).Scan(&got, &dirty); err != nil {
			t.Fatal(err)
		}
		if got != want || dirty {
			t.Fatalf("%s: the database is at %d (dirty: %t), want %d", step, got, dirty, want)
		}
	}
	set := func(version int, dirty bool) {
		t.Helper()
		if _, err := db.Exec(ctx, `UPDATE schema_migrations SET version = $1, dirty = $2`, version, dirty); err != nil {
			t.Fatal(err)
		}
	}

	_, newest, err := migrations.Files(false)
	if err != nil {
		t.Fatal(err)
	}
	if err := Apply(address.String(), false); err != nil {
		t.Fatal(err)
	}
	expect("an empty database", newest)
	if err := Apply(address.String(), false); err != nil {
		t.Fatal(err)
	}
	expect("nothing to apply", newest)

	set(newest+1, false)
	if err := Apply(address.String(), false); err != nil {
		t.Fatal(err)
	}
	expect("a database ahead of the code isn't rolled back", newest+1)

	set(newest, true)
	if err := Apply(address.String(), false); err == nil {
		t.Fatal("a migration that failed halfway should stop the deploy")
	}
}
