package professor

import (
	"context"
	"errors"
	"testing"

	"github.com/osamashannak/uaeu-space/services/pkg/openai/moderation"
)

func TestRepliesAreCheckedBeforeTheyAppear(t *testing.T) {
	site := newTestSite(t)
	site.professor("replies", true)
	site.send("GET", "/professor?email=replies@hidden.test", nil)
	site.exec(`INSERT INTO professor.review (id, score, positive, content, professor_email, session_id) VALUES (972301, 5, true, 'Review', 'replies@hidden.test', NULL)`)
	if status, body := site.send("GET", "/comment/reply/name?reviewId=972301", nil); status != 200 {
		t.Fatal(status, body)
	}

	safe := &moderation.Result{}
	harsh := &moderation.Result{Scores: map[moderation.Category]float64{moderation.Harassment: 0.9}}
	const gif = "https://static.klipy.com/a.gif"
	for _, test := range []struct {
		name, comment, gif string
		check              fakeModerator
		want               int
	}{
		{"polite", "Thank you", "", fakeModerator{result: safe}, 201},
		{"a listed insult", "هالدكتور كلب", "", fakeModerator{result: safe}, 422},
		{"a listed insult while the outside check is down", "such a bitch", "", fakeModerator{err: errors.New("down")}, 422},
		{"refused by the outside check", "text", "", fakeModerator{result: harsh}, 422},
		{"the outside check is down", "Thank you", "", fakeModerator{err: errors.New("down")}, 503},
		{"a GIF has no text to check", "", gif, fakeModerator{err: errors.New("down")}, 201},
	} {
		t.Run(test.name, func(t *testing.T) {
			site.t = t
			site.server.moderation = &test.check
			site.exec(`DELETE FROM professor.review_reply WHERE review_id = 972301`)
			body := map[string]string{"review_id": "972301", "comment": test.comment}
			if test.gif != "" {
				body["gif"] = test.gif
			}
			status, answer := site.send("POST", "/comment/reply", body)
			if status != test.want {
				t.Errorf("got %d %s, want %d", status, answer, test.want)
			}
			var stored int
			if err := site.pool.QueryRow(context.Background(), `SELECT count(*) FROM professor.review_reply WHERE review_id = 972301`).Scan(&stored); err != nil {
				t.Fatal(err)
			}
			if (stored == 1) != (test.want == 201) {
				t.Errorf("%d replies stored after status %d", stored, status)
			}
		})
	}
	site.t = t
}
