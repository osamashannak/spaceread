// Package migrator applies the database migrations that are built into a program.
package migrator

import (
	"errors"
	"fmt"

	"github.com/golang-migrate/migrate/v4"
	_ "github.com/golang-migrate/migrate/v4/database/postgres"
	"github.com/golang-migrate/migrate/v4/source/iofs"
	"github.com/osamashannak/uaeu-space/services/migrations"
)

// Apply applies the pending migrations that the code in this build needs. With afterDeploy
// it also applies the ones that have to wait until the deploy is done. It never rolls
// anything back, so an older build leaves a newer database as it is.
//
// The connection has to keep its session, because a lock keeps two runs apart. Supabase's
// transaction pooler, on port 6543, doesn't.
func Apply(databaseURL string, afterDeploy bool) error {
	files, newest, err := migrations.Files(afterDeploy)
	if err != nil {
		return err
	}
	source, err := iofs.New(files, ".")
	if err != nil {
		return fmt.Errorf("read migrations: %w", err)
	}
	migrator, err := migrate.NewWithSourceInstance("iofs", source, databaseURL)
	if err != nil {
		return fmt.Errorf("create migrator: %w", err)
	}

	commandErr := applyUpTo(migrator, uint(newest))
	sourceErr, databaseErr := migrator.Close()
	return errors.Join(commandErr, sourceErr, databaseErr)
}

func applyUpTo(migrator *migrate.Migrate, newest uint) error {
	applied, dirty, err := migrator.Version()
	if err != nil && !errors.Is(err, migrate.ErrNilVersion) {
		return err
	}
	if dirty {
		return fmt.Errorf("migration %d failed halfway: repair the database, then set its version with cmd/migrate force", applied)
	}
	if applied >= newest {
		fmt.Printf("nothing to apply: the database is at migration %d, and this build needs %d\n", applied, newest)
		return nil
	}
	fmt.Printf("applying migrations %d to %d\n", applied+1, newest)
	return migrator.Up()
}
