package banner

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"reflect"
	"strconv"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/osamashannak/uaeu-space/services/pkg/schedule/models"
)

const lectureJSON = `{
	"courseReferenceNumber": "32676", "subject": "ACCT", "subjectDescription": "Accounting",
	"courseNumber": "111", "courseTitle": "Finance &amp; Accounting", "sequenceNumber": "01",
	"campusDescription": "Male_Campus", "scheduleTypeDescription": "Lecture", "partOfTerm": "1",
	"creditHours": 3, "creditHourLow": 0, "creditHourHigh": 3, "creditHourIndicator": "OR",
	"seatsAvailable": -8, "maximumEnrollment": 70, "enrollment": 78, "isSectionLinked": true,
	"sectionAttributes": [{"code": "ENGL", "description": "English"}],
	"faculty": [{"displayName": "Yaacob, Hisham", "emailAddress": " Hisham.Yaacob@uaeu.ac.ae", "primaryIndicator": true}],
	"meetingsFaculty": [
		{"meetingTime": {"beginTime": "1230", "endTime": "1345", "startDate": "01/11/2027", "endDate": "05/01/2027",
			"building": "E1", "room": "1027", "meetingType": "CLAS", "tuesday": true, "thursday": true}},
		{"meetingTime": {"beginTime": "0900", "endTime": "1100", "startDate": "05/04/2027", "endDate": "05/04/2027",
			"building": null, "room": null, "meetingType": "FINL", "tuesday": true}},
		{"meetingTime": {"beginTime": null, "endTime": null, "startDate": "01/11/2027", "endDate": "05/01/2027", "meetingType": "CLAS"}}]}`

func intPointer(value int) *int { return &value }

func TestToSection(t *testing.T) {
	var raw rawSection
	if err := json.Unmarshal([]byte(lectureJSON), &raw); err != nil {
		t.Fatal(err)
	}
	got, err := toSection(raw)
	if err != nil {
		t.Fatal(err)
	}
	want := models.Section{
		CRN: "32676", Subject: "ACCT", SubjectName: "Accounting", CourseNumber: "111",
		Title: "Finance & Accounting", Sequence: "01", Campus: "Male_Campus", ScheduleType: "Lecture", PartOfTerm: "1",
		CreditHours: 3, SeatsAvailable: -8, MaxEnrollment: 70, Enrollment: 78, Linked: true,
		Attributes:  []string{"ENGL"},
		Instructors: []models.Instructor{{Name: "Yaacob, Hisham", Email: "hisham.yaacob@uaeu.ac.ae", Primary: true}},
		Meetings: []models.Meeting{
			{Kind: models.MeetingClass, Days: []time.Weekday{time.Tuesday, time.Thursday}, Start: intPointer(750), End: intPointer(825),
				StartDate: "2027-01-11", EndDate: "2027-05-01", Building: "E1", Room: "1027"},
			{Kind: models.MeetingFinal, Days: []time.Weekday{time.Tuesday}, Start: intPointer(540), End: intPointer(660),
				StartDate: "2027-05-04", EndDate: "2027-05-04"},
			{Kind: models.MeetingClass, Days: []time.Weekday{}, StartDate: "2027-01-11", EndDate: "2027-05-01"},
		},
	}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("got  %+v\nwant %+v", got, want)
	}
	if got.CourseTag() != "ACCT111" {
		t.Fatalf("course tag = %q", got.CourseTag())
	}
}

func TestCreditHours(t *testing.T) {
	for name, test := range map[string]struct {
		json string
		low  float64
		max  *float64
	}{
		"catalog value":    {`{"creditHours": null, "creditHourLow": 3, "creditHourHigh": null}`, 3, nil},
		"lab of a lecture": {`{"creditHours": 0, "creditHourLow": 0, "creditHourHigh": 3, "creditHourIndicator": "OR"}`, 0, nil},
		"student chooses":  {`{"creditHours": null, "creditHourLow": 0, "creditHourHigh": 6, "creditHourIndicator": "TO"}`, 0, func() *float64 { v := 6.0; return &v }()},
	} {
		var raw rawSection
		if err := json.Unmarshal([]byte(test.json), &raw); err != nil {
			t.Fatal(err)
		}
		got, err := toSection(raw)
		if err != nil {
			t.Fatal(err)
		}
		if got.CreditHours != test.low || !reflect.DeepEqual(got.CreditHoursMax, test.max) {
			t.Errorf("%s: got %v and %v", name, got.CreditHours, got.CreditHoursMax)
		}
	}
}

