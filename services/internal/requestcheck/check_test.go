package requestcheck

import (
	"context"
	"errors"
	"strings"
	"testing"

	"github.com/osamashannak/uaeu-space/services/internal/requestcheck/directory"
)

const (
	uaeu    = "United Arab Emirates University"
	zayed   = "Zayed University"
	sharjah = "University of Sharjah"
)

// checkRequests runs a check against small lists of invented people.
func checkRequests(t *testing.T, requests []Request) map[int64]Check {
	t.Helper()
	list := func(people ...directory.Person) func(context.Context, *directory.Client) ([]directory.Person, error) {
		return func(context.Context, *directory.Client) ([]directory.Person, error) { return people, nil }
	}
	sources := []directory.Source{
		{University: uaeu, Domain: "uaeu.ac.ae", List: list(
			directory.Person{Name: "Rana Haddad", Email: "r.haddad@uaeu.ac.ae", College: "College of Science", Title: "Instructor", URL: "https://list"},
			directory.Person{Name: "Omar Samir Nasser", Email: "onasser@uaeu.ac.ae", College: "College of Science", Title: "Professor"},
			directory.Person{Name: "Huda Karim", Email: "huda.karim@uaeu.ac.ae", College: "College of Law", Title: "Academic Advisor"},
			directory.Person{Name: "Peter Stone", Email: "office@uaeu.ac.ae", College: "College of Law", Title: "Professor"},
			directory.Person{Name: "Grace Hill", Email: "office@uaeu.ac.ae", College: "College of Law", Title: "Professor"},
			directory.Person{Name: "Salem Rashid Darwish", Email: "sdarwish@uaeu.ac.ae", College: "College of Law", Title: "Professor"},
			directory.Person{Name: "Salem Khalid Darwish", Email: "salem.d@uaeu.ac.ae", College: "College of Law", Title: "Professor"},
			directory.Person{Name: "Mona Youssef Tamim Aziz", Email: "maziz@uaeu.ac.ae", College: "College of Law", Title: "Professor"},
			directory.Person{Name: "Hasna Mansoor", Email: "hasna@uaeu.ac.ae", College: "College of Law", Title: "Internship Officer"},
			directory.Person{Name: "Older Page", Email: "older@uaeu.ac.ae", College: "College of Law", Title: "Professor", Older: true},
			directory.Person{Name: "Youssef Mansour Tamim", Email: "ytamim@uaeu.ac.ae", College: "College of Law", Title: "Professor"},
		)},
		{University: zayed, Domain: "zu.ac.ae",
			List: list(
				directory.Person{Name: "Lina Farouk", College: "College of Business", Title: "Professor", URL: "lina"},
				directory.Person{Name: "Adam Woods", College: "College of Business", Title: "Professor", URL: "adam"},
				directory.Person{Name: "Mark Rivers", College: "College of Business", Title: "Professor", URL: "mark"},
			),
			Email: func(_ context.Context, _ *directory.Client, person directory.Person) (string, error) {
				if person.URL == "lina" {
					return "lina.farouk@zu.ac.ae", nil
				}
				return "", nil
			}},
		{University: sharjah, Domain: "sharjah.ac.ae", List: func(context.Context, *directory.Client) ([]directory.Person, error) {
			return nil, errors.New("the site is down")
		}},
	}
	professors := []Professor{
		{Name: "Omar Nasser", Email: "o.naser@uaeu.ac.ae", University: uaeu, College: "College of Science", Visible: true},
		{Name: "Dina Saleh", Aliases: []string{"Dina Qasim"}, Email: "dina@uaeu.ac.ae", University: uaeu, College: "College of Humanities & Social Science", Visible: true},
		{Name: "Hidden Person", Email: "hidden@uaeu.ac.ae", University: uaeu, College: "Unknown"},
		{Name: "Yousef Tamim", Email: "yousef@uaeu.ac.ae", University: uaeu, College: "College of Law", Visible: true},
		{Name: "Sami Aziz", Email: "saziz@sharjah.ac.ae", University: sharjah, College: "College of Law", Visible: true},
	}
	teachers := []Teacher{
		{Name: "Noor Jaber", Email: "700012345@uaeu.ac.ae", College: "College of Humanities and Social Sciences"},
		{Name: "Tariq Bilal", College: "College of Science"},
		{Name: "Faculty 01 Physics TBA"},
	}

	checks := map[int64]Check{}
	for _, check := range NewChecker(t.Context(), directory.NewClient(), sources, requests, professors, teachers).Check(t.Context(), requests) {
		checks[check.RequestID] = check
	}
	return checks
}

