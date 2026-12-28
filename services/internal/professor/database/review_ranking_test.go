package database

import (
	"context"
	"testing"
	"time"
)

func TestReportsThatPutAReviewAtTheBottom(t *testing.T) {
	store, pool := testStore(t)
	ctx := context.Background()

	exec := func(sql string, args ...any) {
		t.Helper()
		if _, err := pool.Exec(ctx, sql, args...); err != nil {
			t.Fatal(err)
		}
	}
	cleanUp := func() {
		exec(`DELETE FROM professor.review WHERE id BETWEEN 973000 AND 973099`)
		exec(`DELETE FROM professor.professor WHERE email = 'reports@ranking.test'`)
	}
	cleanUp()
	defer cleanUp()
	exec(`INSERT INTO professor.professor (email, name, college, university) VALUES ('reports@ranking.test', 'Reports', 'College', 'University')`)

	type report struct {
		session  int
		resolved bool
	}
	for i, test := range []struct {
		name    string
		reports []report
		bottom  bool
	}{
		{"none", nil, false},
		{"three from one visitor", []report{{1, false}, {1, false}, {1, false}}, false},
		{"three that a moderator resolved", []report{{1, true}, {2, true}, {3, true}}, false},
		{"one of three resolved", []report{{1, false}, {2, false}, {3, true}}, false},
		{"three from different visitors", []report{{1, false}, {2, false}, {3, false}}, true},
	} {
		id := int64(973000 + i)
		exec(`INSERT INTO professor.review (id, score, positive, content, professor_email, created_at)
			VALUES ($1, 3, true, 'Explains well and gives fair exams.', 'reports@ranking.test', now() - INTERVAL '30 days')`, id)
		for n, report := range test.reports {
			exec(`INSERT INTO professor.review_report (id, review_id, reason, session_id, resolved) VALUES ($1, $2, 'spam', $3, $4)`,
				id*10+int64(n), id, report.session, report.resolved)
		}
		if _, err := store.RecomputeReviewSortIndex(ctx, id, time.Now()); err != nil {
			t.Fatalf("%s: %v", test.name, err)
		}
		sortIndex, found, err := store.GetReviewSortIndex(ctx, id)
		if err != nil || !found {
			t.Fatalf("%s: found = %v, %v", test.name, found, err)
		}
		if bottom := sortIndex < laneSize; bottom != test.bottom {
			t.Errorf("%s: at the bottom = %v, want %v", test.name, bottom, test.bottom)
		}
	}
}
