package database

import (
	"context"
	"fmt"
	"slices"
	"testing"
)

// testVisitors adds six visitors. The first three use the same browser.
func testVisitors(exec func(sql string)) {
	exec(`DELETE FROM account.session WHERE id BETWEEN 980101 AND 980106`)
	exec(`INSERT INTO account.session (id, ip_address, user_agent)
		SELECT 980100 + n, '192.0.2.1', CASE WHEN n <= 3 THEN 'Browser' ELSE 'Browser ' || n END FROM generate_series(1, 6) n`)
}

func TestRepeatedVotes(t *testing.T) {
	db := testDB(t)
	exec := testProfessors(t, db)
	testVisitors(exec)
	exec(`INSERT INTO professor.review_rating (review_id, session_id, value, ip_address, created_at, thumbmark_fingerprint, creep_fingerprint) VALUES
		(980001, 980101, true, '192.0.2.1', '2026-01-01 10:00', 'thumb', 'creep'),
		(980001, 980102, true, '192.0.2.1', '2026-01-01 10:30', 'thumb', 'creep'),
		(980001, 980103, false, '192.0.2.1', '2026-01-05 10:00', '', NULL),
		(980001, 980104, true, '192.0.2.9', '2026-01-09 10:00', 'thumb', 'other'),
		(980001, 980105, true, '192.0.2.8', '2026-01-09 10:00', '', ''),
		(980002, 980106, true, '192.0.2.1', '2026-01-01 10:00', 'thumb', 'creep')`)

	reviewID := int64(980001)
	// Each pair of visitors, and how likely it is that they are one person.
	all := []string{"1-2: 16", "2-4: 6", "1-4: 6", "2-3: 3", "1-3: 3"}
	for minScore, want := range map[int][]string{0: all, 3: all, 4: all[:3], 6: all[:3], 7: all[:1], 16: all[:1], 17: {}} {
		for offset := 0; offset <= len(want); offset++ {
			pairs, err := New(db).ListSuspiciousReviewRatingPairs(context.Background(), ListSuspiciousReviewRatingPairOptions{
				ReviewID: &reviewID, MinScore: minScore, Limit: 2, Offset: offset,
			})
			if err != nil {
				t.Fatal(err)
			}
			got := []string{}
			for _, pair := range pairs {
				got = append(got, fmt.Sprintf("%d-%d: %d", pair.Rating1.SessionID-980100, pair.Rating2.SessionID-980100, pair.SuspicionScore))
			}
			if page := want[offset:min(offset+2, len(want))]; !slices.Equal(got, page) {
				t.Errorf("from %d with a score of %d: got %v, want %v", offset, minScore, got, page)
			}
		}
	}
}

func TestRepeatedReviews(t *testing.T) {
	db := testDB(t)
	exec := testProfessors(t, db)
	testVisitors(exec)
	clean := func() { exec(`DELETE FROM professor.review WHERE id BETWEEN 980101 AND 980106`) }
	clean()
	t.Cleanup(clean)
	// The second and third share an address, and the third and fourth a browser. The fifth
	// shares both but was deleted, and the sixth is about someone else.
	exec(`INSERT INTO professor.review (id, score, positive, content, professor_email, session_id, ip_address, thumbmark_fingerprint, visible, deleted_at) VALUES
		(980101, 1, false, 'Alone', 'admin-a@test', 980101, '192.0.2.1', NULL, true, NULL),
		(980102, 2, false, 'Same address', 'admin-a@test', 980102, '192.0.2.2', NULL, true, NULL),
		(980103, 3, true, 'Both', 'admin-a@test', 980103, '192.0.2.2', 'thumb', true, NULL),
		(980104, 4, true, 'Same browser', 'admin-a@test', 980104, '192.0.2.4', 'thumb', false, NULL),
		(980105, 5, true, 'Deleted', 'admin-a@test', 980105, '192.0.2.2', 'thumb', true, now()),
		(980106, 5, true, 'Elsewhere', 'admin-b@test', 980106, '192.0.2.2', 'thumb', true, NULL)`)

	for visible, want := range map[string][]string{"both": {"2-3"}, "": {"2-3", "3-4"}} {
		pairs, err := New(db).ListSuspiciousReviewPairs(context.Background(), ListSuspiciousReviewPairOptions{
			ProfessorEmail: "admin-a@test", Visible: visible, SimilarityThreshold: 0.9, Limit: 10,
		})
		if err != nil {
			t.Fatal(err)
		}
		got := []string{}
		for _, pair := range pairs {
			got = append(got, fmt.Sprintf("%d-%d", pair.Review1.ID-980100, pair.Review2.ID-980100))
		}
		slices.Sort(got)
		if !slices.Equal(got, want) {
			t.Errorf("visible %q: got %v, want %v", visible, got, want)
		}
	}
}

