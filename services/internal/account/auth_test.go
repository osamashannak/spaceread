package account

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/cookiejar"
	"net/http/httptest"
	"os"
	"strings"
	"sync"
	"sync/atomic"
	"testing"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	accountdb "github.com/osamashannak/uaeu-space/services/internal/account/database"
	v1 "github.com/osamashannak/uaeu-space/services/internal/api/v1"
	authpostgres "github.com/osamashannak/uaeu-space/services/pkg/authsession/postgres"
	"github.com/osamashannak/uaeu-space/services/pkg/database"
	"github.com/osamashannak/uaeu-space/services/pkg/gateway"
	"github.com/osamashannak/uaeu-space/services/pkg/snowflake"
)

type signInTest struct {
	*testing.T
	pool   *pgxpool.Pool
	server *httptest.Server
	mailer *testMailer
	google googleProfile // who signs in at /test/google
}

// Set TEST_DATABASE_URL to a migrated, disposable database to run these tests.
func newSignInTest(t *testing.T) *signInTest {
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

	db := &database.DB{Pool: pool}
	generator := snowflake.New(7)
	cfg := Config{PasswordPepper: "pepper", SiteURL: "https://spaceread.test", Gateway: gateway.Config{
		SessionCookieName: "gid", AuthCookieName: "aid", CSRFCookieName: "sr_c", CookieMaxAgeDays: 1,
		JWTSecret: strings.Repeat("j", 32), CSRFSecret: strings.Repeat("c", 32),
	}}
	sessions := authpostgres.New(db)
	mailer := &testMailer{}
	s, err := NewServer(accountdb.New(db), generator, gateway.New(sessions, generator, cfg.Gateway, sessions), mailer, cfg)
	if err != nil {
		t.Fatal(err)
	}

	test := &signInTest{T: t, pool: pool, mailer: mailer}
	mux := http.NewServeMux()
	mux.Handle("/", s.Routes())
	// Google's own check can't run here, so this starts right after it.
	mux.Handle("/test/google", s.gateway.Middleware(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		profile, _ := s.gateway.GetProfile(r.Context())
		google := test.google
		s.loginWithGoogle(w, r, profile, &google)
	})))
	test.server = httptest.NewServer(mux)
	t.Cleanup(test.server.Close)

	cleanUp := func() {
		test.exec(`DELETE FROM professor.review WHERE professor_email = 'signintest@example.test'`)
		test.exec(`DELETE FROM professor.professor WHERE email = 'signintest@example.test'`)
		test.exec(`DELETE FROM account."user" WHERE primary_email LIKE '%@signintest.test'`)
		test.exec(`DELETE FROM account.session WHERE user_agent = 'signintest'`)
	}
	cleanUp()
	t.Cleanup(cleanUp)
	test.exec(`INSERT INTO professor.professor (email, name, college, university, visible) VALUES ('signintest@example.test', 'Test', 'Test', 'Test', true)`)
	return test
}

func (t *signInTest) exec(sql string, args ...any) {
	t.Helper()
	if _, err := t.pool.Exec(context.Background(), sql, args...); err != nil {
		t.Fatal(err)
	}
}

func (t *signInTest) value(sql string, args ...any) string {
	t.Helper()
	var value string
	if err := t.pool.QueryRow(context.Background(), `SELECT COALESCE((`+sql+`)::text, 'none')`, args...).Scan(&value); err != nil {
		t.Fatal(err)
	}
	return value
}

// browser keeps its own cookies, like a real one.
type browser struct {
	t      *signInTest
	client *http.Client
}

func (t *signInTest) browser() *browser {
	jar, _ := cookiejar.New(nil)
	return &browser{t, &http.Client{Jar: jar}}
}

func (b *browser) send(method, path, body string) int {
	request, err := http.NewRequest(method, b.t.server.URL+path, strings.NewReader(body))
	if err != nil {
		b.t.Error(err)
		return 0
	}
	request.Header.Set("Content-Type", "application/json")
	request.Header.Set("User-Agent", "signintest")
	response, err := b.client.Do(request)
	if err != nil {
		b.t.Error(err)
		return 0
	}
	response.Body.Close()
	return response.StatusCode
}

