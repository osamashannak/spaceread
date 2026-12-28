package course

import (
	"context"
	"github.com/osamashannak/uaeu-space/services/pkg/azure/blobstorage"
	"github.com/osamashannak/uaeu-space/services/pkg/database"
	"github.com/osamashannak/uaeu-space/services/pkg/gateway"
	"github.com/osamashannak/uaeu-space/services/pkg/logging"
	"github.com/sethvargo/go-envconfig"
)

type Config struct {
	Port     string `env:"PORT"`
	Database database.Config
	Azure    blobstorage.Config
	Gateway  gateway.Config
	// UploadOrigins are the sites that may send files straight to storage.
	UploadOrigins []string `env:"UPLOAD_ORIGINS, default=https://spaceread.net"`
	// ScheduleSyncJob is the Cloud Run job that copies the class schedule, such as
	// "projects/p/locations/l/jobs/j". Without it, only the job's own timer runs it.
	ScheduleSyncJob string `env:"SCHEDULE_SYNC_JOB"`
}

func Setup(ctx context.Context) (*Config, error) {
	logger := logging.FromContext(ctx)

	var cfg Config
	err := envconfig.Process(ctx, &cfg)

	if err != nil {
		return nil, err
	}
	if err := cfg.Gateway.Validate(); err != nil {
		return nil, err
	}

	logger.Infow("configuration loaded", "port", cfg.Port, "db_host", cfg.Database.Host, "db_name", cfg.Database.Name)

	return &cfg, nil
}
