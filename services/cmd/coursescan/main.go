// Command coursescan erases what has been kept long enough, scans pending course files once, and exits.
package main

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"os/signal"
	"syscall"
	"time"

	"github.com/osamashannak/uaeu-space/services/internal/coursescan"
	scandb "github.com/osamashannak/uaeu-space/services/internal/coursescan/database"
	"github.com/osamashannak/uaeu-space/services/internal/retention"
	"github.com/osamashannak/uaeu-space/services/pkg/azure/blobstorage"
	"github.com/osamashannak/uaeu-space/services/pkg/clamav"
	"github.com/osamashannak/uaeu-space/services/pkg/database"
	"github.com/osamashannak/uaeu-space/services/pkg/logging"
	"github.com/osamashannak/uaeu-space/services/pkg/virustotal"
	"github.com/sethvargo/go-envconfig"
)

type config struct {
	Database     database.Config
	Azure        blobstorage.Config
	VirusTotal   virustotal.Config
	ClamdAddress string        `env:"CLAMD_ADDRESS, default=unix:/tmp/clamd.sock"`
	MaxDuration  time.Duration `env:"SCAN_MAX_DURATION, default=2h30m"`
}

func main() {
	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()

	logger := logging.NewLoggerFromEnv()
	ctx = logging.WithLogger(ctx, logger)

	if err := run(ctx); err != nil {
		logger.Fatal(err)
	}
	logger.Info("course file scan finished")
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

	storage, err := blobstorage.New(cfg.Azure.MaterialsContainer)
	if err != nil {
		return fmt.Errorf("set up blob storage: %w", err)
	}

	previews, err := blobstorage.New(cfg.Azure.PreviewsContainer)
	if err != nil {
		return fmt.Errorf("set up preview storage: %w", err)
	}

	scanner := coursescan.New(
		scandb.New(db),
		storage,
		clamav.New(cfg.ClamdAddress, 5*time.Minute),
		virustotal.New(cfg.VirusTotal, &http.Client{Timeout: 5 * time.Minute}),
	)

	ctx, cancel := context.WithTimeout(ctx, cfg.MaxDuration)
	defer cancel()
	// Erasing goes first, because the scan can use up the time. Neither one stops the other.
	err = retention.Run(ctx, db, storage, previews)
	return errors.Join(err, scanner.Run(ctx))
}