// The index stands in for similarity() in Postgres, so it has to agree with it.
func TestNameIndexMatchesPostgres(t *testing.T) {
	db := testDB(t)
	names := []string{
		"", "-", "ali", "ahmed al mansoori", "ahmed al-mansoori", "ahmed almansoori", "ahmad al mansoori", "dr. ahmed al mansoori",
		"mansoori ahmed al", "ahmed ahmed al mansoori", "o'neil", "oneil", "jean-paul müller", "jean paul muller", "john smith 2", "john smith",
		"أحمد المنصوري", "احمد المنصوري", "أحمد المنصورى", "مُحَمَّد علي", "محمد علي", "محمد_علي", "李 小龙", "李小龙", "अली", "अल",
		"e\u0301mile", "émile", "emile", "ali ٣", "ali ²", "ali ⅳ", "a\u200cli",
	}
	for _, listed := range names {
		index := newNameIndex()
		index.add(listed)
		for _, name := range names {
			var similarity float32
			if err := db.Pool.QueryRow(context.Background(), `SELECT similarity($1, $2)`, listed, name).Scan(&similarity); err != nil {
				t.Fatal(err)
			}
			for _, limit := range []float64{0.3, 0.5, 0.7, professorRequestLikelyDuplicateSimilarity, 1} {
				if got, want := index.hasSimilar(name, limit), float64(similarity) >= limit; got != want {
					t.Errorf("%q and %q at %v: got %v, but Postgres says %v", listed, name, limit, got, similarity)
				}
			}
		}
	}
}

func TestRequestsForListedProfessors(t *testing.T) {
	db := testDB(t)
	exec := testProfessors(t, db)
	clean := func() { exec(`DELETE FROM professor.professor_request WHERE id BETWEEN 980101 AND 980105`) }
	clean()
	t.Cleanup(clean)
	exec(`INSERT INTO professor.professor_request (id, professor_name, professor_email, university, session_id) VALUES
		(980101, 'Someone Else', 'ADMIN-A@test', 'Other University', 980000),
		(980102, ' kept   NAME ', NULL, 'test university', 980000),
		(980103, 'Kept Name', NULL, 'Third University', 980000),
		(980104, 'Kept Nam', NULL, 'Fourth University', 980000),
		(980105, 'New Person', 'new@test', 'Test University', 980000)`)

	admin := New(db)
	response, err := admin.ListProfessorRequests(context.Background(), ListProfessorRequestOptions{Limit: 100})
	if err != nil {
		t.Fatal(err)
	}
	listed := map[int64]bool{}
	for _, request := range response.Requests {
		listed[request.ID] = request.LikelyDuplicate
	}
	for id, want := range map[int64]bool{980101: true, 980102: true, 980103: true, 980104: false, 980105: false} {
		request, err := admin.GetProfessorRequest(context.Background(), id)
		if err != nil {
			t.Fatal(err)
		}
		if listed[id] != want || request.LikelyDuplicate != want {
			t.Errorf("%d: got %v in the list and %v on its own, want %v", id, listed[id], request.LikelyDuplicate, want)
		}
	}
}
