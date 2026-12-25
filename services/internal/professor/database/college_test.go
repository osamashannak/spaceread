package database

import (
	"fmt"
	"testing"

	v1 "github.com/osamashannak/uaeu-space/services/internal/api/v1"
)

func TestCollegeName(t *testing.T) {
	for college, want := range map[string]string{
		"College of Law":                            "Law",
		" college of  Science ":                     "Science",
		"University College":                        "University College",
		"College of IT":                             "Information Technology",
		"College of Humanities & Social Science":    "Humanities and Social Sciences",
		"College of Humanities and Social Sciences": "Humanities and Social Sciences",
		"College of Business & Economics":           "Business and Economics",
		"Department of Mathematics":                 "Mathematics",
		"Mathematics":                               "Mathematics",
		"Unknown":                                   "",
		"-":                                         "",
		"College of Interdisciplinary Studies; College of Technological Innovation": "Interdisciplinary Studies",
		"": "",
	} {
		if got := collegeName(college); got != want {
			t.Errorf("%q: got %q, want %q", college, got, want)
		}
	}
}

func TestByCollege(t *testing.T) {
	professor := func(name, college string) v1.ProfessorSummary {
		return v1.ProfessorSummary{Name: name, College: college}
	}
	got := byCollege([]v1.ProfessorSummary{
		professor("a", "College of Law"),
		professor("b", "College of IT"),
		professor("c", ""),
		professor("d", "College of Information Technology"),
	})
	if want := "[b Information Technology] [d Information Technology] [a Law] "; describe(got) != want {
		t.Errorf("got %s, want %s", describe(got), want)
	}

	// Long lists are cut, but a college's place still counts everyone.
	var many []v1.ProfessorSummary
	for i := range 12 {
		many = append(many, professor("only", fmt.Sprint("Small ", i)))
	}
	for range 30 {
		many = append(many, professor("one of many", "Large"))
	}
	got = byCollege(many)
	if len(got) != professorsPerCollege+collegesShown-1 || got[0].College != "Large" || got[professorsPerCollege].College != "Small 0" {
		t.Errorf("got %d professors: %s", len(got), describe(got))
	}

	if got := byCollege(nil); got == nil || len(got) != 0 {
		t.Errorf("nobody: got %v, want an empty list", got)
	}
}

func describe(professors []v1.ProfessorSummary) string {
	text := ""
	for _, p := range professors {
		text += fmt.Sprintf("[%s %s] ", p.Name, p.College)
	}
	return text
}
