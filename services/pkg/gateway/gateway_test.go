package gateway

import (
	"context"
	"net/http"
	"net/http/httptest"
	"slices"
	"testing"

	"github.com/osamashannak/uaeu-space/services/pkg/authsession"
)

func TestIsBot(t *testing.T) {
	bots := []string{
		"Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Safari/537.36 (compatible; meta-externalagent/1.1 (+https://developers.facebook.com/docs/sharing/webmasters/crawler))",
		"Mozilla/5.0 (compatible; AhrefsBot/7.0; +http://ahrefs.com/robot/)",
		"Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm) Chrome/116.0.1938.76 Safari/537.36",
		"meta-externalfetcher/1.1",
		"Mozilla/5.0 (Linux; Android 5.0) AppleWebKit/537.36 (KHTML, like Gecko) Mobile Safari/537.36 (compatible; Bytespider; spider-feedback@bytedance.com)",
		"Twitterbot/1.0",
	}
	for _, ua := range bots {
		if !isBot(ua) {
			t.Errorf("not recognised as a bot: %s", ua)
		}
	}

	people := []string{
		"",
		"Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1",
		"Mozilla/5.0 (Linux; Android 11; CUBOT X50) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36",
		"Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/FBIOS;FBAV/500.0.0.0]",
		"Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 380.0.0.0",
	}
	for _, ua := range people {
		if isBot(ua) {
			t.Errorf("wrongly treated as a bot: %s", ua)
		}
	}
}

type fakeStore struct {
	authsession.SessionStore
	recovered []int64
}

func (s *fakeStore) RecoverSession(_ context.Context, id int64, _, _, _ string) error {
	s.recovered = append(s.recovered, id)
	return nil
}

// Visits are erased after a while, but a browser keeps its cookie for longer.
func TestSendingRecoversTheVisit(t *testing.T) {
	store := &fakeStore{}
	g := New(store, nil, Config{SessionCookieName: "gid", CSRFCookieName: "sr_c", CookieMaxAgeDays: 1, JWTSecret: "test", CSRFSecret: "test"}, nil)
	token, err := g.generateJWT(42)
	if err != nil {
		t.Fatal(err)
	}

	for _, method := range []string{http.MethodGet, http.MethodPost} {
		var session int64
		handler := g.Middleware(http.HandlerFunc(func(_ http.ResponseWriter, r *http.Request) {
			if profile, ok := g.GetProfile(r.Context()); ok {
				session = profile.SessionId
			}
		}))
		r := httptest.NewRequest(method, "/", nil)
		r.AddCookie(&http.Cookie{Name: "gid", Value: token})
		handler.ServeHTTP(httptest.NewRecorder(), r)
		if session != 42 {
			t.Errorf("%s: session is %d, want 42", method, session)
		}
	}
	if !slices.Equal(store.recovered, []int64{42}) {
		t.Errorf("recovered %v, want only the visit that sent something", store.recovered)
	}
}
