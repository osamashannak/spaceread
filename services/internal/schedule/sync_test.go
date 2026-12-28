package schedule

import (
	"context"
	"fmt"
	"net/http"
	"net/http/httptest"
	"reflect"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/osamashannak/uaeu-space/services/pkg/schedule/banner"
	"github.com/osamashannak/uaeu-space/services/pkg/schedule/models"
)

type memoryStore struct {
	professors []Professor
	saved      int
	sections   []models.Section
	needing    []SectionRef
	before     time.Time
	details    map[string]models.Details
	backdated  map[string]time.Duration
}

func (m *memoryStore) Professors(context.Context) ([]Professor, error) { return m.professors, nil }
func (m *memoryStore) SectionCount(context.Context, string) (int, error) {
	return m.saved, nil
}
func (m *memoryStore) SaveSections(_ context.Context, _ models.Term, sections []models.Section) error {
	m.sections = sections
	return nil
}
func (m *memoryStore) SectionsNeedingDetails(_ context.Context, _ string, before time.Time) ([]SectionRef, error) {
	m.before = before
	return m.needing, nil
}
func (m *memoryStore) SaveDetails(_ context.Context, _ string, details []SectionDetails) error {
	if m.details == nil {
		m.details = map[string]models.Details{}
		m.backdated = map[string]time.Duration{}
	}
	for _, d := range details {
		m.details[d.CRN] = d.Details
		m.backdated[d.CRN] = d.Backdate
	}
	return nil
}

// startBanner serves the given sections, and prerequisite pages for every CRN not in broken.
func startBanner(t *testing.T, sections string, broken ...string) (client *banner.Client, detailRequests func() int) {
	t.Helper()
	var mu sync.Mutex
	requests := 0
	mux := http.NewServeMux()
	mux.HandleFunc("/classSearch/getTerms", func(w http.ResponseWriter, r *http.Request) {
		fmt.Fprint(w, `[{"code": "202720", "description": "Spring 2027"}, {"code": "202710", "description": "Fall 2026"}]`)
	})
	mux.HandleFunc("/term/termSelection", func(w http.ResponseWriter, r *http.Request) {
		fmt.Fprint(w, `<meta name="synchronizerToken" content="token">`)
	})
	mux.HandleFunc("/term/search", func(w http.ResponseWriter, r *http.Request) {})
	mux.HandleFunc("/searchResults/searchResults", func(w http.ResponseWriter, r *http.Request) {
		fmt.Fprintf(w, `{"success": true, "totalCount": %d, "data": [%s]}`, strings.Count(sections, "courseReferenceNumber"), sections)
	})
	mux.HandleFunc("/searchResults/getRestrictions", func(w http.ResponseWriter, r *http.Request) {
		mu.Lock()
		requests++
		mu.Unlock()
		for _, crn := range broken {
			if r.FormValue("courseReferenceNumber") == crn || crn == "all" {
				w.WriteHeader(http.StatusNotFound)
				return
			}
		}
		fmt.Fprint(w, `<section aria-labelledby="restrictions"></section>`)
	})
	mux.HandleFunc("/searchResults/getSectionPrerequisites", func(w http.ResponseWriter, r *http.Request) {
		fmt.Fprint(w, `<section aria-labelledby="preReqs"><table><tr><td></td><td></td><td></td><td></td><td>Accounting</td><td>100</td><td></td><td>D</td><td></td></tr></table></section>`)
	})
	mux.HandleFunc("/searchResults/getCorequisites", func(w http.ResponseWriter, r *http.Request) {
		fmt.Fprint(w, `<section aria-labelledby="coReqs"><table><tr><td>Accounting</td><td>520</td><td>Lab</td></tr></table></section>`)
	})
	server := httptest.NewServer(mux)
	t.Cleanup(server.Close)
	return banner.New(server.URL), func() int { mu.Lock(); defer mu.Unlock(); return requests }
}