func (b *browser) signUp(name string) int {
	return b.send("POST", "/gate/signup", fmt.Sprintf(`{"username":%q,"email":%q,"password":"correct-password"}`, name, name+"@signintest.test"))
}

func (b *browser) signIn(name, password string) int {
	return b.send("POST", "/gate/login", fmt.Sprintf(`{"id":%q,"password":%q}`, name+"@signintest.test", password))
}

func (b *browser) googleSignIn(name string) int {
	b.t.google = googleProfile{Subject: "google-" + name, Email: name + "@signintest.test", EmailVerified: true}
	return b.send("POST", "/test/google", "")
}

func (b *browser) signedIn() bool {
	return b.send("POST", "/gate/logoutAll", "") != http.StatusUnauthorized
}

// post saves a review from the newest session, as the professor service would.
func (t *signInTest) post(id int64, user string) {
	t.Helper()
	t.exec(`INSERT INTO professor.review (id, score, positive, content, professor_email, session_id, user_id)
		SELECT $1, 5, true, 'x', 'signintest@example.test', (SELECT id FROM account.session WHERE user_agent = 'signintest' ORDER BY id DESC LIMIT 1),
			(SELECT id FROM account."user" WHERE username = $2)`, id, user)
}

func (t *signInTest) author(id int64) string {
	t.Helper()
	return t.value(`SELECT u.username FROM professor.review r JOIN account."user" u ON u.id = r.user_id WHERE r.id = $1`, id)
}

func TestAccountSettings(t *testing.T) {
	test := newSignInTest(t)
	b := test.browser()
	settings := func() (account v1.AuthResponse) {
		t.Helper()
		response, err := b.client.Get(test.server.URL + "/gate/account/settings")
		if err != nil {
			t.Fatal(err)
		}
		defer response.Body.Close()
		if err := json.NewDecoder(response.Body).Decode(&account); err != nil {
			t.Fatal(err)
		}
		return account
	}

	if account := settings(); account != (v1.AuthResponse{Status: "guest"}) {
		t.Errorf("guest: got %+v", account)
	}
	b.signUp("signin_s")
	if account := settings(); account.Status != "authenticated" || account.Username != "signin_s" || account.Email != "signin_s@signintest.test" {
		t.Errorf("signed in: got %+v", account)
	}
}

func TestGoogleSignInLocksOutWhoeverRegisteredTheEmail(t *testing.T) {
	test := newSignInTest(t)

	stranger := test.browser()
	if status := stranger.signUp("signin_a"); status != http.StatusOK {
		t.Fatalf("sign-up: got %d", status)
	}
	test.post(985001, "signin_a")

	student := test.browser()
	student.send("GET", "/gate/account/settings", "")
	test.post(985002, "")
	if status := student.googleSignIn("signin_a"); status != http.StatusOK {
		t.Fatalf("Google sign-in: got %d", status)
	}

	if stranger.signedIn() {
		t.Error("the stranger is still signed in")
	}
	if status := stranger.signIn("signin_a", "correct-password"); status != http.StatusUnauthorized {
		t.Errorf("the stranger's password: got %d, want 401", status)
	}
	if got := test.author(985001); got != "none" {
		t.Errorf("the stranger's review belongs to %s", got)
	}
	if got := test.author(985002); got != "signin_a" {
		t.Errorf("the student's review belongs to %s", got)
	}
	if !student.signedIn() {
		t.Error("the student isn't signed in")
	}
	if status := student.googleSignIn("signin_a"); status != http.StatusOK {
		t.Errorf("second Google sign-in: got %d", status)
	}
	if got := test.author(985002); got != "signin_a" {
		t.Errorf("after the second sign-in, the student's review belongs to %s", got)
	}
}

