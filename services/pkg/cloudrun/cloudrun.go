// Package cloudrun starts Cloud Run jobs from other Google Cloud workloads.
package cloudrun

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strings"
)

const (
	tokenURL = "http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token"
	apiURL   = "https://run.googleapis.com/v2/"
)

// Client starts jobs as the service account that the workload runs as.
type Client struct {
	http     *http.Client
	tokenURL string
	apiURL   string
}

func New() *Client {
	return &Client{http: http.DefaultClient, tokenURL: tokenURL, apiURL: apiURL}
}

// Run starts a job and returns without waiting for it to finish. The job's name
// looks like "projects/p/locations/l/jobs/j".
func (c *Client) Run(ctx context.Context, job string) error {
	request, err := http.NewRequestWithContext(ctx, http.MethodGet, c.tokenURL, nil)
	if err != nil {
		return err
	}
	request.Header.Set("Metadata-Flavor", "Google")
	var token struct {
		AccessToken string `json:"access_token"`
	}
	if err := c.do(request, &token); err != nil {
		return fmt.Errorf("get google access token: %w", err)
	}

	request, err = http.NewRequestWithContext(ctx, http.MethodPost, c.apiURL+job+":run", strings.NewReader("{}"))
	if err != nil {
		return err
	}
	request.Header.Set("Authorization", "Bearer "+token.AccessToken)
	request.Header.Set("Content-Type", "application/json")
	if err := c.do(request, nil); err != nil {
		return fmt.Errorf("run %s: %w", job, err)
	}
	return nil
}

func (c *Client) do(request *http.Request, result any) error {
	response, err := c.http.Do(request)
	if err != nil {
		return err
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusOK {
		return fmt.Errorf("status %d", response.StatusCode)
	}
	if result == nil {
		return nil
	}
	return json.NewDecoder(io.LimitReader(response.Body, 64<<10)).Decode(result)
}