const threeSections = `
	{"courseReferenceNumber": "1", "subject": "ACCT", "subjectDescription": "Accounting", "courseNumber": "111", "faculty": [{"displayName": "Yaacob, Hisham"}]},
	{"courseReferenceNumber": "2", "subject": "ACCT", "subjectDescription": "Accounting", "courseNumber": "520", "faculty": [{"displayName": "Someone Else"}]},
	{"courseReferenceNumber": "3", "subject": "ACCT", "subjectDescription": "Accounting", "courseNumber": "601"}`

func newSyncer(client *banner.Client, store Store) *Syncer {
	syncer := New(client, store, Options{Terms: []string{"202720"}, DetailsMaxAge: 24 * time.Hour})
	syncer.now = func() time.Time { return time.Date(2026, 12, 22, 9, 0, 0, 0, time.UTC) }
	return syncer
}

func TestRunSavesUndergraduateSectionsAndDetails(t *testing.T) {
	client, _ := startBanner(t, threeSections, "2")
	store := &memoryStore{
		professors: []Professor{{Email: "hisham@uaeu.ac.ae", Name: "Hisham Yaacob"}},
		needing:    []SectionRef{{CRN: "1"}, {CRN: "2"}},
	}
	if err := newSyncer(client, store).Run(context.Background()); err != nil {
		t.Fatal(err)
	}
	if len(store.sections) != 2 || store.sections[0].CRN != "1" || store.sections[1].CRN != "2" {
		t.Fatalf("saved %+v, want the two undergraduate sections", store.sections)
	}
	if got := store.sections[0].Instructors[0].ProfessorEmail; got != "hisham@uaeu.ac.ae" {
		t.Fatalf("professor = %q", got)
	}
	if got := store.sections[1].Instructors[0].ProfessorEmail; got != "" {
		t.Fatalf("unknown instructor matched %q", got)
	}
	if want := time.Date(2026, 12, 21, 9, 0, 0, 0, time.UTC); !store.before.Equal(want) {
		t.Fatalf("refreshing details older than %v, want %v", store.before, want)
	}
	if got := store.details["1"]; got.Restrictions == nil || got.Prerequisites[0].CourseTag != "ACCT100" || got.Corequisites[0].CourseTag != "ACCT520" {
		t.Fatalf("details of 1 = %+v", got)
	}
	// Section 2's restrictions are broken, but the rest is still saved.
	if got, ok := store.details["2"]; !ok || got.Restrictions != nil || len(got.Prerequisites) != 1 {
		t.Fatalf("details of 2 = %+v", got)
	}
}

func TestRunKeepsSavedSectionsWhenTheListCollapses(t *testing.T) {
	for name, test := range map[string]struct {
		sections string
		saved    int
	}{
		"empty":        {``, 1},
		"mostly empty": {threeSections, 2903},
	} {
		client, _ := startBanner(t, test.sections)
		store := &memoryStore{saved: test.saved}
		if err := newSyncer(client, store).Run(context.Background()); err == nil {
			t.Errorf("%s: expected an error", name)
		}
		if store.sections != nil {
			t.Errorf("%s: sections were replaced", name)
		}
	}
}

func TestRunSkipsTermsWithoutSections(t *testing.T) {
	client, _ := startBanner(t, "")
	store := &memoryStore{}
	if err := newSyncer(client, store).Run(context.Background()); err != nil {
		t.Fatal(err)
	}
	if store.sections != nil {
		t.Fatal("nothing should be saved")
	}
}