func TestGoogleSignInRemovesThePasswordOfAnAccountLinkedBefore(t *testing.T) {
	test := newSignInTest(t)

	stranger := test.browser()
	stranger.signUp("signin_b")
	test.post(985003, "signin_b")
	test.exec(`INSERT INTO account.identity (id, user_id, provider, provider_subject, email, email_verified)
		SELECT 985100, id, 'google', 'google-signin_b', primary_email, true FROM account."user" WHERE username = 'signin_b'`)

	if status := test.browser().googleSignIn("signin_b"); status != http.StatusOK {
		t.Fatalf("Google sign-in: got %d", status)
	}
	if stranger.signedIn() {
		t.Error("the stranger is still signed in")
	}
	if status := stranger.signIn("signin_b", "correct-password"); status != http.StatusUnauthorized {
		t.Errorf("the stranger's password: got %d, want 401", status)
	}
	if got := test.author(985003); got != "signin_b" {
		t.Errorf("the review belongs to %s, but it isn't known whose it is", got)
	}
}

func TestVerifiedPasswordStaysAfterGoogleSignIn(t *testing.T) {
	test := newSignInTest(t)

	first := test.browser()
	first.signUp("signin_c")
	test.exec(`UPDATE account.identity SET email_verified = true WHERE email = 'signin_c@signintest.test'`)
	if status := test.browser().googleSignIn("signin_c"); status != http.StatusOK {
		t.Fatalf("Google sign-in: got %d", status)
	}
	if !first.signedIn() {
		t.Error("the first browser was signed out")
	}
	if status := test.browser().signIn("signin_c", "correct-password"); status != http.StatusOK {
		t.Errorf("password: got %d, want 200", status)
	}
}

// Someone who keeps signing in must not keep a login that began just before the password was removed.
func TestNoPasswordSignInSurvivesGoogleSignIn(t *testing.T) {
	test := newSignInTest(t)
	test.browser().signUp("signin_d")

	var group sync.WaitGroup
	var stop atomic.Bool
	for range 8 {
		b := test.browser()
		group.Add(1)
		go func() {
			defer group.Done()
			for !stop.Load() {
				b.signIn("signin_d", "correct-password")
			}
		}()
	}
	for test.value(`SELECT count(*) > 3 FROM account.login_session ls JOIN account."user" u ON u.id = ls.user_id WHERE u.username = 'signin_d'`) != "true" {
	}
	status := test.browser().googleSignIn("signin_d")
	stop.Store(true)
	group.Wait()

	if status != http.StatusOK {
		t.Fatalf("Google sign-in: got %d", status)
	}
	if active := test.value(`SELECT count(*) FROM account.login_session ls JOIN account."user" u ON u.id = ls.user_id
		WHERE u.username = 'signin_d' AND ls.revoked_at IS NULL`); active != "1" {
		t.Errorf("got %s active logins, want only the Google one", active)
	}
}

func TestSignInAttemptsAreLimited(t *testing.T) {
	test := newSignInTest(t)
	test.browser().signUp("signin_e")
	b := test.browser()

	for range maxSignInAttempts - 1 {
		b.signIn("signin_e", "wrong-password")
	}
	if status := b.signIn("signin_e", "correct-password"); status != http.StatusOK {
		t.Fatalf("right password on the last attempt: got %d, want 200", status)
	}

	// Sent at the same time, so none can be checked before the others are counted.
	var wrong, refused atomic.Int32
	var group sync.WaitGroup
	for range 3 * maxSignInAttempts {
		group.Add(1)
		go func() {
			defer group.Done()
			switch test.browser().signIn("signin_e", "wrong-password") {
			case http.StatusUnauthorized:
				wrong.Add(1)
			case http.StatusTooManyRequests:
				refused.Add(1)
			}
		}()
	}
	group.Wait()
	if wrong.Load() != maxSignInAttempts || refused.Load() != 2*maxSignInAttempts {
		t.Errorf("got %d checked and %d refused", wrong.Load(), refused.Load())
	}
	if status := b.signIn("signin_e", "correct-password"); status != http.StatusTooManyRequests {
		t.Errorf("right password while limited: got %d, want 429", status)
	}
	if status := test.browser().googleSignIn("signin_e"); status != http.StatusOK {
		t.Errorf("Google while limited: got %d, want 200", status)
	}

	test.browser().signUp("signin_f")
	test.exec(`UPDATE account.identity SET sign_in_attempts = 50, sign_in_attempts_since = now() - interval '16 minutes' WHERE email = 'signin_f@signintest.test'`)
	if status := b.signIn("signin_f", "correct-password"); status != http.StatusOK {
		t.Errorf("after 15 minutes: got %d, want 200", status)
	}
}
