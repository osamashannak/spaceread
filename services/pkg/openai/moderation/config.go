package moderation

import (
	"errors"
	"time"
)

type Config struct {
	Key      string `env:"OPENAI_API_KEY" json:"-"`
	Endpoint string `env:"OPENAI_MODERATION_ENDPOINT, default=https://api.openai.com/v1/moderations"`
	Model    string `env:"OPENAI_MODERATION_MODEL, default=omni-moderation-latest"`
	// AttemptTimeout limits each of the two attempts, not both together.
	AttemptTimeout time.Duration `env:"OPENAI_MODERATION_ATTEMPT_TIMEOUT, default=4s"`
	// Bypass skips the check, for local development without a key.
	Bypass bool `env:"OPENAI_MODERATION_BYPASS, default=false"`
}

func (c Config) Validate() error {
	if !c.Bypass && c.Key == "" {
		return errors.New("OPENAI_API_KEY is required unless OPENAI_MODERATION_BYPASS is set")
	}
	return nil
}