func TestCourseTagsFromSubjectNames(t *testing.T) {
	courses := newCourseIndex()
	for _, section := range []models.Section{
		{SubjectName: "Accounting", Subject: "ACCT", CourseNumber: "111"},
		{SubjectName: "Psychology", Subject: "PSYC", CourseNumber: "100"},
		{SubjectName: "Psychology", Subject: "PSYC", CourseNumber: "500"},
		{SubjectName: "Psychology", Subject: "PSY", CourseNumber: "500"},
	} {
		courses.add(section)
	}
	for _, test := range []struct{ name, number, want string }{
		{"Accounting", "100", "ACCT100"}, // not offered this term, but there is only one Accounting
		{"Psychology", "100", "PSYC100"},
		{"Psychology", "500", ""}, // offered under both codes
		{"Psychology", "200", ""}, // offered under neither
		{"Fine Arts", "100", ""},
		{"", "", ""},
	} {
		if got := courses.tag(test.name, test.number); got != test.want {
			t.Errorf("%s %s: got %q, want %q", test.name, test.number, got, test.want)
		}
	}
}

func TestRunToleratesSectionsThatAlwaysFail(t *testing.T) {
	client, _ := startBanner(t, threeSections, "2")
	store := &memoryStore{}
	// More failures in total than an outage, but few in each batch.
	for i := range 300 {
		store.needing = append(store.needing, SectionRef{CRN: []string{"1", "2", "1", "1", "1", "1"}[i%6]})
	}
	if err := newSyncer(client, store).Run(context.Background()); err != nil {
		t.Fatal(err)
	}
	// A small batch can fail completely when only broken sections are left.
	store.needing, store.details = []SectionRef{{CRN: "2"}}, nil
	if err := newSyncer(client, store).Run(context.Background()); err != nil {
		t.Fatal(err)
	}
	if _, checked := store.details["2"]; !checked {
		t.Fatal("a broken section should be marked as checked, or every run would retry it")
	}
}

func TestRunTriesFailedSectionsAgainTheNextDay(t *testing.T) {
	client, _ := startBanner(t, threeSections, "2")
	for maxAge, want := range map[time.Duration]time.Duration{
		7 * 24 * time.Hour: 6 * 24 * time.Hour,
		12 * time.Hour:     0, // already due sooner than that
	} {
		store := &memoryStore{needing: []SectionRef{{CRN: "1"}, {CRN: "2"}}}
		syncer := newSyncer(client, store)
		syncer.options.DetailsMaxAge = maxAge
		if err := syncer.Run(context.Background()); err != nil {
			t.Fatal(err)
		}
		if store.backdated["1"] != 0 || store.backdated["2"] != want {
			t.Errorf("max age %v: backdated by %v, want 0 for the first and %v for the second", maxAge, store.backdated, want)
		}
	}
}

func TestRunToleratesManySectionsThatAlwaysFail(t *testing.T) {
	client, _ := startBanner(t, threeSections, "2")
	// They're due together, a day after they failed.
	store := &memoryStore{}
	for range 2 * outageFailures {
		store.needing = append(store.needing, SectionRef{CRN: "2", Incomplete: true})
	}
	if err := newSyncer(client, store).Run(context.Background()); err != nil {
		t.Fatal(err)
	}
	if _, checked := store.details["2"]; !checked {
		t.Fatal("they should be marked as checked, or every run would retry them")
	}
	// An outage still stops the run when other sections are due as well.
	client, _ = startBanner(t, threeSections, "all")
	store.details = nil
	for range outageFailures {
		store.needing = append(store.needing, SectionRef{CRN: "1"})
	}
	if err := newSyncer(client, store).Run(context.Background()); err == nil || store.details != nil {
		t.Fatalf("got %v and saved %v, want an error", err, store.details)
	}
}

func TestRunGivesUpDuringAnOutage(t *testing.T) {
	client, requests := startBanner(t, threeSections, "all")
	store := &memoryStore{needing: make([]SectionRef, 1000)}
	if err := newSyncer(client, store).Run(context.Background()); err == nil {
		t.Fatal("expected an error")
	}
	if store.sections == nil {
		t.Fatal("sections should be saved before details are fetched")
	}
	if store.details != nil {
		t.Fatal("sections should not be marked as checked during an outage")
	}
	if got := requests(); got > detailsBatchSize {
		t.Fatalf("sent %d requests before giving up", got)
	}
}

