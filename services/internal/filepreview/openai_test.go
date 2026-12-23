package filepreview

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/osamashannak/uaeu-space/services/pkg/openai/moderation"
)

func TestOpenAIScorer(t *testing.T) {
	status, answer := http.StatusOK, `{"model": "m", "results": [{"flagged": true, "category_scores": {"sexual": 0.8}}]}`
	var body string
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		sent, _ := io.ReadAll(r.Body)
		body = string(sent)
		w.WriteHeader(status)
		_, _ = io.WriteString(w, answer)
	}))
	defer server.Close()
	scorer := OpenAIScorer{Client: moderation.New(moderation.Config{Key: "k", Endpoint: server.URL, Model: "m"})}
	scores, err := scorer.Score(context.Background(), Page{Text: "words", Image: []byte("abc"), ImageType: "image/png"})
	if err != nil || scores["sexual"] != 0.8 {
		t.Errorf("scores = %v, %v", scores, err)
	}
	if !json.Valid([]byte(body)) || !strings.Contains(body, "data:image/png;base64,YWJj") || !strings.Contains(body, "words") {
		t.Errorf("sent %s", body)
	}

	for _, test := range []struct {
		status            int
		answer            string
		busy, unavailable bool
	}{
		{http.StatusBadRequest, `{}`, false, false},
		{http.StatusTooManyRequests, `{"error": {"type": "requests"}}`, true, false},
		{http.StatusTooManyRequests, `{"error": {"type": "insufficient_quota"}}`, false, true},
		{http.StatusUnauthorized, `{}`, false, true},
		{http.StatusInternalServerError, `{}`, false, true},
	} {
		status, answer = test.status, test.answer
		_, err := scorer.Score(context.Background(), Page{Text: "words"})
		if err == nil || errors.Is(err, ErrBusy) != test.busy || errors.Is(err, ErrUnavailable) != test.unavailable {
			t.Errorf("status %d %s: err = %v", test.status, test.answer, err)
		}
	}
	for category := range Thresholds {
		if category == "" {
			t.Error("a threshold has no category")
		}
	}
}