func TestCheck(t *testing.T) {
	for _, test := range []struct {
		what     string
		requests []Request // Every request but the first comes from another student and only adds an address.
		want     Result
		email    string
	}{
		{"on the staff list", []Request{{Name: "Haddad, Rana", University: uaeu}}, Add, "r.haddad@uaeu.ac.ae"},
		{"on the staff list, with a wrong address", []Request{{Name: "Rana Hadad", Email: "rana.hadad@uaeu.ac.ae", University: uaeu}}, Add, "r.haddad@uaeu.ac.ae"},
		{"only a first name with the address", []Request{{Name: "Rana", Email: "mailto:r.haddad@uaeu.ac", University: uaeu}}, Add, "r.haddad@uaeu.ac.ae"},
		{"the wrong university, with the address", []Request{{Name: "Rana Haddad", Email: "r.haddad@uaeu.ac.ae", University: zayed}}, Add, "r.haddad@uaeu.ac.ae"},
		{"the wrong university, without an address", []Request{{Name: "Rana Haddad", University: zayed}}, Unclear, ""},
		{"on SpaceRead", []Request{{Name: "Dr. Dina Saleh", University: uaeu}}, Listed, "dina@uaeu.ac.ae"},
		{"on SpaceRead under another name", []Request{{Name: "Dina Qasim", University: uaeu}}, Listed, "dina@uaeu.ac.ae"},
		{"on SpaceRead, but hidden", []Request{{Name: "Hidden Person", University: uaeu}}, Unclear, "hidden@uaeu.ac.ae"},
		{"on SpaceRead, while the staff list is down", []Request{{Name: "Sami Aziz", University: sharjah}}, Listed, "saziz@sharjah.ac.ae"},
		{"maybe on SpaceRead with another address", []Request{{Name: "Youssef Mansour Tamim", University: uaeu}}, Unclear, "ytamim@uaeu.ac.ae"},
		{"someone whose middle names are a professor on SpaceRead", []Request{{Name: "Mona Aziz", University: uaeu}}, Add, "maziz@uaeu.ac.ae"},
		{"on an older page", []Request{{Name: "Older Page", University: uaeu}}, Add, "older@uaeu.ac.ae"},
		{"close to someone who isn't a teacher", []Request{{Name: "Hasan Mansoor", University: uaeu}}, Unclear, ""},
		{"not a teacher", []Request{{Name: "Huda Karim", University: uaeu}}, Unclear, "huda.karim@uaeu.ac.ae"},
		{"an address that belongs to an office", []Request{{Name: "Peter Stone", University: uaeu}}, Unclear, ""},
		{"two people with the name", []Request{{Name: "Salem Darwish", University: uaeu}}, Unclear, ""},
		{"two people with the name, and the address of one", []Request{{Name: "Salem Darwish", Email: "salem.d@uaeu.ac.ae", University: uaeu}}, Add, "salem.d@uaeu.ac.ae"},
		{"only in the class search", []Request{{Name: "Jaber, Noor", University: uaeu}}, Add, "700012345@uaeu.ac.ae"},
		{"only in the class search, without an address", []Request{{Name: "Tariq Bilal", University: uaeu}}, Unclear, ""},
		{"an address from one student", []Request{{Name: "Tariq Bilal", Email: "t0bil@uaeu.ac.ae", University: uaeu}}, Unclear, "t0bil@uaeu.ac.ae"},
		{"an address from one student that spells the name", []Request{{Name: "Tariq Bilal", Email: "tbilal@uaeu.ac.ae", University: uaeu}}, Add, "tbilal@uaeu.ac.ae"},
		{"an address from two students", []Request{{Name: "Tariq Bilal", Email: "t0bil@uaeu.ac.ae", University: uaeu}, {Name: "Bilal, Tariq", Email: "t0bil@uaeu.ac.ae", University: uaeu}}, Add, "t0bil@uaeu.ac.ae"},
		{"an address from two students, and one gives nothing else", []Request{{Name: "Tariq Bilal", Email: "t0bil@uaeu.ac.ae", University: uaeu}, {Name: "t0bil@uaeu.ac.ae", University: uaeu}}, Add, "t0bil@uaeu.ac.ae"},
		{"different addresses from two students", []Request{{Name: "Tariq Bilal", Email: "tbilal@uaeu.ac.ae", University: uaeu}, {Name: "Tariq Bilal", Email: "tariq@uaeu.ac.ae", University: uaeu}}, Unclear, "tariq@uaeu.ac.ae"},
		{"an address of someone else", []Request{{Name: "Tariq Bilal", Email: "dina@uaeu.ac.ae", University: uaeu}, {Name: "Tariq Bilal", Email: "dina@uaeu.ac.ae", University: uaeu}}, Unclear, ""},
		{"an address on their own page", []Request{{Name: "Lina Farouk", University: zayed}}, Add, "lina.farouk@zu.ac.ae"},
		{"Zayed's kind of address from one student", []Request{{Name: "Adam Woods", Email: "adam.woods@zu.ac.ae", University: zayed}}, Add, "adam.woods@zu.ac.ae"},
		{"a misspelled address from one student", []Request{{Name: "Mark Rivers", Email: "mark.rivvers@zu.ac.ae", University: zayed}}, Unclear, "mark.rivvers@zu.ac.ae"},
		{"nobody yet", []Request{{Name: "Physics TBA , Faculty 01", University: uaeu}}, Dismiss, ""},
		{"a longer name that is only partly close", []Request{{Name: "Dinah Sami Salehi", University: uaeu}}, Unclear, ""},
		{"a first name and the start of another", []Request{{Name: "Rana Al", University: uaeu}}, Dismiss, ""},
		{"a surname of two letters", []Request{{Name: "Rana KC", University: uaeu}}, Unclear, ""},
		{"only a first name", []Request{{Name: "rana", Email: "rana@gmail.com", University: uaeu}}, Dismiss, ""},
		{"nowhere", []Request{{Name: "Nobody Known", University: uaeu}}, Unclear, ""},
		{"nowhere, while the staff list is down", []Request{{Name: "Nobody Known", University: sharjah}}, Unclear, ""},
		{"a name that starts with Abdul", []Request{{Name: "Abdul Karim", University: uaeu}}, Unclear, ""},
	} {
		for i := range test.requests {
			test.requests[i].ID, test.requests[i].SessionID = int64(i+1), int64(i+1)
		}
		checks := checkRequests(t, test.requests)
		for _, request := range test.requests {
			check, ok := checks[request.ID]
			if !ok || check.Result != test.want || check.Email != test.email {
				t.Errorf("%s: got %+v, want %s %s", test.what, check, test.want, test.email)
			}
			if check.Result == Add && (check.Name == "" || check.University == "" || check.College == "") {
				t.Errorf("%s: details are missing in %+v", test.what, check)
			}
			if check.Note == "" {
				t.Errorf("%s: has no note", test.what)
			}
		}
	}
}

