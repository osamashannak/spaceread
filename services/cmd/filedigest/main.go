// Command filedigest emails a summary of course files that need a decision,
// and exits. It sends nothing when there is nothing to do.
package main

import (
	"context"
	"fmt"
	"os/signal"
	"syscall"
	"time"

	"github.com/osamashannak/uaeu-space/services/internal/filedigest"
	"github.com/osamashannak/uaeu-space/services/pkg/database"
	"github.com/osamashannak/uaeu-space/services/pkg/googleaws"
	"github.com/osamashannak/uaeu-space/services/pkg/logging"
	"github.com/osamashannak/uaeu-space/services/pkg/ses"
	"github.com/sethvargo/go-envconfig"
)

type config struct {
	Database database.Config
	To       string `env:"DIGEST_EMAIL_TO, required"`
	From     string `env:"DIGEST_EMAIL_FROM, default=SpaceRead <noreply@auth.spaceread.net>"`
	Region   string `env:"DIGEST_AWS_REGION, required"`
	RoleARN  string `env:"DIGEST_AWS_ROLE_ARN, required"`
	Audience string `env:"DIGEST_AWS_AUDIENCE, default=spaceread-ses"`
}

func main() {
	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()
	ctx, cancel := context.WithTimeout(ctx, 2*time.Minute)
	defer cancel()

	logger := logging.NewLoggerFromEnv()
	ctx = logging.WithLogger(ctx, logger)
	if err := run(ctx); err != nil {
		logger.Fatal(err)
	}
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

	counts, err := filedigest.Load(ctx, db)
	if err != nil {
		return fmt.Errorf("count files: %w", err)
	}
	if !counts.Needed() {
		logging.FromContext(ctx).Info("no course files need attention; no email sent")
		return nil
	}
	email, err := filedigest.Build(counts)
	if err != nil {
		return fmt.Errorf("build email: %w", err)
	}
	client, err := ses.NewFromConfig(googleaws.Config(cfg.Region, cfg.RoleARN, cfg.Audience), cfg.From)
	if err != nil {
		return err
	}
	if err := client.Send(ctx, cfg.To, email.Subject, email.HTML, email.Text); err != nil {
		return fmt.Errorf("send email: %w", err)
	}
	logging.FromContext(ctx).Info("sent the course file digest")
	return nil
}
