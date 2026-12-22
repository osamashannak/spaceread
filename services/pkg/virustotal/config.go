package virustotal

import "time"

// Config defaults match the free public API: 4 requests a minute, 500 a day.
// The daily default leaves some room for manual lookups with the same key.
type Config struct {
	APIKey          string        `env:"VIRUSTOTAL_API_KEY, required" json:"-"`
	Endpoint        string        `env:"VIRUSTOTAL_ENDPOINT, default=https://www.virustotal.com/api/v3"`
	RequestInterval time.Duration `env:"VIRUSTOTAL_REQUEST_INTERVAL, default=16s"`
	RequestLimit    int           `env:"VIRUSTOTAL_REQUEST_LIMIT, default=450"`
}