// fakeBanner serves a class search with the given number of sections.
type fakeBanner struct {
	total    int
	pageHook func(offset int, w http.ResponseWriter) (handled bool)
	details  map[string]string
}

func (f fakeBanner) start(t *testing.T) *Client {
	t.Helper()
	mux := http.NewServeMux()
	mux.HandleFunc("GET /classSearch/getTerms", func(w http.ResponseWriter, r *http.Request) {
		fmt.Fprint(w, `[{"code": "202720", "description": "Spring 2027 (View Only)"}]`)
	})
	mux.HandleFunc("GET /term/termSelection", func(w http.ResponseWriter, r *http.Request) {
		http.SetCookie(w, &http.Cookie{Name: "JSESSIONID", Value: "abc", Path: "/"})
		fmt.Fprint(w, `<html><head><meta name="synchronizerToken" content="token-1"/></head></html>`)
	})
	mux.HandleFunc("POST /term/search", func(w http.ResponseWriter, r *http.Request) {
		if _, err := r.Cookie("JSESSIONID"); err != nil || r.Header.Get("X-Synchronizer-Token") != "token-1" || r.PostFormValue("term") != "202720" {
			w.WriteHeader(http.StatusForbidden)
		}
	})
	mux.HandleFunc("GET /searchResults/searchResults", func(w http.ResponseWriter, r *http.Request) {
		offset, _ := strconv.Atoi(r.FormValue("pageOffset"))
		if f.pageHook != nil && f.pageHook(offset, w) {
			return
		}
		writePage(w, offset, f.total)
	})
	for path, body := range f.details {
		mux.HandleFunc("/searchResults/"+path, func(w http.ResponseWriter, r *http.Request) {
			if r.FormValue("courseReferenceNumber") == "" || r.FormValue("term") != "202720" {
				w.WriteHeader(http.StatusBadRequest)
				return
			}
			fmt.Fprint(w, body)
		})
	}
	server := httptest.NewServer(mux)
	t.Cleanup(server.Close)
	client := New(server.URL + "/")
	client.retryDelay = time.Millisecond
	return client
}

func writePage(w http.ResponseWriter, offset, total int) {
	var rows []string
	for i := offset; i < min(offset+pageSize, total); i++ {
		rows = append(rows, fmt.Sprintf(`{"courseReferenceNumber": "%05d", "creditHourLow": 3}`, i))
	}
	fmt.Fprintf(w, `{"success": true, "totalCount": %d, "data": [%s]}`, total, strings.Join(rows, ","))
}

func openSession(t *testing.T, client *Client) *Session {
	t.Helper()
	session, err := client.Open(context.Background(), "202720")
	if err != nil {
		t.Fatal(err)
	}
	return session
}

