package account

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"regexp"
	"strings"
	"sync"
	"testing"
)

type testEmail struct{ to, html, text string }

type testMailer struct {
	sync.Mutex
	sent []testEmail
	err  error
}

func (m *testMailer) Send(_ context.Context, to, _, html, text string) error {
	m.Lock()
	defer m.Unlock()
	if m.err != nil {
		return m.err
	}
	m.sent = append(m.sent, testEmail{to, html, text})
	return nil
}

func (b *browser) forgotPassword(email string) int {
	return b.send("POST", "/gate/forgotPassword", fmt.Sprintf(`{"email":%q}`, email))
}

func (b *browser) resetPassword(token, password string) int {
	return b.send("POST", "/gate/resetPassword", fmt.Sprintf(`{"token":%q,"password":%q}`, token, password))
}

var resetLink = regexp.MustCompile(`https://spaceread\.test/reset-password#token=([A-Za-z0-9_-]{64})`)

// lastToken is the one in the newest email.
func (t *signInTest) lastToken() string {
	t.Helper()
	if len(t.mailer.sent) == 0 {
		t.Fatal("no email was sent")
	}
	email := t.mailer.sent[len(t.mailer.sent)-1]
	inText, inHTML := resetLink.FindStringSubmatch(email.text), resetLink.FindStringSubmatch(email.html)
	if inText == nil || inHTML == nil || inText[1] != inHTML[1] {
		t.Fatalf("the email has no link, or two different ones:\n%s\n%s", email.text, email.html)
	}
	return inText[1]
}

func TestResetPassword(t *testing.T) {
	test := newSignInTest(t)
	old := test.browser()
	old.signUp("signin_g")
	test.post(985004, "signin_g")
	test.exec(`UPDATE account.identity SET sign_in_attempts = 50, sign_in_attempts_since = now() WHERE email = 'signin_g@signintest.test'`)

	b := test.browser()
	if status := b.forgotPassword(" Signin_G@signintest.test "); status != http.StatusOK {
		t.Fatalf("asking for a link: got %d", status)
	}
	if to := test.mailer.sent[0].to; to != "signin_g@signintest.test" {
		t.Errorf("sent to %s", to)
	}
	token := test.lastToken()
	if stored := test.value(`SELECT count(*) FROM account.password_reset WHERE token_hash LIKE '%' || $1 || '%'`, token); stored != "0" {
		t.Error("the link itself is in the database")
	}

	if status := b.resetPassword(token, "short"); status != http.StatusBadRequest {
		t.Errorf("short password: got %d, want 400", status)
	}
	if status := b.resetPassword(token, "new-password"); status != http.StatusOK {
		t.Fatalf("new password: got %d", status)
	}
	if old.signedIn() {
		t.Error("the old browser is still signed in")
	}
	if got := test.author(985004); got != "signin_g" {
		t.Errorf("the review belongs to %s", got)
	}
	if status := b.resetPassword(token, "other-password"); status != http.StatusGone {
		t.Errorf("same link again: got %d, want 410", status)
	}
	if status := test.browser().signIn("signin_g", "correct-password"); status != http.StatusUnauthorized {
		t.Errorf("old password: got %d, want 401", status)
	}
	if status := test.browser().signIn("signin_g", "new-password"); status != http.StatusOK {
		t.Errorf("new password: got %d, want 200", status)
	}
	// The link proved the email is theirs, so linking Google no longer removes the password.
	if verified := test.value(`SELECT email_verified FROM account.identity WHERE email = 'signin_g@signintest.test'`); verified != "true" {
		t.Error("the email isn't verified")
	}
	if !b.signedIn() {
		t.Error("the browser that set the password isn't signed in")
	}
}

func TestResetPasswordOfAGoogleAccount(t *testing.T) {
	test := newSignInTest(t)
	test.exec(`INSERT INTO account."user" (id, username, primary_email) VALUES (985200, 'signin_h', 'signin_h@signintest.test')`)
	test.exec(`INSERT INTO account.identity (id, user_id, provider, provider_subject, email, email_verified)
		VALUES (985201, 985200, 'google', 'google-signin_h', 'signin_h@signintest.test', true)`)

	b := test.browser()
	b.forgotPassword("signin_h@signintest.test")
	if status := b.resetPassword(test.lastToken(), "new-password"); status != http.StatusOK {
		t.Fatalf("new password: got %d", status)
	}
	if status := test.browser().signIn("signin_h", "new-password"); status != http.StatusOK {
		t.Errorf("password: got %d, want 200", status)
	}
	if status := test.browser().googleSignIn("signin_h"); status != http.StatusOK {
		t.Errorf("Google: got %d, want 200", status)
	}
	if status := test.browser().signIn("signin_h", "new-password"); status != http.StatusOK {
		t.Errorf("password after Google: got %d, want 200", status)
	}
}

