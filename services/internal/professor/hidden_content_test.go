package professor

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/http/cookiejar"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	v1 "github.com/osamashannak/uaeu-space/services/internal/api/v1"
	profdb "github.com/osamashannak/uaeu-space/services/internal/professor/database"
	authsessionstore "github.com/osamashannak/uaeu-space/services/pkg/authsession/postgres"
	"github.com/osamashannak/uaeu-space/services/pkg/azure/blobstorage"
	"github.com/osamashannak/uaeu-space/services/pkg/database"
	"github.com/osamashannak/uaeu-space/services/pkg/gateway"
	"github.com/osamashannak/uaeu-space/services/pkg/openai/moderation"
	"github.com/osamashannak/uaeu-space/services/pkg/snowflake"
)

type passingRecaptcha struct{}

func (passingRecaptcha) Verify(context.Context, string, string, string) (bool, error) {
	return true, nil
}

// testSite is the whole service with an empty database, seen by one visitor.
type testSite struct {
	t      *testing.T
	server *Server
	pool   *pgxpool.Pool
	url    string
	client *http.Client
}

func newTestSite(t *testing.T) *testSite {
	t.Helper()
	url := os.Getenv("TEST_DATABASE_URL")
	if url == "" {
		t.Skip("TEST_DATABASE_URL is not set")
	}
	config, err := pgxpool.ParseConfig(url)
	if err != nil {
		t.Fatal(err)
	}
	config.ConnConfig.DefaultQueryExecMode = pgx.QueryExecModeSimpleProtocol
	pool, err := pgxpool.NewWithConfig(context.Background(), config)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)

	t.Setenv("AZURE_STORAGE_ACCOUNT", "photos")
	t.Setenv("AZURE_STORAGE_ACCESS_KEY", base64.StdEncoding.EncodeToString([]byte("test")))
	storage, err := blobstorage.New("attachments")
	if err != nil {
		t.Fatal(err)
	}

	db := &database.DB{Pool: pool}
	sessions, generator := authsessionstore.New(db), snowflake.New(1)
	server, err := NewServer(profdb.New(db, profdb.WithAttachmentURLFormatter(storage.TemporaryURL)), generator, nil, nil, nil, nil, storage,
		gateway.New(sessions, generator, gateway.Config{
			SessionCookieName: "gid", AuthCookieName: "aid", CSRFCookieName: "csrf",
			CookieMaxAgeDays: 1, JWTSecret: "test", CSRFSecret: "test",
		}, sessions), nil)
	if err != nil {
		t.Fatal(err)
	}
	server.recaptcha = passingRecaptcha{}
	server.moderation = &fakeModerator{result: &moderation.Result{}}

	web := httptest.NewServer(server.Routes())
	t.Cleanup(web.Close)
	jar, _ := cookiejar.New(nil)
	site := &testSite{t: t, server: server, pool: pool, url: web.URL, client: &http.Client{Jar: jar}}

	cleanUp := func() {
		site.exec(`DELETE FROM moderation.action_log WHERE target_id LIKE '%@hidden.test'`)
		site.exec(`DELETE FROM professor.review_report WHERE review_id IN (SELECT id FROM professor.review WHERE professor_email LIKE '%@hidden.test')`)
		site.exec(`DELETE FROM professor.review_rating WHERE review_id IN (SELECT id FROM professor.review WHERE professor_email LIKE '%@hidden.test')`)
		site.exec(`DELETE FROM professor.review_reply WHERE review_id IN (SELECT id FROM professor.review WHERE professor_email LIKE '%@hidden.test')`)
		site.exec(`DELETE FROM professor.review_translation WHERE review_id BETWEEN 972000 AND 972999`)
		site.exec(`DELETE FROM professor.review WHERE professor_email LIKE '%@hidden.test'`)
		site.exec(`DELETE FROM professor.review_attachment WHERE id BETWEEN 972000 AND 972999`)
		site.exec(`DELETE FROM professor.professor WHERE email LIKE '%@hidden.test'`)
	}
	cleanUp()
	t.Cleanup(cleanUp)
	return site
}

func (s *testSite) exec(sql string, args ...any) {
	s.t.Helper()
	if _, err := s.pool.Exec(context.Background(), sql, args...); err != nil {
		s.t.Fatal(err)
	}
}

func (s *testSite) professor(name string, visible bool) {
	s.t.Helper()
	s.exec(`INSERT INTO professor.professor (email, name, college, university, visible) VALUES ($1, $2, 'College', 'Hidden University', $3)`,
		name+"@hidden.test", name, visible)
}

// send returns the status and the body.
func (s *testSite) send(method, path string, body any) (int, string) {
	s.t.Helper()
	encoded, _ := json.Marshal(body)
	request, _ := http.NewRequest(method, s.url+path, strings.NewReader(string(encoded)))
	request.Header.Set("Content-Type", "application/json")
	for _, cookie := range s.client.Jar.Cookies(request.URL) {
		if cookie.Name == "csrf" {
			request.Header.Set("X-Csrf-Token", cookie.Value)
		}
	}
	response, err := s.client.Do(request)
	if err != nil {
		s.t.Fatal(err)
	}
	defer response.Body.Close()
	content, _ := io.ReadAll(response.Body)
	return response.StatusCode, string(content)
}

