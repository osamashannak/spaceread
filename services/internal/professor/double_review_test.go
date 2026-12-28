package professor

import (
	"context"
	"net/http"
	"net/http/cookiejar"
	"strings"
	"sync"
	"testing"

	"github.com/osamashannak/uaeu-space/services/pkg/authutil"
	"github.com/osamashannak/uaeu-space/services/pkg/openai/moderation"
)

// meetingModerator answers once this many reviews are being checked at the same time.
type meetingModerator struct{ wait sync.WaitGroup }

func (m *meetingModerator) Check(context.Context, moderation.Input) (*moderation.Result, error) {
	m.wait.Done()
	m.wait.Wait()
	return &moderation.Result{}, nil
}

func TestReviewsSentAtOnceAreSavedOnce(t *testing.T) {
	site := newTestSite(t)
	site.professor("double", true)
	site.professor("other", true)
	page := "/professor?email=double@hidden.test"

	cleanUp := func() {
		site.exec(`DELETE FROM account.login_session WHERE user_id = 972501`)
		site.exec(`DELETE FROM account."user" WHERE id = 972501`)
	}
	cleanUp()
	t.Cleanup(cleanUp)
	site.exec(`INSERT INTO account."user" (id, username, primary_email) VALUES (972501, 'double_review', 'double@review.test')`)

	visitor := func(token string) *http.Client {
		t.Helper()
		jar, _ := cookiejar.New(nil)
		site.client = &http.Client{Jar: jar}
		site.send("GET", page, nil)
		if token != "" {
			hash, err := authutil.HashToken(token)
			if err != nil {
				t.Fatal(err)
			}
			site.exec(`INSERT INTO account.login_session (id, user_id, session_id, token_hash, expires_at)
				SELECT max(id), 972501, max(id), $1, now() + INTERVAL '1 hour' FROM account.session`, hash)
			request, _ := http.NewRequest("GET", site.url, nil)
			jar.SetCookies(request.URL, []*http.Cookie{{Name: "aid", Value: token}})
		}
		return site.client
	}
	anonymous, phone, laptop := visitor(""), visitor("phone"), visitor("laptop")

	for _, test := range []struct {
		name     string
		visitors []*http.Client
		saved    int
	}{
		{"one visitor", []*http.Client{anonymous, anonymous, anonymous}, 1},
		{"one user on two devices", []*http.Client{phone, laptop, phone, laptop}, 1},
		{"two visitors", []*http.Client{anonymous, phone}, 2},
	} {
		t.Run(test.name, func(t *testing.T) {
			site.t = t
			site.exec(`DELETE FROM professor.review WHERE professor_email = 'double@hidden.test'`)
			check := &meetingModerator{}
			check.wait.Add(len(test.visitors))
			site.server.moderation = check

			var wait sync.WaitGroup
			var mutex sync.Mutex
			saved := 0
			for _, client := range test.visitors {
				wait.Add(1)
				go func() {
					defer wait.Done()
					visitor := *site
					visitor.client = client
					status, body := visitor.send("POST", "/comment", map[string]any{
						"text": "A useful review of the course.", "score": 5, "positive": true,
						"professor_email": "double@hidden.test", "recaptcha_token": "token",
					})
					mutex.Lock()
					defer mutex.Unlock()
					if status == http.StatusCreated {
						saved++
					} else if status != http.StatusBadRequest || !strings.Contains(body, `"you have already reviewed this professor"`) {
						t.Errorf("got %d %s", status, body)
					}
				}()
			}
			wait.Wait()
			var stored int
			if err := site.pool.QueryRow(context.Background(), `SELECT count(*) FROM professor.review WHERE professor_email = 'double@hidden.test'`).Scan(&stored); err != nil {
				t.Fatal(err)
			}
			if saved != test.saved || stored != test.saved {
				t.Errorf("%d answered as saved and %d stored, want %d", saved, stored, test.saved)
			}
		})
	}

	site.t = t

	// It's still possible to review someone else.
	site.client = anonymous
	site.server.moderation = &fakeModerator{result: &moderation.Result{}}
	if status, body := site.send("POST", "/comment", map[string]any{
		"text": "A useful review of the course.", "score": 5, "positive": true,
		"professor_email": "other@hidden.test", "recaptcha_token": "token",
	}); status != http.StatusCreated {
		t.Errorf("another professor: got %d %s", status, body)
	}
}
