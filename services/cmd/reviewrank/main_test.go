package main

import (
	"context"
	"os"
	"testing"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	profDB "github.com/osamashannak/uaeu-space/services/internal/professor/database"
	"github.com/osamashannak/uaeu-space/services/pkg/database"
)

// Set TEST_DATABASE_URL to a migrated, disposable database to run this test.
func TestRefreshBringsBackReviewsFromTheBottom(t *testing.T) {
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

	exec := func(sql string, args ...any) {
		t.Helper()
		if _, err := pool.Exec(ctx, sql, args...); err != nil {
			t.Fatal(err)
		}
	}
	cleanUp := func() {
		exec(`DELETE FROM professor.review WHERE id BETWEEN 973200 AND 973299`)
		exec(`DELETE FROM professor.professor WHERE email = 'refresh@ranking.test'`)
	}
	cleanUp()
	defer cleanUp()

	const useful = int64(1 << 61) // where the group above the lowest one starts
	exec(`INSERT INTO professor.professor (email, name, college, university) VALUES ('refresh@ranking.test', 'Refresh', 'College', 'University')`)
	// Three full batches of old reviews at the bottom, and one that isn't.
	exec(`INSERT INTO professor.review (id, score, positive, content, professor_email, created_at, sort_index)
		SELECT 973200 + n, 3, true, 'Explains well and gives fair exams.', 'refresh@ranking.test', now() - INTERVAL '30 days',
			CASE WHEN n = 7 THEN $1::bigint ELSE n END
		FROM generate_series(1, 7) n`, useful)
	exec(`INSERT INTO professor.review_report (id, review_id, reason, session_id, resolved)
		SELECT 973200 + n, 973202, 'spam', 1, false FROM generate_series(1, 3) n
		UNION ALL SELECT 973210 + n, 973204, 'spam', n, false FROM generate_series(1, 3) n`)

	reviews := profDB.New(&database.DB{Pool: pool})
	if err := process(ctx, reviews, 2, 0, 0, reviews.ListReviewIDsForRankingRefresh); err != nil {
		t.Fatal(err)
	}
	for id := int64(973201); id <= 973207; id++ {
		sortIndex, _, err := reviews.GetReviewSortIndex(ctx, id)
		if err != nil {
			t.Fatal(err)
		}
		switch id {
		case 973204:
			if sortIndex >= useful {
				t.Error("a review that three visitors reported left the bottom")
			}
		case 973207:
			if sortIndex != useful {
				t.Error("an old review that isn't at the bottom doesn't need a new rank")
			}
		default:
			if sortIndex < useful {
				t.Errorf("review %d is still at the bottom", id)
			}
		}
	}
}
