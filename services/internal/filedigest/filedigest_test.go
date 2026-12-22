package filedigest

import (
	"strings"
	"testing"
)

func TestBuild(t *testing.T) {
	email, err := Build(Counts{Ready: 12, Reported: 1, WaitingScan: 3})
	if err != nil {
		t.Fatal(err)
	}
	if email.Subject != "12 SpaceRead files are ready to review" {
		t.Errorf("subject = %q", email.Subject)
	}
	for _, body := range []string{email.HTML, email.Text} {
		for _, want := range []string{"12 files are ready to review", "1 file was reported by students", "3 files are waiting", reviewURL} {
			if !strings.Contains(body, want) {
				t.Errorf("missing %q in:\n%s", want, body)
			}
		}
		if strings.Contains(body, "blocked") {
			t.Errorf("empty count is mentioned in:\n%s", body)
		}
	}

	stalled, err := Build(Counts{ScanStalled: true, WaitingScan: 3})
	if err != nil || !strings.Contains(stalled.Subject, "scanner has stopped") || !strings.Contains(stalled.HTML, "spaceread-coursescan") {
		t.Errorf("stalled = %+v, err = %v", stalled, err)
	}
}

func TestNeeded(t *testing.T) {
	if (Counts{WaitingScan: 5}).Needed() {
		t.Error("files that are only waiting for a scan need no email")
	}
	if !(Counts{Reported: 1}).Needed() {
		t.Error("reported files need an email")
	}
}
