package database

import (
	"context"
	"fmt"
	"reflect"
	"testing"

	v1 "github.com/osamashannak/uaeu-space/services/internal/api/v1"
)

func TestSimilarProfessors(t *testing.T) {
	store, pool := testStore(t)
	ctx := context.Background()

	exec := func(sql string, args ...any) {
		t.Helper()
		if _, err := pool.Exec(ctx, sql, args...); err != nil {
			t.Fatal(err)
		}
	}
	cleanUp := func() {
		exec(`DELETE FROM professor.review WHERE id BETWEEN 971000 AND 971999`)
		exec(`DELETE FROM professor.professor WHERE email LIKE '%@similar.test'`)
		exec(`DELETE FROM account.session WHERE id BETWEEN 971000 AND 971999`)
	}
	cleanUp()
	defer cleanUp()

	const first = int64(971001)
	students := []int64{first, first + 1, first + 2, first + 3}
	outsider := first + 4
	for _, session := range append([]int64{outsider}, students...) {
		exec(`INSERT INTO account.session (id, token, ip_address) VALUES ($1, $2, '192.0.2.1')`, session, fmt.Sprint("similar-test-", session))
	}
	professor := func(name, university string, visible bool) {
		t.Helper()
		exec(`INSERT INTO professor.professor (email, name, college, university, visible) VALUES ($1, $2, 'College', $3, $4)`,
			name+"@similar.test", name, university, visible)
	}
	next := int64(971100)
	review := func(name string, score int, age string, sessions ...int64) {
		t.Helper()
		for _, session := range sessions {
			next++
			exec(`INSERT INTO professor.review (id, score, positive, content, professor_email, session_id, created_at, visible, sort_index)
				VALUES ($1, $2, true, 'text', $3, $4, NOW() - $5::interval, true, $1)`, next, score, name+"@similar.test", session, age)
		}
	}

	for _, name := range []string{"asked", "most", "second", "tied-a", "tied-b", "repeated", "old", "removed", "waiting"} {
		professor(name, "Similar University", true)
	}
	professor("hidden", "Similar University", false)
	professor("elsewhere", "Another University", true)

	review("asked", 5, "1 day", students...)
	review("most", 5, "1 day", students...)
	review("second", 4, "1 day", students[:3]...)
	// Reviews from others count towards the score, but old ones don't.
	review("second", 2, "1 day", outsider)
	review("second", 1, "3 years", outsider)
	review("tied-b", 3, "1 day", students[:2]...)
	review("tied-a", 3, "1 day", students[1:3]...)
	// One student with many reviews still counts once.
	review("repeated", 5, "1 day", first, first, first, first, first)
	review("old", 5, "3 years", students...)
	review("removed", 5, "1 day", students...)
	exec(`UPDATE professor.review SET deleted_at = NOW() WHERE professor_email = 'removed@similar.test'`)
	review("waiting", 5, "1 day", students...)
	exec(`UPDATE professor.review SET visible = false WHERE professor_email = 'waiting@similar.test'`)
	review("hidden", 5, "1 day", students...)
	review("elsewhere", 5, "1 day", students...)

	similar := func(name string, count int, score float64) v1.SimilarProfessor {
		return v1.SimilarProfessor{ProfessorEmail: name + "@similar.test", ProfessorName: name, ProfessorCollege: "College", ReviewsCount: count, Score: score}
	}
	for _, test := range []struct {
		name     string
		sessions []int64
		want     []v1.SimilarProfessor
	}{
		{"most students in common", students, []v1.SimilarProfessor{similar("most", 4, 5), similar("second", 4, 3.5), similar("tied-a", 2, 3)}},
		{"nobody in common", []int64{971999}, []v1.SimilarProfessor{}},
		{"no reviews", nil, []v1.SimilarProfessor{}},
	} {
		got, err := store.GetSimilarProfessors(ctx, test.sessions, "asked@similar.test", "Similar University")
		if err != nil {
			t.Fatalf("%s: %v", test.name, err)
		}
		if !reflect.DeepEqual(got, test.want) {
			t.Errorf("%s: got %+v, want %+v", test.name, got, test.want)
		}
	}
}