func TestRunRejectsUnknownTerm(t *testing.T) {
	client, _ := startBanner(t, threeSections)
	syncer := newSyncer(client, &memoryStore{})
	syncer.options.Terms = []string{"209910"}
	if err := syncer.Run(context.Background()); err == nil {
		t.Fatal("expected an error")
	}
}

func TestUpcomingTerms(t *testing.T) {
	var published []models.Term
	for _, code := range []string{"202810", "202731", "202730", "202720", "202710", "202700", "202630", "bad"} {
		published = append(published, models.Term{Code: code})
	}
	for day, want := range map[string][]string{
		"2026-12-01": {"202810", "202730", "202720", "202710"},
		"2026-12-22": {"202810", "202730", "202720"},
		"2027-06-10": {"202810", "202730"},
		"2027-08-15": {"202810"},
	} {
		now, err := time.Parse(time.DateOnly, day)
		if err != nil {
			t.Fatal(err)
		}
		var got []string
		for _, term := range upcomingTerms(published, now) {
			got = append(got, term.Code)
		}
		if !reflect.DeepEqual(got, want) {
			t.Errorf("%s: got %v, want %v", day, got, want)
		}
	}
}

func TestPlanningTermsStartWithTheOneBeingRegistered(t *testing.T) {
	saved := []models.Term{{Code: "202730"}, {Code: "202720"}, {Code: "202710"}, {Code: "202810"}}
	for _, test := range []struct {
		now  time.Time
		want string
	}{
		{time.Date(2026, time.September, 1, 0, 0, 0, 0, time.UTC), "202710 202720 202730 202810"},
		{time.Date(2026, time.October, 20, 0, 0, 0, 0, time.UTC), "202720 202730 202810 202710"},
		{time.Date(2027, time.January, 20, 0, 0, 0, 0, time.UTC), "202720 202730 202810"},
		{time.Date(2027, time.April, 20, 0, 0, 0, 0, time.UTC), "202730 202810 202720"},
	} {
		var codes []string
		for _, term := range PlanningTerms(saved, test.now) {
			codes = append(codes, term.Code)
		}
		if got := strings.Join(codes, " "); got != test.want {
			t.Errorf("%s: got %s, want %s", test.now.Format(time.DateOnly), got, test.want)
		}
	}
}

func TestProfessorMatching(t *testing.T) {
	index := newProfessorIndex([]Professor{
		{Email: "Hisham.Yaacob@uaeu.ac.ae", Name: "Dr. Hisham Yaacob"},
		{Email: "maya@uaeu.ac.ae", Name: "Maya Hassan", Aliases: []string{"Maya H. Hassan"}},
		{Email: "ali1@uaeu.ac.ae", Name: "Ali Ahmed"},
		{Email: "ali2@uaeu.ac.ae", Name: "Ahmed Ali"},
		{Email: "omar@uaeu.ac.ae", Name: "Omar"},
	})
	for name, test := range map[string]struct {
		instructor models.Instructor
		want       string
	}{
		"email":              {models.Instructor{Email: "hisham.yaacob@uaeu.ac.ae"}, "Hisham.Yaacob@uaeu.ac.ae"},
		"name in any order":  {models.Instructor{Name: "Yaacob, Hisham"}, "Hisham.Yaacob@uaeu.ac.ae"},
		"alias":              {models.Instructor{Name: "Hassan, Maya H."}, "maya@uaeu.ac.ae"},
		"shared name":        {models.Instructor{Name: "Ali Ahmed"}, ""},
		"single word":        {models.Instructor{Name: "Omar"}, ""},
		"part of a name":     {models.Instructor{Name: "Hisham"}, ""},
		"no name or email":   {models.Instructor{}, ""},
		"email beats a name": {models.Instructor{Name: "Ali Ahmed", Email: "ali2@uaeu.ac.ae"}, "ali2@uaeu.ac.ae"},
	} {
		if got := index.match(test.instructor); got != test.want {
			t.Errorf("%s: got %q, want %q", name, got, test.want)
		}
	}
}
