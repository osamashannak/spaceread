package account

import (
	"context"
	"errors"

	"github.com/osamashannak/uaeu-space/services/pkg/database"
	"github.com/osamashannak/uaeu-space/services/pkg/gateway"
	"github.com/osamashannak/uaeu-space/services/pkg/logging"
	"github.com/sethvargo/go-envconfig"
)

type Config struct {
	Port           string `env:"PORT"`
	GoogleClientID string `env:"GOOGLE_CLIENT_ID"`
	PasswordPepper string `env:"PASSWORD_PEPPER"`
	SiteURL        string `env:"SITE_URL, default=https://spaceread.net"`
	Email          EmailConfig
	Database       database.Config
	Gateway        gateway.Config
}

// EmailConfig says how to send email through Amazon SES. See pkg/googleaws for the role.
type EmailConfig struct {
	Bypass   bool   `env:"EMAIL_BYPASS, default=false"` // logs emails instead of sending them
	From     string `env:"EMAIL_FROM, default=SpaceRead <noreply@spaceread.net>"`
	Region   string `env:"EMAIL_AWS_REGION"`
	RoleARN  string `env:"EMAIL_AWS_ROLE_ARN"`
	Audience string `env:"EMAIL_AWS_AUDIENCE, default=spaceread-ses"`
}

func (c EmailConfig) Validate() error {
	if !c.Bypass && (c.Region == "" || c.RoleARN == "") {
		return errors.New("EMAIL_AWS_REGION and EMAIL_AWS_ROLE_ARN are required unless EMAIL_BYPASS is set")
	}
	return nil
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
	if err := cfg.Email.Validate(); err != nil {
		return nil, err
	}

	logger.Infow("configuration loaded", "port", cfg.Port, "db_host", cfg.Database.Host, "db_name", cfg.Database.Name)

	return &cfg, nil
}
