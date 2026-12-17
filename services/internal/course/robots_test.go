package course

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/osamashannak/uaeu-space/services/pkg/gateway"
)

func TestRobotsTxtBlocksOnlyFileEndpoints(t *testing.T) {
	routes := (&Server{gateway: &gateway.Gateway{}}).Routes()

	recorder := httptest.NewRecorder()
	routes.ServeHTTP(recorder, httptest.NewRequest(http.MethodGet, "/robots.txt", nil))

	if recorder.Code != http.StatusOK {
		t.Fatalf("status = %d, want 200", recorder.Code)
	}
	if got := recorder.Header().Get("Content-Type"); got != "text/plain; charset=utf-8" {
		t.Fatalf("Content-Type = %q", got)
	}

	body := recorder.Body.String()
	for _, want := range []string{"User-agent: *", "Disallow: /course/download", "Disallow: /course/preview"} {
		if !strings.Contains(body, want) {
			t.Errorf("robots.txt missing %q:\n%s", want, body)
		}
	}
	// Google renders course pages through these endpoints, so they must stay crawlable.
	for _, path := range []string{"/course\n", "/course/list"} {
		if strings.Contains(body, "Disallow: "+path) {
			t.Errorf("robots.txt must not disallow %q:\n%s", strings.TrimSpace(path), body)
		}
	}
	if strings.Contains(body, "Disallow: /\n") {
		t.Errorf("robots.txt must not disallow the whole API:\n%s", body)
	}
}
