package professor

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"sync"
	"testing"
	"time"

	v1 "github.com/osamashannak/uaeu-space/services/internal/api/v1"
	"github.com/osamashannak/uaeu-space/services/pkg/utils"
)

const replyNamePath = "/comment/reply/name?reviewId=972401"

func newReplyNameSite(t *testing.T) *testSite {
	t.Helper()
	site := newTestSite(t)
	site.professor("names", true)
	site.exec(`INSERT INTO professor.review (id, score, positive, content, professor_email) VALUES (972401, 5, true, 'Review', 'names@hidden.test')`)
	// The first request starts the visitor's session.
	site.send("GET", "/professor?email=names@hidden.test", nil)
	return site
}

// waitingForReplyNames returns once this many statements wait for a lock on the names.
func (s *testSite) waitingForReplyNames(want int) {
	s.t.Helper()
	for range 500 {
		var waiting int
		if err := s.pool.QueryRow(context.Background(), `SELECT count(*) FROM pg_locks WHERE NOT granted AND relation = 'professor.reply_name'::regclass`).Scan(&waiting); err != nil {
			s.t.Fatal(err)
		}
		if waiting >= want {
			return
		}
		time.Sleep(10 * time.Millisecond)
	}
	s.t.Fatalf("%d requests never got to the names", want)
}

// getReplyName is like send, but stops waiting for an answer after a while. It returns an empty name
// when the answer is an error.
func (s *testSite) getReplyName(ctx context.Context) (status int, name string) {
	request := httptest.NewRequest("GET", replyNamePath, nil).WithContext(ctx)
	target, _ := http.NewRequest("GET", s.url, nil)
	for _, cookie := range s.client.Jar.Cookies(target.URL) {
		request.AddCookie(cookie)
	}
	recorder := httptest.NewRecorder()
	done := make(chan struct{})
	go func() {
		defer close(done)
		s.server.Routes().ServeHTTP(recorder, request)
	}()
	select {
	case <-done:
	case <-time.After(10 * time.Second):
		return 0, ""
	}
	var response v1.ReplyNameResponse
	_ = json.Unmarshal(recorder.Body.Bytes(), &response)
	return recorder.Code, response.Name
}

func TestTwoTabsGetTheSameReplyName(t *testing.T) {
	ctx := context.Background()
	site := newReplyNameSite(t)

	// Names can be read but not saved, until both tabs have seen that there's none.
	tx, err := site.pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback(ctx)
	if _, err := tx.Exec(ctx, `LOCK TABLE professor.reply_name IN SHARE MODE`); err != nil {
		t.Fatal(err)
	}
	var names [2]string
	var wait sync.WaitGroup
	for i := range names {
		wait.Add(1)
		go func() {
			defer wait.Done()
			_, names[i] = site.getReplyName(ctx)
		}()
	}
	site.waitingForReplyNames(2)
	if err := tx.Rollback(ctx); err != nil {
		t.Fatal(err)
	}
	wait.Wait()
	if names[0] == "" || names[0] != names[1] {
		t.Errorf("got %q and %q, want one name", names[0], names[1])
	}
}

func TestReplyNamesThatAreTaken(t *testing.T) {
	ctx := context.Background()
	site := newReplyNameSite(t)
	const session = 1

	saved, err := site.server.db.SaveReplyName(ctx, 972401, session, nil, "GoodYear")
	if err != nil || saved != "GoodYear" {
		t.Fatalf("got %q, %v", saved, err)
	}
	if saved, err = site.server.db.SaveReplyName(ctx, 972401, session+1, nil, "GoodYear"); err != nil || saved != "" {
		t.Errorf("someone else's name: got %q, %v", saved, err)
	}
	if saved, err = site.server.db.SaveReplyName(ctx, 972401, session, nil, "NewWay"); err != nil || saved != "GoodYear" {
		t.Errorf("a second name: got %q, %v, want the first", saved, err)
	}

	// Every name is taken, which has to end in an error.
	taken := map[string]bool{"GoodYear": true}
	var names []string
	for repeats := 0; repeats < 100_000; repeats++ {
		if name := utils.GenerateAuthorName(); !taken[name] {
			taken[name], repeats = true, 0
			names = append(names, name)
		}
	}
	site.exec(`INSERT INTO professor.reply_name (review_id, session_id, name) SELECT 972401, 10 + n, name FROM unnest($1::text[]) WITH ORDINALITY AS t(name, n)`, names)
	if status, name := site.getReplyName(ctx); status != http.StatusInternalServerError {
		t.Errorf("without a free name: got %d %q", status, name)
	}

	// With one name in five taken, a few of these visits get a taken one first.
	site.exec(`DELETE FROM professor.reply_name WHERE review_id = 972401 AND session_id % 5 <> 0`)
	for range 20 {
		status, name := site.getReplyName(ctx)
		if status != http.StatusOK || name == "" {
			t.Fatalf("with free names: got %d %q", status, name)
		}
		site.exec(`DELETE FROM professor.reply_name WHERE review_id = 972401 AND name = $1`, name)
	}
}

func TestReplyNameOfACancelledRequest(t *testing.T) {
	ctx := context.Background()
	site := newReplyNameSite(t)
	tx, err := site.pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback(ctx)
	if _, err := tx.Exec(ctx, `LOCK TABLE professor.reply_name IN SHARE MODE`); err != nil {
		t.Fatal(err)
	}

	request, cancel := context.WithCancel(ctx)
	go func() {
		site.waitingForReplyNames(1)
		cancel()
	}()
	if status, name := site.getReplyName(request); status != http.StatusInternalServerError {
		t.Errorf("got %d %q", status, name)
	}
}
