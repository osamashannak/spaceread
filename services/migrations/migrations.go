// Package migrations holds the changes to the database, and checks that the ones
// the code needs have been applied.
package migrations

import (
	"context"
	"embed"
	"fmt"
	"io/fs"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/osamashannak/uaeu-space/services/pkg/logging"
)

// afterDeploy starts the file of a migration that removes something the live code
// still uses. It has to be applied after the deploy, so the deploy can't wait for it.
const afterDeploy = "-- After deploy\n"

const checkTimeout = 5 * time.Second

//go:embed *.up.sql
var files embed.FS

// Queryer is a database connection or pool.
type Queryer interface {
	QueryRow(ctx context.Context, sql string, args ...any) pgx.Row
}

// Check returns an error when the database is missing a migration that this code
// needs. A service that stops because of it never gets traffic, so Cloud Run keeps
// the previous version running. If the check itself fails, the service still starts.
func Check(ctx context.Context, db Queryer) error {
	logger := logging.FromContext(ctx)

	required, err := newestRequired(files)
	if err != nil {
		return fmt.Errorf("read migrations: %w", err)
	}

	ctx, cancel := context.WithTimeout(ctx, checkTimeout)
	defer cancel()

	// The table is made by golang-migrate, which cmd/migrate uses.
	var applied int
	var dirty bool
	if err := db.QueryRow(ctx, `SELECT version, dirty FROM schema_migrations LIMIT 1`).Scan(&applied, &dirty); err != nil {
		logger.Warnw("could not check the database migrations, starting anyway", "required", required, "error", err)
		return nil
	}

	// A migration is dirty while it runs, and stays that way when it fails.
	if applied < required || (applied == required && dirty) {
		return fmt.Errorf("the database is at migration %d (dirty: %t), but this code needs %d: apply it with cmd/migrate, "+
			"or if it removes something the live code still uses, start its file with %q and apply it after the deploy",
			applied, dirty, required, strings.TrimSpace(afterDeploy))
	}

	logger.Infow("database migrations checked", "applied", applied, "required", required)
	return nil
}

// Files returns the migrations that a deploy needs, and the number of the newest one. With
// afterDeploy it also returns the newer ones that have to wait until the deploy is done.
func Files(afterDeploy bool) (fs.FS, int, error) {
	last, err := newest(files, afterDeploy)
	if err != nil {
		return nil, 0, fmt.Errorf("read migrations: %w", err)
	}
	return upTo{files, last}, last, nil
}

// upTo hides the migrations that are newer than the last one.
type upTo struct {
	fs.FS
	last int
}

func (f upTo) ReadDir(name string) ([]fs.DirEntry, error) {
	entries, err := fs.ReadDir(f.FS, name)
	return slices.DeleteFunc(entries, func(entry fs.DirEntry) bool {
		number, _, _ := strings.Cut(entry.Name(), "_")
		version, err := strconv.Atoi(number)
		return err == nil && version > f.last
	}), err
}

// newestRequired returns the newest migration that has to be applied before a deploy.
func newestRequired(fsys fs.FS) (int, error) {
	return newest(fsys, false)
}

func newest(fsys fs.FS, includeAfterDeploy bool) (int, error) {
	names, err := fs.Glob(fsys, "*.up.sql")
	if err != nil {
		return 0, err
	}

	last := 0
	for _, name := range names {
		number, _, _ := strings.Cut(name, "_")
		version, err := strconv.Atoi(number)
		if err != nil {
			return 0, fmt.Errorf("%s doesn't start with a number", name)
		}
		content, err := fs.ReadFile(fsys, name)
		if err != nil {
			return 0, err
		}
		if version > last && (includeAfterDeploy || !strings.HasPrefix(string(content), afterDeploy)) {
			last = version
		}
	}
	return last, nil
}