func TestTermsDropsViewOnlyLabel(t *testing.T) {
	terms, err := fakeBanner{}.start(t).Terms(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if want := []models.Term{{Code: "202720", Name: "Spring 2027"}}; !reflect.DeepEqual(terms, want) {
		t.Fatalf("got %+v", terms)
	}
}

func TestSectionsReadsEveryPageInOrder(t *testing.T) {
	sections, err := openSession(t, fakeBanner{total: 1203}.start(t)).Sections(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if len(sections) != 1203 || sections[0].CRN != "00000" || sections[1202].CRN != "01202" {
		t.Fatalf("got %d sections", len(sections))
	}
}

func TestSectionsRetriesServerErrors(t *testing.T) {
	var failures atomic.Int32
	client := fakeBanner{total: 700, pageHook: func(offset int, w http.ResponseWriter) bool {
		if offset == 500 && failures.Add(1) < attempts {
			w.WriteHeader(http.StatusBadGateway)
			return true
		}
		return false
	}}.start(t)
	sections, err := openSession(t, client).Sections(context.Background())
	if err != nil || len(sections) != 700 {
		t.Fatalf("got %d sections, error %v", len(sections), err)
	}
}

func TestSectionsNeverReturnsPartOfTheList(t *testing.T) {
	for name, hook := range map[string]func(int, http.ResponseWriter) bool{
		"page keeps failing": func(offset int, w http.ResponseWriter) bool {
			if offset == 500 {
				w.WriteHeader(http.StatusInternalServerError)
			}
			return offset == 500
		},
		"page is short": func(offset int, w http.ResponseWriter) bool {
			if offset == 500 {
				fmt.Fprint(w, `{"success": true, "totalCount": 1203, "data": []}`)
			}
			return offset == 500
		},
		"page repeats another": func(offset int, w http.ResponseWriter) bool {
			if offset == 500 {
				writePage(w, 0, 1203)
			}
			return offset == 500
		},
		"search is refused": func(offset int, w http.ResponseWriter) bool {
			fmt.Fprint(w, `{"success": false, "totalCount": 0, "data": null}`)
			return true
		},
		"login page instead": func(offset int, w http.ResponseWriter) bool {
			fmt.Fprint(w, `<html>Sign in</html>`)
			return true
		},
	} {
		t.Run(name, func(t *testing.T) {
			session := openSession(t, fakeBanner{total: 1203, pageHook: hook}.start(t))
			if sections, err := session.Sections(context.Background()); err == nil {
				t.Fatalf("expected an error, got %d sections", len(sections))
			}
		})
	}
}

func TestSectionsStartsOverWhenTheListChanges(t *testing.T) {
	var firstPages atomic.Int32
	client := fakeBanner{pageHook: func(offset int, w http.ResponseWriter) bool {
		total := 601
		if offset == 0 && firstPages.Add(1) == 1 {
			total = 600
		}
		writePage(w, offset, total)
		return true
	}}.start(t)
	sections, err := openSession(t, client).Sections(context.Background())
	if err != nil || len(sections) != 601 {
		t.Fatalf("got %d sections, error %v", len(sections), err)
	}
}

func TestSectionsStopsWhenCancelled(t *testing.T) {
	session := openSession(t, fakeBanner{total: 1203}.start(t))
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	if _, err := session.Sections(ctx); err == nil {
		t.Fatal("expected an error")
	}
}

func TestDetailsReadsLinkedChoices(t *testing.T) {
	client := fakeBanner{details: map[string]string{
		"getRestrictions":         `<section aria-labelledby="restrictions">No restriction information available.</section>`,
		"getSectionPrerequisites": `<section aria-labelledby="preReqs">No prerequisite information available.</section>`,
		"getCorequisites":         `<section aria-labelledby="coReqs">No corequisite course information available.</section>`,
		"fetchLinkedSections":     `{"linkedData": [[{"courseReferenceNumber": "1"}, {"courseReferenceNumber": "2"}], [{"courseReferenceNumber": "3"}]]}`,
	}}.start(t)
	session := openSession(t, client)

	details, err := session.Details(context.Background(), "32676", true)
	if err != nil {
		t.Fatal(err)
	}
	want := models.Details{Links: [][]string{{"1", "2"}, {"3"}}, Restrictions: []models.Restriction{}, Prerequisites: []models.Prerequisite{}, Corequisites: []models.Corequisite{}}
	if !reflect.DeepEqual(details, want) {
		t.Fatalf("got %+v", details)
	}

	details, err = session.Details(context.Background(), "32676", false)
	if err != nil || details.Links == nil || len(details.Links) != 0 {
		t.Fatalf("unlinked section: %+v, error %v", details, err)
	}
}

func TestDetailsKeepsWhatCouldBeRead(t *testing.T) {
	client := fakeBanner{details: map[string]string{
		"getRestrictions":         `<html>Server error</html>`,
		"getSectionPrerequisites": prerequisitesPage,
		"getCorequisites":         corequisitesPage,
		"fetchLinkedSections":     `{"linkedData": [[{"courseReferenceNumber": "3"}]]}`,
	}}.start(t)
	details, err := openSession(t, client).Details(context.Background(), "32676", true)
	if err == nil || !strings.Contains(err.Error(), "restrictions of 32676") {
		t.Fatalf("error = %v", err)
	}
	if details.Restrictions != nil || len(details.Prerequisites) != 2 || len(details.Corequisites) != 2 || len(details.Links) != 1 {
		t.Fatalf("got %+v", details)
	}
}

func TestLiveClassSearch(t *testing.T) {
	if os.Getenv("BANNER_LIVE_TEST") != "1" {
		t.Skip("set BANNER_LIVE_TEST=1 to use the real UAEU class search")
	}
	ctx := context.Background()
	client := New(DefaultBaseURL)
	terms, err := client.Terms(ctx)
	if err != nil || len(terms) == 0 {
		t.Fatalf("got %d terms, error %v", len(terms), err)
	}
	session, err := client.Open(ctx, "202720")
	if err != nil {
		t.Fatal(err)
	}
	sections, err := session.Sections(ctx)
	if err != nil || len(sections) == 0 {
		t.Fatalf("got %d sections, error %v", len(sections), err)
	}
	for _, section := range sections {
		if section.Linked {
			details, err := session.Details(ctx, section.CRN, true)
			if err != nil {
				t.Fatal(err)
			}
			t.Logf("%d sections; %s %s: %+v", len(sections), section.CourseTag(), section.CRN, details)
			return
		}
	}
}
