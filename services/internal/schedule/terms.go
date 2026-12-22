package schedule

import (
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/osamashannak/uaeu-space/services/pkg/schedule/models"
)

// upcomingTerms keeps the terms students can still plan for. UAEU term codes
// are the academic year and a semester, so 202710 is Fall 2026, 202720 is
// Spring 2027 and 202730 is Summer 2027. Other endings, like full-year and
// medical terms, are left out.
func upcomingTerms(terms []models.Term, now time.Time) []models.Term {
	var upcoming []models.Term
	for _, term := range terms {
		if end, ok := termEnd(term.Code); ok && now.Before(end) {
			upcoming = append(upcoming, term)
		}
	}
	return upcoming
}

// termEnd is roughly when a semester's final exams are over.
func termEnd(code string) (time.Time, bool) {
	if len(code) != 6 {
		return time.Time{}, false
	}
	year, err := strconv.Atoi(code[:4])
	if err != nil {
		return time.Time{}, false
	}
	switch code[4:] {
	case "10":
		return time.Date(year-1, time.December, 20, 0, 0, 0, 0, time.UTC), true
	case "20":
		return time.Date(year, time.June, 1, 0, 0, 0, 0, time.UTC), true
	case "30":
		return time.Date(year, time.August, 1, 0, 0, 0, 0, time.UTC), true
	}
	return time.Time{}, false
}

// PlanningTerms sorts the terms students can still plan for, starting with the
// one they are most likely registering in.
func PlanningTerms(terms []models.Term, now time.Time) []models.Term {
	planning := upcomingTerms(terms, now)
	slices.SortFunc(planning, func(a, b models.Term) int {
		aClosed, bClosed := registrationClosed(a.Code, now), registrationClosed(b.Code, now)
		if aClosed != bClosed {
			if aClosed {
				return 1
			}
			return -1
		}
		return strings.Compare(a.Code, b.Code)
	})
	return planning
}

// registrationClosed reports whether a term's add and drop week is over, which
// is a few weeks after classes start.
func registrationClosed(code string, now time.Time) bool {
	end, ok := termEnd(code)
	if !ok {
		return true
	}
	switch code[4:] {
	case "10":
		return now.After(time.Date(end.Year(), time.September, 10, 0, 0, 0, 0, time.UTC))
	case "20":
		return now.After(time.Date(end.Year(), time.January, 31, 0, 0, 0, 0, time.UTC))
	default:
		return now.After(time.Date(end.Year(), time.June, 15, 0, 0, 0, 0, time.UTC))
	}
}
