//go:build linux

// Command filepreview prepares course files for review once and exits.
package main

import (
	"context"
	"fmt"
	"os/signal"
	"syscall"
	"time"

	"github.com/osamashannak/uaeu-space/services/internal/filepreview"
	previewdb "github.com/osamashannak/uaeu-space/services/internal/filepreview/database"
	"github.com/osamashannak/uaeu-space/services/pkg/azure/blobstorage"
	"github.com/osamashannak/uaeu-space/services/pkg/database"
	"github.com/osamashannak/uaeu-space/services/pkg/logging"
	"github.com/sethvargo/go-envconfig"
)

type config struct {
	Database database.Config
	Azure    blobstorage.Config
	// UserID runs LibreOffice and Poppler. It must not be the user running this command.
	UserID      int           `env:"PREVIEW_USER_ID, default=10001"`
	MaxDuration time.Duration `env:"PREVIEW_MAX_DURATION, default=50m"`
}

func main() {
	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()
	logger := logging.NewLoggerFromEnv()
	ctx = logging.WithLogger(ctx, logger)
	if err := run(ctx); err != nil {
		logger.Fatal(err)
	}
	logger.Info("previews finished")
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
	files, err := blobstorage.New(cfg.Azure.MaterialsContainer)
	if err != nil {
		return fmt.Errorf("set up blob storage: %w", err)
	}
	previews, err := blobstorage.New(cfg.Azure.PreviewsContainer)
	if err != nil {
		return fmt.Errorf("set up preview storage: %w", err)
	}
	ctx, cancel := context.WithTimeout(ctx, cfg.MaxDuration)
	defer cancel()
	return filepreview.New(previewdb.New(db), files, previews, filepreview.Programs{UserID: cfg.UserID}).Run(ctx)
}
