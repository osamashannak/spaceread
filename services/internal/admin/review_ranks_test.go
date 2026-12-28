package admin

import (
	"context"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	admindb "github.com/osamashannak/uaeu-space/services/internal/admin/database"
	"github.com/osamashannak/uaeu-space/services/pkg/database"
	"github.com/osamashannak/uaeu-space/services/pkg/gateway"
)

// Set TEST_DATABASE_URL to a migrated, disposable database to run this test.
func TestDecisionsRankReviewsAgain(t *testing.T) {
	url := os.Getenv("TEST_DATABASE_URL")
	if url == "" {
		t.Skip("TEST_DATABASE_URL is not set")
	}
	ctx := context.Background()
	config, err := pgxpool.ParseConfig(url)
	if err != nil {
		t.Fatal(err)
	}
	config.ConnConfig.DefaultQueryExecMode = pgx.QueryExecModeSimpleProtocol
	pool, err := pgxpool.NewWithConfig(ctx, config)
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()
	server, err := NewServer(admindb.New(&database.DB{Pool: pool}), gateway.New(nil, nil, gateway.Config{}, nil), nil, nil, nil)
	if err != nil {
		t.Fatal(err)
	}

	exec := func(sql string, args ...any) {
		t.Helper()
		if _, err := pool.Exec(ctx, sql, args...); err != nil {
			t.Fatal(err)
		}
	}
	cleanUp := func() {
		exec(`DROP FUNCTION IF EXISTS public.refuse_test_rank() CASCADE`)
		exec(`DELETE FROM moderation.action_log WHERE target_id LIKE '9733__'`)
		exec(`DELETE FROM professor.review WHERE id BETWEEN 973300 AND 973399`)
		exec(`DELETE FROM professor.professor WHERE email = 'ranks@admin.test'`)
	}
	cleanUp()
	defer cleanUp()

	const useful = int64(1 << 61) // where the group above the lowest one starts
	rank := func(id int) (sortIndex int64) {
		t.Helper()
		if err := pool.QueryRow(ctx, `SELECT sort_index FROM professor.review WHERE id = $1`, id).Scan(&sortIndex); err != nil {
			t.Fatal(err)
		}
		return sortIndex
	}
	decide := func(handler http.Handler, key string, id int, body string) {
		t.Helper()
		request := httptest.NewRequest("POST", "/", strings.NewReader(body))
		request.Header.Set("Content-Type", "application/json")
		request.SetPathValue(key, fmt.Sprint(id))
		recorder := httptest.NewRecorder()
		handler.ServeHTTP(recorder, request)
		if recorder.Code != http.StatusOK {
			t.Fatalf("got %d %s", recorder.Code, recorder.Body)
		}
	}
	expect := func(what string, id int, bottom bool) {
		t.Helper()
		if got := rank(id) < useful; got != bottom {
			t.Errorf("%s: at the bottom = %v, want %v", what, got, bottom)
		}
	}
	// Every case starts with old reviews at the bottom.
	reset := func(reviews int, content string, visible bool) {
		t.Helper()
		cleanUp()
		exec(`INSERT INTO professor.professor (email, name, college, university) VALUES ('ranks@admin.test', 'Ranks', 'College', 'University')`)
		exec(`INSERT INTO professor.review (id, score, positive, content, professor_email, visible, created_at, sort_index)
			SELECT 973300 + n, 5, true, $2, 'ranks@admin.test', $3, now() - INTERVAL '30 days', 0 FROM generate_series(1, $1::int) n`,
			reviews, content, visible)
	}
	const content = "Explains well, answers every question and gives fair exams that match the lectures."

	run := func(name string, test func()) {
		outer := t
		outer.Run(name, func(inner *testing.T) {
			t = inner
			defer func() { t = outer }()
			test()
		})
	}
	run("approving a held review", func() {
		reset(1, content, false)
		decide(server.SetReviewVisibility(), "reviewID", 973301, `{"visible": true}`)
		expect("approved", 973301, false)
	})

	run("resolving reports and undoing it", func() {
		reset(1, content, true)
		exec(`INSERT INTO professor.review_report (id, review_id, reason, session_id) SELECT 973300 + n, 973301, 'spam', n FROM generate_series(1, 3) n`)
		decide(server.SetReviewVisibility(), "reviewID", 973301, `{"visible": true, "resolve_reports": false}`)
		expect("reports left open", 973301, true)
		decide(server.SetReviewVisibility(), "reviewID", 973301, `{"visible": true}`)
		expect("reports resolved", 973301, false)
		decide(server.ReopenReview(), "reviewID", 973301, ``)
		expect("undone", 973301, true)
	})

	// Five short reviews with the best score on one day look like a campaign. Four don't.
	run("hiding one of a pair", func() {
		reset(5, "Best professor, take this class!", true)
		decide(server.HideSuspiciousReviewPair(), "", 0, `{"review_1_id": "973301", "review_2_id": "973302", "keep_review_id": "973302"}`)
		expect("kept", 973302, false)
	})
	run("hiding several pairs", func() {
		reset(6, "Best professor, take this class!", true)
		decide(server.HideSuspiciousReviewPairs(), "", 0, `{"pairs": [{"review_1_id": "973301", "review_2_id": "973302"}, {"review_1_id": "973303", "review_2_id": "973304"}],
			"keep_reviews": [{"review_id": "973302"}, {"review_id": "973304"}]}`)
		expect("first kept", 973302, false)
		expect("second kept", 973304, false)
	})

	run("hiding and restoring a reply", func() {
		reset(1, content, true)
		exec(`INSERT INTO professor.reply_name (review_id, session_id, name) VALUES (973301, 1, 'Someone')`)
		exec(`INSERT INTO professor.review_reply (id, content, review_id, session_id, op) VALUES (973301, 'Thanks', 973301, 1, false)`)
		decide(server.SetReviewReplyVisibility(), "replyID", 973301, `{"visible": false}`)
		hidden := rank(973301)
		decide(server.SetReviewReplyVisibility(), "replyID", 973301, `{"visible": true}`)
		if restored := rank(973301); hidden < useful || restored <= hidden {
			t.Errorf("got %d without the reply and %d with it", hidden, restored)
		}
	})

	run("a rank that can't be saved doesn't stop the decision", func() {
		reset(1, content, false)
		exec(`CREATE FUNCTION public.refuse_test_rank() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE 'no new ranks'; END $$`)
		exec(`CREATE TRIGGER refuse_test_rank BEFORE UPDATE OF sort_index ON professor.review
			FOR EACH ROW WHEN (NEW.id = 973301) EXECUTE FUNCTION public.refuse_test_rank()`)
		decide(server.SetReviewVisibility(), "reviewID", 973301, `{"visible": true}`)
		var visible bool
		if err := pool.QueryRow(ctx, `SELECT visible FROM professor.review WHERE id = 973301`).Scan(&visible); err != nil || !visible {
			t.Errorf("visible = %v, %v", visible, err)
		}
		expect("without a new rank", 973301, true)
	})
}
