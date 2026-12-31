package professor

import (
	"context"
	"fmt"
	"strings"
	"testing"
)

func TestReportReply(t *testing.T) {
	site := newTestSite(t)
	site.professor("reported", true)
	site.send("GET", "/professor?email=reported@hidden.test", nil)
	site.exec(`INSERT INTO professor.review (id, score, positive, content, professor_email, visible) VALUES
		(972800, 5, true, 'Public', 'reported@hidden.test', true), (972810, 5, true, 'Held', 'reported@hidden.test', false)`)
	site.exec(`INSERT INTO professor.review_reply (id, content, review_id, session_id, op, visible, deleted_at) VALUES
		(972801, 'public', 972800, 1, false, true, NULL), (972802, 'hidden', 972800, 1, false, false, NULL),
		(972803, 'deleted', 972800, 1, false, true, now()), (972811, 'under a held review', 972810, 1, false, true, NULL)`)

	openReports := func(reply int) (count int, reason string) {
		t.Helper()
		if err := site.pool.QueryRow(context.Background(), `
			SELECT count(*), COALESCE(max(reason), '') FROM professor.reply_report WHERE reply_id = $1 AND resolved_at IS NULL`,
			reply).Scan(&count, &reason); err != nil {
			t.Fatal(err)
		}
		return count, reason
	}

	for _, test := range []struct {
		name   string
		reply  int
		reason string
		status int
		open   int
	}{
		{"without a reason", 972801, "  ", 400, 0},
		{"with too much text", 972801, strings.Repeat("ا", maxReplyReport+1), 400, 0},
		{"hidden reply", 972802, "Privacy concern", 404, 0},
		{"deleted reply", 972803, "Privacy concern", 404, 0},
		{"reply under a held review", 972811, "Privacy concern", 404, 0},
		{"unknown reply", 972899, "Privacy concern", 404, 0},
		{"public reply", 972801, " Privacy concern: my number ", 200, 1},
		{"same visitor again", 972801, "Spam or off-topic", 200, 1},
	} {
		status, body := site.send("POST", "/comment/reply/report", map[string]any{"reply_id": fmt.Sprint(test.reply), "reason": test.reason})
		if open, _ := openReports(test.reply); status != test.status || open != test.open {
			t.Errorf("%s: got %d with %d open reports, want %d with %d: %s", test.name, status, open, test.status, test.open, body)
		}
	}
	if _, reason := openReports(972801); reason != "Privacy concern: my number" {
		t.Errorf("reason: got %q", reason)
	}

	// Once an admin has decided, the same visitor can report it again.
	site.exec(`UPDATE professor.reply_report SET resolved_at = now() WHERE reply_id = 972801`)
	if status, body := site.send("POST", "/comment/reply/report", map[string]any{"reply_id": "972801", "reason": "Spam or off-topic"}); status != 200 {
		t.Fatal(status, body)
	}
	if open, reason := openReports(972801); open != 1 || reason != "Spam or off-topic" {
		t.Errorf("after a decision: got %d open reports, %q", open, reason)
	}
}
