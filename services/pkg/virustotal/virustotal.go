// Package virustotal is a small client for the VirusTotal v3 file API.
//
// Files sent with Upload are shared with VirusTotal and its security partners.
package virustotal

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"mime/multipart"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"time"
)

// Larger files must be sent to a one-time upload URL.
const maxDirectUploadSize = 32 << 20

const maxResponseSize = 8 << 20

var (
	// ErrQuotaExceeded means no more requests can be made in this run.
	ErrQuotaExceeded = errors.New("virustotal request quota exceeded")
	// ErrNotFound means VirusTotal no longer knows the analysis.
	ErrNotFound = errors.New("virustotal analysis not found")
)

// Stats counts engine verdicts. The keys match VirusTotal's own names.
type Stats struct {
	Malicious        int `json:"malicious"`
	Suspicious       int `json:"suspicious"`
	Undetected       int `json:"undetected"`
	Harmless         int `json:"harmless"`
	Timeout          int `json:"timeout"`
	ConfirmedTimeout int `json:"confirmed-timeout"`
	Failure          int `json:"failure"`
	TypeUnsupported  int `json:"type-unsupported"`
}

// Verdicts is the number of engines that actually judged the file.
func (s Stats) Verdicts() int {
	return s.Malicious + s.Suspicious + s.Undetected + s.Harmless
}

type Client struct {
	cfg        Config
	httpClient *http.Client

	mu       sync.Mutex
	used     int
	nextSlot time.Time
}

func New(cfg Config, httpClient *http.Client) *Client {
	cfg.Endpoint = strings.TrimRight(cfg.Endpoint, "/")
	// Go would forward the API key header when following a redirect.
	noRedirects := *httpClient
	noRedirects.CheckRedirect = func(*http.Request, []*http.Request) error {
		return http.ErrUseLastResponse
	}
	return &Client{cfg: cfg, httpClient: &noRedirects}
}

// Remaining is how many requests this client may still make.
func (c *Client) Remaining() int {
	c.mu.Lock()
	defer c.mu.Unlock()
	return max(c.cfg.RequestLimit-c.used, 0)
}

// UploadCost is how many requests Upload makes for a file of this size.
func UploadCost(size int) int {
	if size > maxDirectUploadSize {
		return 2
	}
	return 1
}

// Upload sends a file for analysis and returns the analysis ID.
// The name sent is generic so student file names are not shared.
func (c *Client) Upload(ctx context.Context, extension string, contents []byte) (string, error) {
	target := c.cfg.Endpoint + "/files"
	if len(contents) > maxDirectUploadSize {
		var response struct {
			Data string `json:"data"`
		}
		if err := c.do(ctx, http.MethodGet, c.cfg.Endpoint+"/files/upload_url", "", nil, &response); err != nil {
			return "", fmt.Errorf("get upload url: %w", err)
		}
		if err := c.checkUploadURL(response.Data); err != nil {
			return "", err
		}
		target = response.Data
	}

	var body bytes.Buffer
	writer := multipart.NewWriter(&body)
	part, err := writer.CreateFormFile("file", "file"+extension)
	if err != nil {
		return "", err
	}
	if _, err := part.Write(contents); err != nil {
		return "", err
	}
	if err := writer.Close(); err != nil {
		return "", err
	}

	var response struct {
		Data struct {
			ID string `json:"id"`
		} `json:"data"`
	}
	if err := c.do(ctx, http.MethodPost, target, writer.FormDataContentType(), body.Bytes(), &response); err != nil {
		return "", fmt.Errorf("upload file: %w", err)
	}
	if response.Data.ID == "" {
		return "", errors.New("upload file: response has no analysis id")
	}
	return response.Data.ID, nil
}

// Analysis returns the verdict counts, or done=false while it is still running.
func (c *Client) Analysis(ctx context.Context, id string) (stats Stats, done bool, err error) {
	var response struct {
		Data struct {
			Attributes struct {
				Status string `json:"status"`
				Stats  Stats  `json:"stats"`
			} `json:"attributes"`
		} `json:"data"`
	}
	err = c.do(ctx, http.MethodGet, c.cfg.Endpoint+"/analyses/"+url.PathEscape(id), "", nil, &response)
	if err != nil {
		return Stats{}, false, fmt.Errorf("get analysis: %w", err)
	}
	attributes := response.Data.Attributes
	return attributes.Stats, attributes.Status == "completed", nil
}

// The API key and the file go to this URL, so never follow it to another site.
func (c *Client) checkUploadURL(raw string) error {
	target, err := url.Parse(raw)
	if err != nil {
		return errors.New("virustotal returned an invalid upload url")
	}
	endpoint, err := url.Parse(c.cfg.Endpoint)
	if err != nil {
		return err
	}
	sameHost := target.Host == endpoint.Host && target.Scheme == endpoint.Scheme
	virusTotalHost := target.Scheme == "https" &&
		(target.Hostname() == "virustotal.com" || strings.HasSuffix(target.Hostname(), ".virustotal.com"))
	if !sameHost && !virusTotalHost {
		return fmt.Errorf("virustotal returned an upload url on an unexpected host %q", target.Host)
	}
	return nil
}

func (c *Client) do(ctx context.Context, method, target, contentType string, body []byte, output any) error {
	if err := c.waitForSlot(ctx); err != nil {
		return err
	}

	request, err := http.NewRequestWithContext(ctx, method, target, bytes.NewReader(body))
	if err != nil {
		return err
	}
	request.Header.Set("x-apikey", c.cfg.APIKey)
	request.Header.Set("Accept", "application/json")
	if contentType != "" {
		request.Header.Set("Content-Type", contentType)
	}

	response, err := c.httpClient.Do(request)
	if err != nil {
		return err
	}
	defer response.Body.Close()

	switch response.StatusCode {
	case http.StatusOK:
	case http.StatusTooManyRequests:
		c.exhaust()
		return ErrQuotaExceeded
	case http.StatusNotFound:
		return ErrNotFound
	default:
		return fmt.Errorf("unexpected status %d", response.StatusCode)
	}
	return json.NewDecoder(io.LimitReader(response.Body, maxResponseSize)).Decode(output)
}

func (c *Client) waitForSlot(ctx context.Context) error {
	c.mu.Lock()
	if c.used >= c.cfg.RequestLimit {
		c.mu.Unlock()
		return ErrQuotaExceeded
	}
	c.used++
	now := time.Now()
	slot := now
	if c.nextSlot.After(now) {
		slot = c.nextSlot
	}
	c.nextSlot = slot.Add(c.cfg.RequestInterval)
	c.mu.Unlock()

	timer := time.NewTimer(time.Until(slot))
	defer timer.Stop()
	select {
	case <-ctx.Done():
		return ctx.Err()
	case <-timer.C:
		return nil
	}
}

func (c *Client) exhaust() {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.used = c.cfg.RequestLimit
}