func TestHiddenReviewsCannotBeOpened(t *testing.T) {
	site := newTestSite(t)
	site.professor("shown", true)
	site.professor("gone", false)
	// The first request starts the visitor's session.
	if status, body := site.send("GET", "/professor?email=shown@hidden.test", nil); status != 200 {
		t.Fatal(status, body)
	}

	for i, test := range []struct {
		name, professor string
		visible         bool
		deleted         bool
		open            bool
	}{
		{"public", "shown", true, false, true},
		{"held", "shown", false, false, false},
		{"deleted", "shown", true, true, false},
		{"of a hidden professor", "gone", true, false, false},
	} {
		t.Run(test.name, func(t *testing.T) {
			site.t = t
			review := 972000 + i*10
			reply, hiddenReply := review+1, review+2
			site.exec(`INSERT INTO professor.review (id, score, positive, content, language, professor_email, visible, deleted_at)
				VALUES ($1, 1, false, 'secret', 'ar', $2, $3, CASE WHEN $4 THEN now() END)`, review, test.professor+"@hidden.test", test.visible, test.deleted)
			site.exec(`INSERT INTO professor.review_translation (review_id, translated_text, target) VALUES ($1, 'secret', 'en')`, review)
			site.exec(`INSERT INTO professor.review_reply (id, content, review_id, session_id, op, visible)
				VALUES ($1, 'secret', $3, 1, false, true), ($2, 'hidden reply', $3, 1, false, false)`, reply, hiddenReply, review)
			site.exec(`INSERT INTO professor.reply_name (name, review_id, session_id) VALUES ('Someone', $1, 1)`, review)

			id := fmt.Sprint(review)
			for _, request := range []struct {
				method, path string
				body         any
				success      int
			}{
				{"GET", "/comment/translate?reviewId=" + id, nil, 200},
				{"GET", "/comment/reply?reviewId=" + id, nil, 200},
				{"GET", "/comment/reply/name?reviewId=" + id, nil, 200},
				{"POST", "/comment/reply", map[string]string{"review_id": id, "reply_id": fmt.Sprint(reply), "comment": "hello"}, 201},
				{"POST", "/comment/reply/like?replyId=" + fmt.Sprint(reply), nil, 200},
				{"POST", "/comment/rating", map[string]string{"review_id": id, "rating": "like"}, 201},
				{"POST", "/comment/report", map[string]string{"review_id": id, "reason": "spam"}, 200},
			} {
				want := request.success
				if !test.open {
					want = 404
				}
				status, body := site.send(request.method, request.path, request.body)
				if status != want {
					t.Errorf("%s %s: got %d %s, want %d", request.method, request.path, status, body, want)
				}
				if !test.open && strings.Contains(body, "secret") {
					t.Errorf("%s %s shows hidden text: %s", request.method, request.path, body)
				}
				if strings.Contains(body, "hidden reply") {
					t.Errorf("%s %s shows a hidden reply: %s", request.method, request.path, body)
				}
			}

			// A hidden reply can't be liked or answered, not even on a public review.
			if status, _ := site.send("POST", "/comment/reply/like?replyId="+fmt.Sprint(hiddenReply), nil); status != 404 {
				t.Errorf("liked a hidden reply: %d", status)
			}
			if status, _ := site.send("POST", "/comment/reply", map[string]string{"review_id": id, "reply_id": fmt.Sprint(hiddenReply), "comment": "hello"}); status != 404 {
				t.Errorf("answered a hidden reply: %d", status)
			}
		})
	}
	site.t = t

	// Replies on one review can't be answered on another.
	if status, body := site.send("POST", "/comment/reply", map[string]string{"review_id": "972000", "reply_id": "972011", "comment": "hello"}); status != 404 {
		t.Errorf("answered a reply on another review: %d %s", status, body)
	}
}

func TestAuthorsStillSeeAndDeleteTheirHeldReview(t *testing.T) {
	site := newTestSite(t)
	site.professor("shown", true)
	page := "/professor?email=shown@hidden.test"
	site.send("GET", page, nil)
	var session int64
	if err := site.pool.QueryRow(context.Background(), `SELECT max(id) FROM account.session`).Scan(&session); err != nil {
		t.Fatal(err)
	}
	site.exec(`INSERT INTO professor.review (id, score, positive, content, professor_email, visible, session_id) VALUES (972101, 1, false, 'held', 'shown@hidden.test', false, $1)`, session)

	if _, body := site.send("GET", page, nil); !strings.Contains(body, `"held"`) {
		t.Errorf("the author doesn't see the held review: %s", body)
	}
	own := site.client
	jar, _ := cookiejar.New(nil)
	site.client = &http.Client{Jar: jar}
	if _, body := site.send("GET", page, nil); strings.Contains(body, `"held"`) {
		t.Errorf("another visitor sees the held review: %s", body)
	}
	site.client = own
	if status, body := site.send("DELETE", "/comment?reviewId=972101", nil); status != 200 {
		t.Errorf("the author can't delete the held review: %d %s", status, body)
	}
}