func TestSameStudentTwiceIsNotAgreement(t *testing.T) {
	checks := checkRequests(t, []Request{
		{ID: 1, SessionID: 7, Name: "Tariq Bilal", Email: "t0bil@uaeu.ac.ae", University: uaeu},
		{ID: 2, SessionID: 7, Name: "Tariq Bilal", Email: "t0bil@uaeu.ac.ae", University: uaeu},
	})
	if checks[1].Result != Unclear || checks[2].Result != Unclear {
		t.Errorf("got %+v", checks)
	}
}

func TestNoteCountsStudents(t *testing.T) {
	checks := checkRequests(t, []Request{
		{ID: 1, SessionID: 1, Name: "Nobody Known", Email: "nknown@uaeu.ac.ae", University: uaeu},
		{ID: 2, SessionID: 2, Name: "nobody known", Email: "nknown@uaeu.ac.ae", University: uaeu},
		{ID: 3, SessionID: 3, Name: "Nobody Else", Email: "nelse@uaeu.ac.ae", University: uaeu},
	})
	if !strings.Contains(checks[1].Note, "2 students gave the address nknown@uaeu.ac.ae") || strings.Contains(checks[3].Note, "students") {
		t.Errorf("got %+v", checks)
	}
}

func TestNoteSaysWhyTheListIsMissing(t *testing.T) {
	checks := checkRequests(t, []Request{{ID: 1, Name: "Nobody Known", University: sharjah}})
	if !strings.Contains(checks[1].Note, "the site is down") {
		t.Errorf("got %+v", checks)
	}
}

func TestCollegeUsesTheNameOnSpaceRead(t *testing.T) {
	checks := checkRequests(t, []Request{{ID: 1, Name: "Noor Jaber", University: uaeu}, {ID: 2, Name: "Rana Haddad", University: uaeu}})
	if checks[1].College != "College of Humanities & Social Science" || checks[2].College != "College of Science" {
		t.Errorf("got %q and %q", checks[1].College, checks[2].College)
	}
}
