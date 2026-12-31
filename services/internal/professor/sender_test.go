package professor

import (
	"context"
	"encoding/json"
	"net/http"
	"testing"

	v1 "github.com/osamashannak/uaeu-space/services/internal/api/v1"
	"github.com/osamashannak/uaeu-space/services/internal/professor/model"
	"github.com/osamashannak/uaeu-space/services/pkg/utils"
)

// throughGoogle adds the visitor's address the way Google does, after one that the visitor made up.
type throughGoogle struct{ address, browser string }

func (g throughGoogle) RoundTrip(request *http.Request) (*http.Response, error) {
	request = request.Clone(request.Context())
	request.Header.Set("X-Forwarded-For", "198.51.100.66, "+g.address)
	request.Header.Set("User-Agent", g.browser)
	return http.DefaultTransport.RoundTrip(request)
}

func TestSubmissionsKeepTheirOwnAddress(t *testing.T) {
	site := newTestSite(t)
	site.professor("sender", true)
	site.exec(`DELETE FROM professor.professor_request WHERE university = 'Sender University'`)
	t.Cleanup(func() { site.exec(`DELETE FROM professor.professor_request WHERE university = 'Sender University'`) })

	site.client.Transport = throughGoogle{"203.0.113.1", "First Browser"}
	site.send("GET", "/professor?email=sender@hidden.test", nil)

	// The same visitor moves to another network before sending anything.
	site.client.Transport = throughGoogle{"203.0.113.2", "Second Browser"}
	post := func(path string, body map[string]any) string {
		t.Helper()
		status, answer := site.send("POST", path, body)
		if status < 200 || status > 299 {
			t.Fatalf("%s: %d %s", path, status, answer)
		}
		return answer
	}
	var review v1.ReviewPostResponse
	if err := json.Unmarshal([]byte(post("/comment", map[string]any{
		"text": "A useful review of the course.", "score": 5, "positive": true,
		"professor_email": "sender@hidden.test", "recaptcha_token": "token",
	})), &review); err != nil {
		t.Fatal(err)
	}
	site.exec(`INSERT INTO professor.review (id, score, positive, content, professor_email) VALUES (972901, 5, true, 'Other', 'sender@hidden.test')`)
	site.exec(`INSERT INTO professor.reply_name (review_id, session_id, name) SELECT 972901, session_id, 'Student' FROM professor.review WHERE id = $1`, review.ID)
	post("/comment/reply", map[string]any{"review_id": "972901", "comment": "Thank you."})
	post("/comment/rating", map[string]any{"review_id": "972901", "rating": "like"})
	post("/comment/report", map[string]any{"review_id": "972901", "reason": "spam"})
	var replyID string
	if err := site.pool.QueryRow(context.Background(), `SELECT id::text FROM professor.review_reply WHERE review_id = 972901`).Scan(&replyID); err != nil {
		t.Fatal(err)
	}
	post("/comment/reply/report", map[string]any{"reply_id": replyID, "reason": "spam"})
	post("/professor/request", map[string]any{"professor_name": "New Name", "university": "Sender University"})
	if err := site.server.db.InsertReviewAttachment(context.Background(), &model.ReviewAttachment{
		ID: 972901, MimeType: "image/png", BlobName: "x.png",
		Sender: utils.Sender{IPAddress: "203.0.113.2", UserAgent: "Second Browser"},
	}); err != nil {
		t.Fatal(err)
	}

	check := func(what, from string, address, browser string, args ...any) {
		t.Helper()
		var gotAddress, gotBrowser string
		var checked bool
		if err := site.pool.QueryRow(context.Background(), `SELECT host(ip_address), user_agent, ip_checked FROM `+from, args...).
			Scan(&gotAddress, &gotBrowser, &checked); err != nil {
			t.Fatalf("%s: %v", what, err)
		}
		if gotAddress != address || gotBrowser != browser || !checked {
			t.Errorf("%s: got %s, %s, checked %v", what, gotAddress, gotBrowser, checked)
		}
	}
	check("session", `account.session WHERE id = (SELECT session_id FROM professor.review WHERE id = $1)`, "203.0.113.1", "First Browser", review.ID)
	check("review", `professor.review WHERE id = $1`, "203.0.113.2", "Second Browser", review.ID)
	check("reply", `professor.review_reply WHERE review_id = 972901`, "203.0.113.2", "Second Browser")
	check("rating", `professor.review_rating WHERE review_id = 972901`, "203.0.113.2", "Second Browser")
	check("report", `professor.review_report WHERE review_id = 972901`, "203.0.113.2", "Second Browser")
	check("reply report", `professor.reply_report WHERE reply_id = $1::bigint`, "203.0.113.2", "Second Browser", replyID)
	check("request", `professor.professor_request WHERE university = 'Sender University'`, "203.0.113.2", "Second Browser")
	check("photo", `professor.review_attachment WHERE id = 972901`, "203.0.113.2", "Second Browser")
}
