package database

import (
	"context"
	"testing"
)

func TestGetProfessorCountsAView(t *testing.T) {
	store, pool := testStore(t)
	ctx := context.Background()

	exec := func(sql string) {
		t.Helper()
		if _, err := pool.Exec(ctx, sql); err != nil {
			t.Fatal(err)
		}
	}
	cleanUp := func() { exec(`DELETE FROM professor.professor WHERE email LIKE '%@views.test'`) }
	cleanUp()
	defer cleanUp()

	exec(`INSERT INTO professor.professor (email, name, college, university, visible) VALUES
		('shown@views.test', 'Shown', 'College', 'University', true),
		('hidden@views.test', 'Hidden', 'College', 'University', false)`)

	for _, email := range []string{"shown@views.test", "Shown@Views.test"} {
		professor, err := store.GetProfessor(ctx, email)
		if err != nil || professor == nil || professor.Email != "shown@views.test" || professor.Name != "Shown" {
			t.Errorf("%s = %v, %v", email, professor, err)
		}
	}
	for _, email := range []string{"hidden@views.test", "missing@views.test"} {
		if professor, err := store.GetProfessor(ctx, email); err != nil || professor != nil {
			t.Errorf("%s = %v, %v, want nothing", email, professor, err)
		}
	}

	for email, want := range map[string]int{"shown@views.test": 2, "hidden@views.test": 0} {
		var views int
		if err := pool.QueryRow(ctx, `SELECT views FROM professor.professor WHERE email = $1`, email).Scan(&views); err != nil || views != want {
			t.Errorf("%s has %d views, want %d (%v)", email, views, want, err)
		}
	}
}
