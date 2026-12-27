package database

import (
	"context"
	"errors"
	"testing"

	professordb "github.com/osamashannak/uaeu-space/services/internal/professor/database"
)

func TestPinReview(t *testing.T) {
	db := testDB(t)
	ctx := context.Background()
	store := New(db)
	pages := professordb.New(db)
	exec := func(sql string) {
		t.Helper()
		if _, err := db.Pool.Exec(ctx, sql); err != nil {
			t.Fatal(err)
		}
	}
	cleanUp := func() {
		exec(`DELETE FROM moderation.action_log WHERE target_id IN ('986001', '986002', '986003')`)
		exec(`DELETE FROM professor.review WHERE professor_email = 'pintest@example.test'`)
		exec(`DELETE FROM professor.professor WHERE email = 'pintest@example.test'`)
	}
	cleanUp()
	defer cleanUp()
	exec(`INSERT INTO professor.professor (email, name, college, university, visible) VALUES ('pintest@example.test', 'Test', 'Test', 'Test', true)`)
	exec(`INSERT INTO professor.review (id, score, positive, content, professor_email, sort_index, created_at) VALUES
		(986001, 1, true, 'three years old', 'pintest@example.test', 1, now() - interval '3 years'),
		(986002, 5, true, 'new', 'pintest@example.test', 2, now()),
		(986003, 3, true, 'newest', 'pintest@example.test', 3, now())`)

	// pinned is 0 when no review on the page is.
	page := func(wantCount int, wantPinned int64, wantScore float64) {
		t.Helper()
		reviews, score, _, _, err := pages.GetProfessorReviews(ctx, 1, nil, "pintest@example.test")
		if err != nil {
			t.Fatal(err)
		}
		var pinned int64
		for _, review := range *reviews {
			if review.Pinned {
				if pinned != 0 {
					t.Fatal("two reviews are pinned")
				}
				pinned = review.ID
			}
		}
		if len(*reviews) != wantCount || pinned != wantPinned || *score != wantScore {
			t.Fatalf("got %d reviews, pinned %d, score %v; want %d, %d, %v", len(*reviews), pinned, *score, wantCount, wantPinned, wantScore)
		}
	}
	pin := func(id int64, pinned bool) {
		t.Helper()
		review, err := store.PinReview(ctx, id, pinned, nil)
		if err != nil {
			t.Fatal(err)
		}
		if review.Pinned != pinned {
			t.Fatalf("review %d: got pinned %v, want %v", id, review.Pinned, pinned)
		}
	}

	page(2, 0, 4)
	pin(986002, true)
	page(2, 986002, 4)
	// Too old to be on the page otherwise, and it doesn't change the rating.
	pin(986001, true)
	page(3, 986001, 4)
	// It isn't pinned any more, so this must leave the current one alone.
	pin(986002, false)
	page(3, 986001, 4)

	exec(`UPDATE professor.review SET visible = false WHERE id IN (986001, 986003)`)
	page(1, 0, 5)
	if _, err := store.PinReview(ctx, 986003, true, nil); !errors.Is(err, ErrNotPublic) {
		t.Fatalf("hidden review: got %v, want ErrNotPublic", err)
	}
	if _, err := store.PinReview(ctx, 986099, true, nil); !errors.Is(err, ErrNotFound) {
		t.Fatalf("missing review: got %v, want ErrNotFound", err)
	}
	pin(986001, false)

	var logged int
	if err := db.Pool.QueryRow(ctx, `SELECT count(*) FROM moderation.action_log WHERE target_id IN ('986001', '986002', '986003') AND action = 'edit'`).Scan(&logged); err != nil {
		t.Fatal(err)
	}
	if logged != 3 {
		t.Fatalf("got %d log entries, want 3", logged)
	}
}
