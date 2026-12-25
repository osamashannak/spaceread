package database

import (
	"sort"
	"strings"

	v1 "github.com/osamashannak/uaeu-space/services/internal/api/v1"
)

const (
	collegesShown        = 10
	professorsPerCollege = 10
)

// The same college is written in more than one way.
var collegeSpellings = map[string]string{
	"it":                            "Information Technology",
	"humanities and social science": "Humanities and Social Sciences",
	"medicine and health science":   "Medicine and Health Sciences",
}

// collegeName is a college's short name: "Law" for "College of Law". It's empty if the college isn't known.
func collegeName(college string) string {
	// Of several, the first.
	college, _, _ = strings.Cut(college, ";")
	name := strings.Join(strings.Fields(strings.ReplaceAll(college, "&", " and ")), " ")
	if name == "-" || strings.EqualFold(name, "unknown") {
		return ""
	}
	for _, prefix := range []string{"College of ", "School of ", "Faculty of ", "Department of "} {
		if len(name) > len(prefix) && strings.EqualFold(name[:len(prefix)], prefix) {
			name = name[len(prefix):]
			break
		}
	}
	if spelling, ok := collegeSpellings[strings.ToLower(name)]; ok {
		return spelling
	}
	return name
}

// byCollege puts the professors of a college together, in the order they came, and the colleges with the most
// professors first.
func byCollege(professors []v1.ProfessorSummary) []v1.ProfessorSummary {
	type group struct {
		professors []v1.ProfessorSummary
		size       int
	}
	groups := map[string]*group{}
	order := make([]*group, 0)

	for _, professor := range professors {
		name := collegeName(professor.College)
		if name == "" {
			continue
		}
		key := strings.ToLower(name)
		college := groups[key]
		if college == nil {
			college = &group{}
			groups[key] = college
			order = append(order, college)
		}
		college.size++
		if len(college.professors) < professorsPerCollege {
			// Everyone in the group gets the spelling of its first.
			if len(college.professors) > 0 {
				name = college.professors[0].College
			}
			professor.College = name
			college.professors = append(college.professors, professor)
		}
	}

	sort.SliceStable(order, func(a, b int) bool { return order[a].size > order[b].size })
	if len(order) > collegesShown {
		order = order[:collegesShown]
	}

	list := make([]v1.ProfessorSummary, 0)
	for _, college := range order {
		list = append(list, college.professors...)
	}
	return list
}