func TestPasswordResetLinksThatDontWork(t *testing.T) {
	test := newSignInTest(t)
	test.browser().signUp("signin_i")
	b := test.browser()

	b.forgotPassword("signin_i@signintest.test")
	expired := test.lastToken()
	test.exec(`UPDATE account.password_reset SET expires_at = now() - interval '1 second'`)
	b.forgotPassword("signin_i@signintest.test")
	first := test.lastToken()
	b.forgotPassword("signin_i@signintest.test")
	second := test.lastToken()

	for name, token := range map[string]string{"expired": expired, "made up": strings.Repeat("a", 64)} {
		if status := b.resetPassword(token, "new-password"); status != http.StatusGone {
			t.Errorf("%s link: got %d, want 410", name, status)
		}
	}
	if status := b.resetPassword("", "new-password"); status != http.StatusBadRequest {
		t.Errorf("no link: got %d, want 400", status)
	}

	// Sent at the same time, only one of them may set the password.
	var group sync.WaitGroup
	statuses := make([]int, 8)
	for i := range statuses {
		group.Add(1)
		go func() {
			defer group.Done()
			statuses[i] = test.browser().resetPassword(first, fmt.Sprintf("new-password-%d", i))
		}()
	}
	group.Wait()
	worked := 0
	for _, status := range statuses {
		if status == http.StatusOK {
			worked++
		} else if status != http.StatusGone {
			t.Errorf("same link at the same time: got %d", status)
		}
	}
	if worked != 1 {
		t.Errorf("one link set the password %d times", worked)
	}
	if status := b.resetPassword(second, "new-password"); status != http.StatusGone {
		t.Errorf("another link after the password was set: got %d, want 410", status)
	}

	b.forgotPassword("signin_i@signintest.test")
	test.exec(`UPDATE account."user" SET status = 'suspended' WHERE username = 'signin_i'`)
	if status := b.resetPassword(test.lastToken(), "new-password"); status != http.StatusGone {
		t.Errorf("suspended account: got %d, want 410", status)
	}
}

func TestPasswordResetEmails(t *testing.T) {
	test := newSignInTest(t)
	test.browser().signUp("signin_j")
	b := test.browser()

	if status := b.forgotPassword("nobody@signintest.test"); status != http.StatusOK || len(test.mailer.sent) != 0 {
		t.Errorf("unknown email: got %d and %d emails, want 200 and none", status, len(test.mailer.sent))
	}
	if status := b.forgotPassword("not an email"); status != http.StatusBadRequest {
		t.Errorf("not an email: got %d, want 400", status)
	}

	// An email that couldn't be sent doesn't count.
	test.mailer.err = errors.New("down")
	for range maxPasswordResets + 1 {
		if status := b.forgotPassword("signin_j@signintest.test"); status != http.StatusInternalServerError {
			t.Errorf("mail is down: got %d, want 500", status)
		}
	}
	test.mailer.err = nil

	var group sync.WaitGroup
	for range 3 * maxPasswordResets {
		group.Add(1)
		go func() {
			defer group.Done()
			test.browser().forgotPassword("signin_j@signintest.test")
		}()
	}
	group.Wait()
	if sent := len(test.mailer.sent); sent != maxPasswordResets {
		t.Errorf("sent %d emails, want %d", sent, maxPasswordResets)
	}
	if status := b.forgotPassword("signin_j@signintest.test"); status != http.StatusTooManyRequests {
		t.Errorf("one more: got %d, want 429", status)
	}
	test.exec(`UPDATE account.password_reset SET expires_at = now()`)
	if status := b.forgotPassword("signin_j@signintest.test"); status != http.StatusOK {
		t.Errorf("an hour later: got %d, want 200", status)
	}
}
