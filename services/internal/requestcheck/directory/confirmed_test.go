package directory

import (
	"slices"
	"strings"
	"testing"
)

func TestConfirmed(t *testing.T) {
	count := 0
	seen := map[string]bool{}
	for _, source := range Sources {
		for _, person := range Confirmed(source.University) {
			count++
			if person.Name == "" || person.College == "" || !person.Teaches() || !strings.HasPrefix(person.URL, "https://") {
				t.Errorf("details are missing: %+v", person)
			}
			if person.Email == "" {
				continue
			}
			if emails := addressesIn(person.Email, source.Domain); !slices.Equal(emails, []string{person.Email}) || seen[person.Email] {
				t.Errorf("wrong or repeated address: %+v", person)
			}
			seen[person.Email] = true
		}
	}
	total := 0
	for _, people := range readConfirmed() {
		total += len(people)
	}
	if count == 0 || count != total {
		t.Errorf("%d of %d people have a university that is on SpaceRead", count, total)
	}
}
