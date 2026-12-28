// Command schedulesync copies UAEU's class schedule into the database once and exits.
//
// With the argument "migrate" it applies the database migrations that this build needs
// instead, and with "migrate after-deploy" also the ones that wait for the deploy. GitHub
// does that through this program's Cloud Run job, which already has the database settings.
//
// With "check-requests" it compares the students' requests to add a professor with the
// universities' staff lists, and with "check-requests settle" it also settles the clear ones.
package main

import (
	"context"
	"fmt"
	"os"
	"os/signal"
	"slices"
	"syscall"
	"time"

	"github.com/joho/godotenv"
	"github.com/osamashannak/uaeu-space/services/internal/requestcheck"
	requestcheckdb "github.com/osamashannak/uaeu-space/services/internal/requestcheck/database"
	"github.com/osamashannak/uaeu-space/services/internal/requestcheck/directory"
	"github.com/osamashannak/uaeu-space/services/internal/schedule"
	scheduledb "github.com/osamashannak/uaeu-space/services/internal/schedule/database"
	"github.com/osamashannak/uaeu-space/services/pkg/database"
	"github.com/osamashannak/uaeu-space/services/pkg/logging"
	"github.com/osamashannak/uaeu-space/services/pkg/migrator"
	"github.com/osamashannak/uaeu-space/services/pkg/schedule/banner"
	"github.com/sethvargo/go-envconfig"
)

type config struct {
	Database      database.Config
	Terms         []string      `env:"SCHEDULE_TERMS"`
	DetailsMaxAge time.Duration `env:"SCHEDULE_DETAILS_MAX_AGE, default=168h"`
	MaxDuration   time.Duration `env:"SCHEDULE_MAX_DURATION, default=20m"`
}

func main() {
	_ = godotenv.Load()

	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()

	logger := logging.DefaultLogger()
	ctx = logging.WithLogger(ctx, logger)

	if len(os.Args) > 1 {
		command := migrate
		if os.Args[1] == "check-requests" {
			command = checkRequests
		}
		if err := command(ctx, os.Args[1:]); err != nil {
			logger.Fatal(err)
		}
		return
	}

	if err := run(ctx); err != nil {
		logger.Fatal(err)
	}
	logger.Info("schedule sync finished")
}

func migrate(ctx context.Context, args []string) error {
	afterDeploy := slices.Equal(args, []string{"migrate", "after-deploy"})
	if !afterDeploy && !slices.Equal(args, []string{"migrate"}) {
		return fmt.Errorf("unknown arguments %q", args)
	}
	var cfg database.Config
	if err := envconfig.Process(ctx, &cfg); err != nil {
		return fmt.Errorf("load config: %w", err)
	}
	return migrator.Apply(cfg.ConnectionURL(), afterDeploy)
}

func checkRequests(ctx context.Context, args []string) error {
	settle := slices.Equal(args, []string{"check-requests", "settle"})
	if !settle && !slices.Equal(args, []string{"check-requests"}) {
		return fmt.Errorf("unknown arguments %q", args)
	}
	var cfg config
	if err := envconfig.Process(ctx, &cfg); err != nil {
		return fmt.Errorf("load config: %w", err)
	}
	db, err := database.NewDB(ctx, &cfg.Database)
	if err != nil {
		return fmt.Errorf("connect to database: %w", err)
	}
	defer db.Close(ctx)

	ctx, cancel := context.WithTimeout(ctx, cfg.MaxDuration)
	defer cancel()

	return requestcheck.Run(ctx, requestcheckdb.New(db), directory.NewClient(), directory.Sources, settle)
}

func run(ctx context.Context) error {
	var cfg config
	if err := envconfig.Process(ctx, &cfg); err != nil {
		return fmt.Errorf("load config: %w", err)
	}

	db, err := database.NewDB(ctx, &cfg.Database)
	if err != nil {
		return fmt.Errorf("connect to database: %w", err)
	}
	defer db.Close(ctx)

	ctx, cancel := context.WithTimeout(ctx, cfg.MaxDuration)
	defer cancel()

	return schedule.New(banner.New(banner.DefaultBaseURL), scheduledb.New(db), schedule.Options{
		Terms:         cfg.Terms,
		DetailsMaxAge: cfg.DetailsMaxAge,
	}).Run(ctx)
}
