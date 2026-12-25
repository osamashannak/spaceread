package professor

import (
	"context"
	"errors"
	"net/http/httptest"
	"reflect"
	"strings"
	"testing"
	"time"

	v1 "github.com/osamashannak/uaeu-space/services/internal/api/v1"
	"github.com/osamashannak/uaeu-space/services/pkg/cache"
)

func TestSummariesAreKeptByBrowsers(t *testing.T) {
	loads := 0
	lists := cache.New[[]v1.ProfessorSummary](time.Hour)
	handler := new(Server).professorSummaries(lists, "university", strings.TrimSpace, func(_ context.Context, name string) ([]v1.ProfessorSummary, error) {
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
	lists := cache.New[[]v1.ProfessorSummary](time.Hour)
	get := func(path, name string) string {
		handler := new(Server).professorSummaries(lists, "university", strings.TrimSpace, func(context.Context, string) ([]v1.ProfessorSummary, error) {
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

func TestOnlyAlternativesAreKeptForTwelveHours(t *testing.T) {
	server, err := NewServer(nil, nil, nil, nil, nil, nil, nil, nil, nil)
	if err != nil {
		t.Fatal(err)
	}
	routes := server.Routes()

	for _, test := range []struct{ path, query, lifetime string }{
		{"/professor/popular", "?university=1", "1h0m0s"},
		{"/professor/colleges", "?university=1", "1h0m0s"},
		{"/professor/teaching", "?course=1", "1h0m0s"},
		{"/professor/alternatives", "?email=1", "12h0m0s"},
	} {
		// Each cache answers with its own lifetime.
		for _, lists := range []*cache.Cache[[]v1.ProfessorSummary]{server.summaryCache, server.alternativeCache} {
			lifetime := time.Duration(reflect.ValueOf(lists).Elem().FieldByName("ttl").Int())
			lists.Set(test.path+":1", []v1.ProfessorSummary{{Name: lifetime.String()}})
		}
		recorder := httptest.NewRecorder()
		routes.ServeHTTP(recorder, httptest.NewRequest("GET", test.path+test.query, nil))
		if got := recorder.Body.String(); !strings.Contains(got, `"`+test.lifetime+`"`) {
			t.Errorf("%s: want a list kept for %s, got %s", test.path, test.lifetime, got)
		}
	}
}
