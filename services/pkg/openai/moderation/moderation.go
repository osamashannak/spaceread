// Package moderation is a small client for OpenAI's moderation endpoint.
//
// It returns the raw score of each category and leaves it to the caller to
// decide which scores are too high.
package moderation

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"time"
)

const (
	maxAttempts           = 2
	defaultAttemptTimeout = 4 * time.Second
	retryDelay            = 300 * time.Millisecond
	maxResponseSize       = 1 << 20
)

// ErrNoInput means there was neither text nor an image to check.
var ErrNoInput = errors.New("moderation: no text or image to check")

// Category is one of the harm types the endpoint scores.
type Category string

const (
	Harassment            Category = "harassment"
	HarassmentThreatening Category = "harassment/threatening"
	Hate                  Category = "hate"
	HateThreatening       Category = "hate/threatening"
	Illicit               Category = "illicit"
	IllicitViolent        Category = "illicit/violent"
	SelfHarm              Category = "self-harm"
	SelfHarmIntent        Category = "self-harm/intent"
	SelfHarmInstructions  Category = "self-harm/instructions"
	Sexual                Category = "sexual"
	SexualMinors          Category = "sexual/minors"
	Violence              Category = "violence"
	ViolenceGraphic       Category = "violence/graphic"
)

// Input is one item to check. Either field may be empty, but not both.
type Input struct {
	Text string
	// ImageURL is an https URL or a base64 data URL.
	ImageURL string
}

type Result struct {
	// Flagged is OpenAI's own verdict, using its own thresholds.
	Flagged bool
	// Scores run from 0 to 1. They are not probabilities, and are only
	// comparable within a category.
	Scores map[Category]float64
	// Model is the exact model version that answered.
	Model string
}

// APIError is a non-200 answer. It leaves out OpenAI's message, which can
// repeat part of the API key.
type APIError struct {
	StatusCode int
	Type       string
	Code       string
}

func (e *APIError) Error() string {
	return fmt.Sprintf("moderation: status %d (type %q, code %q)", e.StatusCode, e.Type, e.Code)
}

func (e *APIError) temporary() bool {
	// An account without quota also answers 429, but retrying cannot help.
	if e.Type == "insufficient_quota" || e.Code == "insufficient_quota" {
		return false
	}
	return e.StatusCode == http.StatusTooManyRequests || e.StatusCode >= 500
}

type Client struct {
	cfg        Config
	httpClient *http.Client
}

func New(cfg Config) *Client {
	if cfg.AttemptTimeout <= 0 {
		cfg.AttemptTimeout = defaultAttemptTimeout
	}
	return &Client{
		cfg: cfg,
		httpClient: &http.Client{
			// Never carry the API key or the text along to another address.
			CheckRedirect: func(*http.Request, []*http.Request) error {
				return http.ErrUseLastResponse
			},
		},
	}
}

type imageURL struct {
	URL string `json:"url"`
}

type inputPart struct {
	Type     string    `json:"type"`
	Text     string    `json:"text,omitempty"`
	ImageURL *imageURL `json:"image_url,omitempty"`
}

type requestBody struct {
	Model string      `json:"model"`
	Input []inputPart `json:"input"`
}

type responseBody struct {
	Model   string `json:"model"`
	Results []struct {
		Flagged        bool                 `json:"flagged"`
		CategoryScores map[Category]float64 `json:"category_scores"`
	} `json:"results"`
}

// Check scores the input, retrying once if the failure looks temporary. With
// Bypass set it returns an empty result without calling OpenAI.
func (c *Client) Check(ctx context.Context, input Input) (*Result, error) {
	var parts []inputPart
	if input.Text != "" {
		parts = append(parts, inputPart{Type: "text", Text: input.Text})
	}
	if input.ImageURL != "" {
		parts = append(parts, inputPart{Type: "image_url", ImageURL: &imageURL{URL: input.ImageURL}})
	}
	if len(parts) == 0 {
		return nil, ErrNoInput
	}

	if c.cfg.Bypass {
		return &Result{Scores: map[Category]float64{}}, nil
	}

	body, err := json.Marshal(requestBody{Model: c.cfg.Model, Input: parts})
	if err != nil {
		return nil, fmt.Errorf("moderation: encode request: %w", err)
	}

	for attempt := 1; ; attempt++ {
		result, err := c.send(ctx, body)
		if err == nil {
			return result, nil
		}

		var apiErr *APIError
		if errors.As(err, &apiErr) && !apiErr.temporary() {
			return nil, err
		}
		if attempt == maxAttempts || ctx.Err() != nil {
			return nil, err
		}

		select {
		case <-ctx.Done():
			return nil, err
		case <-time.After(retryDelay):
		}
	}
}

func (c *Client) send(ctx context.Context, body []byte) (*Result, error) {
	ctx, cancel := context.WithTimeout(ctx, c.cfg.AttemptTimeout)
	defer cancel()

	req, err := http.NewRequestWithContext(ctx, http.MethodPost, c.cfg.Endpoint, bytes.NewReader(body))
	if err != nil {
		return nil, fmt.Errorf("moderation: build request: %w", err)
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", "Bearer "+c.cfg.Key)

	resp, err := c.httpClient.Do(req)
	if err != nil {
		return nil, fmt.Errorf("moderation: send request: %w", err)
	}
	defer resp.Body.Close()

	raw, err := io.ReadAll(io.LimitReader(resp.Body, maxResponseSize))
	if err != nil {
		return nil, fmt.Errorf("moderation: read response: %w", err)
	}

	if resp.StatusCode != http.StatusOK {
		apiErr := &APIError{StatusCode: resp.StatusCode}
		var parsed struct {
			Error struct {
				Type string `json:"type"`
				Code any    `json:"code"`
			} `json:"error"`
		}
		if json.Unmarshal(raw, &parsed) == nil {
			apiErr.Type = parsed.Error.Type
			if parsed.Error.Code != nil {
				apiErr.Code = fmt.Sprint(parsed.Error.Code)
			}
		}
		return nil, apiErr
	}

	var parsed responseBody
	if err := json.Unmarshal(raw, &parsed); err != nil {
		return nil, fmt.Errorf("moderation: decode response: %w", err)
	}
	// Without scores the answer says nothing, so it must not pass as clean.
	if len(parsed.Results) == 0 || len(parsed.Results[0].CategoryScores) == 0 {
		return nil, errors.New("moderation: response has no scores")
	}

	return &Result{
		Flagged: parsed.Results[0].Flagged,
		Scores:  parsed.Results[0].CategoryScores,
		Model:   parsed.Model,
	}, nil
}
