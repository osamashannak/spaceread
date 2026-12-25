package professor

import (
	"context"
	"errors"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	v1 "github.com/osamashannak/uaeu-space/services/internal/api/v1"
	"github.com/osamashannak/uaeu-space/services/pkg/cache"
)

func TestSummariesAreKeptByBrowsers(t *testing.T) {
	loads := 0
	server := &Server{summaryCache: cache.New[[]v1.ProfessorSummary](time.Hour)}
	handler := server.professorSummaries("university", strings.TrimSpace, func(_ context.Context, name string) ([]v1.ProfessorSummary, error) {
		loads++
		switch name {
		case "known":
			return []v1.ProfessorSummary{{Name: "Someone"}}, nil
		case "broken":
			return nil, errors.New("no database")
		}
		return []v1.ProfessorSummary{}, nil
	})

	for _, test := range []struct {
		query, cacheControl string
		status, loads       int
	}{
		{"?university=known", summaryCacheControl, 200, 1},
		{"?university=known", summaryCacheControl, 200, 1},
		// Not kept, so a professor's first reviews show up right away and an error can be retried.
		{"?university=unknown", "", 200, 2},
		{"?university=broken", "", 500, 3},
		{"", "", 400, 3},
	} {
		recorder := httptest.NewRecorder()
		handler.ServeHTTP(recorder, httptest.NewRequest("GET", "/professor/popular"+test.query, nil))
		if got := recorder.Header().Get("Cache-Control"); got != test.cacheControl || recorder.Code != test.status || loads != test.loads {
			t.Errorf("%q: Cache-Control %q, status %d, %d loads, want %q, %d, %d", test.query, got, recorder.Code, loads, test.cacheControl, test.status, test.loads)
		}
	}
}

func TestListsAboutOneUniversityAreKeptApart(t *testing.T) {
	server := &Server{summaryCache: cache.New[[]v1.ProfessorSummary](time.Hour)}
	get := func(path, name string) string {
		handler := server.professorSummaries("university", strings.TrimSpace, func(context.Context, string) ([]v1.ProfessorSummary, error) {
			return []v1.ProfessorSummary{{Name: name}}, nil
		})
		recorder := httptest.NewRecorder()
		handler.ServeHTTP(recorder, httptest.NewRequest("GET", path+"?university=known", nil))
		return recorder.Body.String()
	}

	get("/professor/popular", "Popular")
	if got := get("/professor/colleges", "Best in a college"); !strings.Contains(got, "Best in a college") {
		t.Errorf("got another list: %s", got)
	}
}