func TestPhotosArePostedOnceAndWithATemporaryLink(t *testing.T) {
	site := newTestSite(t)
	for _, name := range []string{"first", "second", "third"} {
		site.professor(name, true)
	}
	site.send("GET", "/professor?email=first@hidden.test", nil)
	site.exec(`INSERT INTO professor.review_attachment (id, mime_type, size, width, height, visible, blob_name)
		VALUES (972201, 'image/png', 1, 1, 1, true, 'safe.png'), (972202, 'image/png', 1, 1, 1, false, 'unsafe.png')`)

	post := func(professor, photo string) (posted v1.ReviewPostResponse, stored *int64) {
		t.Helper()
		status, body := site.send("POST", "/comment", map[string]any{
			"text": "A useful review of the course.", "score": 5, "positive": true,
			"professor_email": professor + "@hidden.test", "recaptcha_token": "token", "attachment": photo,
		})
		if status != 201 {
			t.Fatalf("%s: %d %s", professor, status, body)
		}
		if err := json.Unmarshal([]byte(body), &posted); err != nil {
			t.Fatal(err)
		}
		if err := site.pool.QueryRow(context.Background(), `SELECT attachment FROM professor.review WHERE id = $1`, posted.ID).Scan(&stored); err != nil {
			t.Fatal(err)
		}
		return posted, stored
	}

	posted, stored := post("first", "972201")
	if stored == nil || posted.Attachment == nil || !strings.Contains(posted.Attachment.URL, "/attachments/safe.png?") || !strings.Contains(posted.Attachment.URL, "sig=") {
		t.Errorf("photo: got %+v", posted.Attachment)
	}
	if _, body := site.send("GET", "/professor?email=first@hidden.test", nil); !strings.Contains(body, "safe.png?") || !strings.Contains(body, "sig=") {
		t.Errorf("the page has no temporary link: %s", body)
	}

	// Even after its review is removed, the same photo can't be posted again.
	site.exec(`UPDATE professor.review SET deleted_at = now() WHERE id = $1`, posted.ID)
	if posted, stored = post("second", "972201"); stored != nil || posted.Attachment != nil {
		t.Errorf("posted a used photo again: %+v", posted.Attachment)
	}

	// Admins can look at an unsafe photo, but its uploader gets no link.
	if posted, stored = post("third", "972202"); stored == nil || posted.Attachment != nil {
		t.Errorf("unsafe photo: stored %v, got %+v", stored, posted.Attachment)
	}
}

func TestHiddenProfessorsLeaveTheKeptLists(t *testing.T) {
	site := newTestSite(t)
	site.professor("leaving", true)
	list := "/professor/all?university=Hidden+University"
	listed := func() bool {
		t.Helper()
		_, body := site.send("GET", list, nil)
		return strings.Contains(body, "leaving@hidden.test")
	}
	if !listed() {
		t.Fatal("not listed")
	}

	site.exec(`UPDATE professor.professor SET visible = false WHERE email = 'leaving@hidden.test'`)
	site.exec(`INSERT INTO moderation.action_log (target_type, target_id, action) VALUES ('professor', 'leaving@hidden.test', 'hide')`)
	if !listed() {
		t.Error("looked up again too soon")
	}
	site.server.listRefresh.checked = time.Now().Add(-listCheckInterval)
	if listed() {
		t.Error("still listed after the next check")
	}

	site.exec(`UPDATE professor.professor SET visible = true WHERE email = 'leaving@hidden.test'`)
	site.exec(`INSERT INTO moderation.action_log (target_type, target_id, action) VALUES ('professor_request', '1@hidden.test', 'approve')`)
	site.server.listRefresh.checked = time.Now().Add(-listCheckInterval)
	if !listed() {
		t.Error("an added professor isn't listed after the next check")
	}
}

func TestListRefresh(t *testing.T) {
	latest, broken, lookups := "1", error(nil), 0
	lists := listRefresh{latest: func(context.Context) (string, error) {
		lookups++
		return latest, broken
	}}
	now := time.Now()
	step := func(what string, after time.Duration, want bool, wantLookups int) {
		t.Helper()
		now = now.Add(after)
		if got := lists.changed(context.Background(), now); got != want || lookups != wantLookups {
			t.Errorf("%s: got %v after %d lookups, want %v after %d", what, got, lookups, want, wantLookups)
		}
	}
	step("first", 0, false, 1)
	latest = "1,2"
	step("too soon", listCheckInterval/2, false, 1)
	step("changed", listCheckInterval, true, 2)
	step("already seen", listCheckInterval, false, 3)
	latest, broken = "1,2,3", errors.New("no database")
	step("failed", listCheckInterval, false, 4)
	broken = nil
	step("noticed after a failure", listCheckInterval, true, 5)
}
