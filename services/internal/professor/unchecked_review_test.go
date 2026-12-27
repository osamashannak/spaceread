package professor

import (
	"context"
	"encoding/json"
	"errors"
	"testing"

	admindb "github.com/osamashannak/uaeu-space/services/internal/admin/database"
	v1 "github.com/osamashannak/uaeu-space/services/internal/api/v1"
	"github.com/osamashannak/uaeu-space/services/pkg/database"
	"github.com/osamashannak/uaeu-space/services/pkg/openai/moderation"
)

func TestReviewsPostedDuringAnOutageReachTheModerators(t *testing.T) {
	ctx := context.Background()
	site := newTestSite(t)
	admin := admindb.New(&database.DB{Pool: site.pool})
	site.professor("outage", true)
	site.professor("working", true)
	site.send("GET", "/professor?email=outage@hidden.test", nil)

	post := func(professor string, check fakeModerator) v1.ReviewPostResponse {
		t.Helper()
		site.server.moderation = &check
		status, body := site.send("POST", "/comment", map[string]any{
			"text": "A useful review of the course.", "score": 5, "positive": true,
			"professor_email": professor + "@hidden.test", "recaptcha_token": "token",
		})
		if status != 201 {
			t.Fatalf("%s: %d %s", professor, status, body)
		}
		var posted v1.ReviewPostResponse
		if err := json.Unmarshal([]byte(body), &posted); err != nil {
			t.Fatal(err)
		}
		return posted
	}
	heldCount := func() int64 {
		t.Helper()
		counts, err := admin.GetQueueCounts(ctx)
		if err != nil {
			t.Fatal(err)
		}
		return counts.HeldReviews
	}
	// queued lists what the admin site shows in the queue of held reviews.
	hidden, notReviewed := false, false
	queued := func(id int64) *v1.AdminReview {
		t.Helper()
		reviews, _, err := admin.ListReviews(ctx, admindb.ListReviewOptions{
			Limit: 10, Visible: &hidden, IncludeUnchecked: true, Reviewed: &notReviewed, ProfessorUniversity: "Hidden University",
		})
		if err != nil {
			t.Fatal(err)
		}
		for _, review := range reviews {
			if review.ID == id {
				return &review
			}
		}
		return nil
	}

	before := heldCount()
	checked := post("working", fakeModerator{result: &moderation.Result{}})
	if queued(checked.ID) != nil || heldCount() != before {
		t.Error("a review that passed the check is in the queue")
	}

	unchecked := post("outage", fakeModerator{err: errors.New("down")})
	if unchecked.Flagged != nil {
		t.Error("the review was not published during the outage")
	}
	if public, err := site.server.db.IsPublicReview(ctx, unchecked.ID); err != nil || !public {
		t.Errorf("public = %v, %v", public, err)
	}
	if review := queued(unchecked.ID); review == nil || !review.Visible || !review.Unchecked {
		t.Errorf("in the queue: got %+v", review)
	}
	if got := heldCount(); got != before+1 {
		t.Errorf("%d held reviews, want %d", got, before+1)
	}

	// A decision takes it out of the queue, and undoing the decision puts it back.
	if _, err := admin.SetReviewVisibility(ctx, admindb.ReviewVisibilityDecision{ReviewID: unchecked.ID, Visible: true}); err != nil {
		t.Fatal(err)
	}
	if queued(unchecked.ID) != nil || heldCount() != before {
		t.Error("still in the queue after a decision")
	}
	if _, err := admin.ReopenReview(ctx, unchecked.ID, nil); err != nil {
		t.Fatal(err)
	}
	if queued(unchecked.ID) == nil || heldCount() != before+1 {
		t.Error("not back in the queue after undoing the decision")
	}
}
