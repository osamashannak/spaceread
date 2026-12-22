package moderation

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

const okBody = `{"model":"omni-moderation-test","results":[{"flagged":true,"category_scores":{"harassment":0.9,"hate":0.1}}]}`

type reply struct {
	status int
	body   string
}

// serve answers with each reply in turn, repeating the last one.
func serve(t *testing.T, replies ...reply) (*Client, *[]requestBody) {
	t.Helper()
	var got []requestBody
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if auth := r.Header.Get("Authorization"); auth != "Bearer test-key" {
			t.Errorf("Authorization = %q", auth)
		}
		var body requestBody
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			t.Errorf("decode request: %v", err)
		}
		got = append(got, body)
		next := replies[min(len(got), len(replies))-1]
		w.WriteHeader(next.status)
		_, _ = w.Write([]byte(next.body))
	}))
	t.Cleanup(srv.Close)
	return New(Config{Key: "test-key", Endpoint: srv.URL, Model: "test-model"}), &got
}

func TestCheckReturnsScores(t *testing.T) {
	client, got := serve(t, reply{200, okBody})

	result, err := client.Check(context.Background(), Input{Text: "نص", ImageURL: "https://example.com/a.png"})
	if err != nil {
		t.Fatal(err)
	}
	if !result.Flagged || result.Scores[Harassment] != 0.9 || result.Model != "omni-moderation-test" {
		t.Errorf("unexpected result: %+v", result)
	}

	sent := (*got)[0]
	if sent.Model != "test-model" || len(sent.Input) != 2 || sent.Input[0].Text != "نص" ||
		sent.Input[1].ImageURL.URL != "https://example.com/a.png" {
		t.Errorf("unexpected request: %+v", sent)
	}
}

func TestCheckRetries(t *testing.T) {
	tests := map[string]struct {
		replies   []reply
		wantCalls int
		wantErr   bool
	}{
		"server error then success": {[]reply{{500, ``}, {200, okBody}}, 2, false},
		"rate limit then success":   {[]reply{{429, `{"error":{"type":"requests","code":"rate_limit_exceeded"}}`}, {200, okBody}}, 2, false},
		"keeps failing":             {[]reply{{503, ``}}, 2, true},
		"no quota":                  {[]reply{{429, `{"error":{"type":"insufficient_quota","code":"insufficient_quota"}}`}}, 1, true},
		"bad key":                   {[]reply{{401, `{"error":{"type":"invalid_request_error","code":"invalid_api_key"}}`}}, 1, true},
		"no scores":                 {[]reply{{200, `{"results":[]}`}}, 2, true},
	}
	for name, tt := range tests {
		t.Run(name, func(t *testing.T) {
			client, got := serve(t, tt.replies...)
			result, err := client.Check(context.Background(), Input{Text: "text"})
			if (err != nil) != tt.wantErr {
				t.Fatalf("err = %v, wantErr %v", err, tt.wantErr)
			}
			if err != nil && result != nil {
				t.Errorf("got a result along with an error: %+v", result)
			}
			if len(*got) != tt.wantCalls {
				t.Errorf("made %d calls, want %d", len(*got), tt.wantCalls)
			}
		})
	}
}

func TestErrorLeavesOutMessage(t *testing.T) {
	client, _ := serve(t, reply{401, `{"error":{"message":"Incorrect API key provided: sk-ab**yz","type":"invalid_request_error","code":"invalid_api_key"}}`})

	_, err := client.Check(context.Background(), Input{Text: "text"})
	var apiErr *APIError
	if !errors.As(err, &apiErr) || apiErr.Code != "invalid_api_key" {
		t.Fatalf("err = %v", err)
	}
	if strings.Contains(err.Error(), "sk-") {
		t.Errorf("error repeats the key: %v", err)
	}
}

func TestCheckWithoutCalling(t *testing.T) {
	client, got := serve(t, reply{200, okBody})
	if _, err := client.Check(context.Background(), Input{}); !errors.Is(err, ErrNoInput) {
		t.Errorf("err = %v, want ErrNoInput", err)
	}

	client.cfg.Bypass = true
	result, err := client.Check(context.Background(), Input{Text: "text"})
	if err != nil || result.Flagged || len(result.Scores) != 0 {
		t.Errorf("bypass returned %+v, %v", result, err)
	}
	if len(*got) != 0 {
		t.Errorf("made %d calls, want 0", len(*got))
	}
}

func TestValidate(t *testing.T) {
	if err := (Config{}).Validate(); err == nil {
		t.Error("missing key was accepted")
	}
	if err := (Config{Bypass: true}).Validate(); err != nil {
		t.Errorf("bypass without a key was refused: %v", err)
	}
}

func TestAttemptTimeout(t *testing.T) {
	release := make(chan struct{})
	srv := httptest.NewServer(http.HandlerFunc(func(http.ResponseWriter, *http.Request) { <-release }))
	defer srv.Close()
	defer close(release)

	client := New(Config{Key: "test-key", Endpoint: srv.URL, AttemptTimeout: 20 * time.Millisecond})
	if _, err := client.Check(context.Background(), Input{Text: "text"}); !errors.Is(err, context.DeadlineExceeded) {
		t.Errorf("err = %v, want deadline exceeded", err)
	}
	if got := New(Config{}).cfg.AttemptTimeout; got != defaultAttemptTimeout {
		t.Errorf("default timeout = %v", got)
	}
}
