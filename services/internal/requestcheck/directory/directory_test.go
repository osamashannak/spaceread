package directory

import (
	"context"
	"crypto/tls"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"net/url"
	"reflect"
	"strconv"
	"strings"
	"testing"

	"golang.org/x/net/html"
)

// serve answers for every university's site. The pages have invented people.
func serve(t *testing.T, handler http.HandlerFunc) *Client {
	t.Helper()
	server := httptest.NewServer(handler)
	t.Cleanup(server.Close)
	return &Client{http: server.Client(), sites: func(address string) string {
		site, err := url.Parse(address)
		if err != nil {
			t.Fatal(err)
		}
		return server.URL + "/" + site.Host + site.RequestURI()
	}}
}

func parse(t *testing.T, page string) *html.Node {
	t.Helper()
	document, err := html.Parse(strings.NewReader(page))
	if err != nil {
		t.Fatal(err)
	}
	return document
}

func expect(t *testing.T, got, want []Person) {
	t.Helper()
	if !reflect.DeepEqual(got, want) {
		t.Errorf("got  %+v\nwant %+v", got, want)
	}
}

func TestUAEU(t *testing.T) {
	page := parse(t, `<table>
		<tr><th>Name</th><th>Position</th><th>Email</th></tr>
		<tr><td><p><a href="profile.shtml?email=other@uaeu.ac.ae">Dr. Rana Haddad , PhD</a></p></td><td><p>Instructor</p></td><td><p><a href="mailto:x">R.Haddad@uaeu.ac.ae&nbsp;</a></p></td><td>&nbsp;</td></tr>
		<tr><td>Office</td><td>a@uaeu.ac.ae</td><td>b@uaeu.ac.ae</td></tr>
		<tr><td>c@uaeu.ac.ae</td><td>Professor</td><td>c@uaeu.ac.ae</td></tr>
	</table>`)
	expect(t, readUAEU(page, "College of Science", "https://list"), []Person{
		{Name: "Rana Haddad", Email: "r.haddad@uaeu.ac.ae", College: "College of Science", Title: "Instructor", URL: "https://list"},
	})
}

func TestUAEUWithoutAnyone(t *testing.T) {
	client := serve(t, func(w http.ResponseWriter, r *http.Request) { fmt.Fprint(w, "<h1>404 Page not found!</h1>") })
	if people, err := listUAEU(t.Context(), client); err == nil {
		t.Errorf("got %v", people)
	}
}

func TestKhalifa(t *testing.T) {
	page := parse(t, `<div class="blks"><div class="blk clear col-1"><div class="text">
		<a href="https://www.ku.ac.ae/college-people/rana-al-haddad"><span class="name r">dr. rana al-haddad</span></a>
		<span class="title">Lecturer</span><span class="department">Department of Physics</span>
		<a href="mailto:rana.haddad@ku.ac.ae"><span class="email">rana.haddad@ku.ac.ae</span></a><span class="mobile">1</span>
	</div></div></div>`)
	expect(t, readKhalifa(page), []Person{
		{Name: "Rana Al-Haddad", Email: "rana.haddad@ku.ac.ae", College: "Department of Physics", Title: "Lecturer", URL: "https://www.ku.ac.ae/college-people/rana-al-haddad"},
	})
}

func TestSharjahReadsEveryPage(t *testing.T) {
	client := serve(t, func(w http.ResponseWriter, r *http.Request) {
		page := r.URL.Query().Get("pageNumber")
		json.NewEncoder(w).Encode(map[string]any{
			"TotalCount": sharjahPageSize + 1,
			"StaffMembers": []map[string]string{{
				"Title": "Prof. Person " + page, "URL": "/en/" + page, "AcademicRank": "Professor", "Designation": "Dean",
				"EmailText": "p" + page + "@sharjah.ac.ae", "College": "Sciences ",
			}},
		})
	})
	people, err := listSharjah(t.Context(), client)
	if err != nil {
		t.Fatal(err)
	}
	expect(t, people, []Person{
		{Name: "Person 1", Email: "p1@sharjah.ac.ae", College: "College of Sciences", Title: "Professor Dean", URL: "https://www.sharjah.ac.ae/en/1"},
		{Name: "Person 2", Email: "p2@sharjah.ac.ae", College: "College of Sciences", Title: "Professor Dean", URL: "https://www.sharjah.ac.ae/en/2"},
	})
}

// The search fails for every page that has entry 105 on it.
func TestSharjahSkipsOnlyBrokenEntries(t *testing.T) {
	requests := 0
	client := serve(t, func(w http.ResponseWriter, r *http.Request) {
		requests++
		page, _ := strconv.Atoi(r.URL.Query().Get("pageNumber"))
		size, _ := strconv.Atoi(r.URL.Query().Get("pageSize"))
		members := []map[string]string{}
		for entry := (page-1)*size + 1; entry <= min(page*size, 120); entry++ {
			if entry == 105 {
				fmt.Fprint(w, "<!DOCTYPE html><title>Error</title>")
				return
			}
			members = append(members, map[string]string{"Title": fmt.Sprint("Person ", entry), "URL": "/"})
		}
		json.NewEncoder(w).Encode(map[string]any{"TotalCount": 120, "StaffMembers": members})
	})
	people, err := listSharjah(t.Context(), client)
	if err != nil {
		t.Fatal(err)
	}
	if len(people) != 119 || people[103].Name != "Person 104" || people[104].Name != "Person 106" {
		t.Errorf("got %d people", len(people))
	}
	if requests != 22 {
		t.Errorf("it took %d requests", requests)
	}
}

func TestSharjahWithOnlyErrors(t *testing.T) {
	client := serve(t, func(w http.ResponseWriter, _ *http.Request) { fmt.Fprint(w, "<!DOCTYPE html>") })
	if people, err := listSharjah(t.Context(), client); err == nil {
		t.Errorf("got %d people", len(people))
	}
}

func TestAUSReadsEveryPage(t *testing.T) {
	client := serve(t, func(w http.ResponseWriter, r *http.Request) {
		number := r.URL.Query().Get("page")
		fmt.Fprintf(w, `<select id="edit-og-group-ref-target-id-entityreference-filter"><option value="8"> School of Business Administration </option></select>
			<div class="node node-faculty-member node-teaser"><a href="/faculty/p%[1]s"><div class="title college-8">Dr. Person %[1]s</div>
			<div class="position"><div class="field field-name-field-faculty-title">Professor</div><div>PhD, Somewhere</div></div></a></div>`, number)
		if number == "0" {
			fmt.Fprint(w, `<ul class="pager"><li class="pager-next"><a href="?page=1">next</a></li></ul>`)
		}
	})
	people, err := listAUS(t.Context(), client)
	if err != nil {
		t.Fatal(err)
	}
	expect(t, people, []Person{
		{Name: "Person 0", College: "School of Business Administration", Title: "Professor", URL: "https://www.aus.edu/faculty/p0"},
		{Name: "Person 1", College: "School of Business Administration", Title: "Professor", URL: "https://www.aus.edu/faculty/p1"},
	})
}

// The site can only use an older cipher, which Go doesn't offer by itself.
func TestZayedTransport(t *testing.T) {
	server := httptest.NewUnstartedServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) { fmt.Fprint(w, "ok") }))
	server.TLS = &tls.Config{MaxVersion: tls.VersionTLS12, CipherSuites: []uint16{tls.TLS_RSA_WITH_AES_128_GCM_SHA256}}
	server.StartTLS()
	t.Cleanup(server.Close)

	transport := zayedTransport()
	if _, err := (&http.Client{Transport: transport}).Get(server.URL); err == nil {
		t.Error("accepted a certificate that nobody signed")
	}
	transport.TLSClientConfig.RootCAs = server.Client().Transport.(*http.Transport).TLSClientConfig.RootCAs
	response, err := (&http.Client{Transport: transport}).Get(server.URL)
	if err != nil {
		t.Fatal(err)
	}
	response.Body.Close()
}

func TestZayedFollowsDepartments(t *testing.T) {
	card := `<a class="inside-media-body" href="%s"><p class="design">Chair</p><h4 class="media-heading">%s</h4><p>Professor</p></a>`
	client := serve(t, func(w http.ResponseWriter, r *http.Request) {
		switch {
		case strings.HasSuffix(r.URL.Path, "technological_innovation/faculty_and_staff/index"):
			fmt.Fprintf(w, card+`<a href="_auh/index.aspx">Abu Dhabi</a><a href="_profiles/index.aspx">Old copy</a><a href="https://elsewhere.com/index">Other</a><a href="../../__college_of_business/index">Other college</a>`, "_auh/_profiles/Rana_Haddad.aspx", "Rana Haddad")
		case strings.HasSuffix(r.URL.Path, "_auh/index"):
			fmt.Fprintf(w, card+card+`<a href="index">This page</a>`, "_profiles/rana_haddad", "Rana Haddad", "_profiles/Omar_Nasser.aspx", "Dr. Omar_Nasser")
		case strings.HasSuffix(r.URL.Path, "_ed_faculty_and_staff/index"):
			fmt.Fprintf(w, card, "../_dxb/education_department/_profiles/dina_saleh", "Dina Saleh")
		case strings.Contains(r.URL.Path, "education_department"), strings.Contains(r.URL.Path, "_profiles"), strings.Contains(r.URL.Path, "_links"), strings.Contains(r.URL.Path, "university_college"):
			w.WriteHeader(http.StatusNotFound)
		case strings.HasSuffix(r.URL.Path, "/index"):
			fmt.Fprintf(w, card, "_profiles/someone", "Someone Else")
		default:
			t.Errorf("loaded %s", r.URL)
		}
	})
	people, err := listZayed(t.Context(), client)
	if err != nil {
		t.Fatal(err)
	}
	if len(people) != len(zayedLists)+2 {
		t.Fatalf("got %d people: %+v", len(people), people)
	}
	folder := "https://www.zu.ac.ae/main/en/colleges/colleges/__college_of_technological_innovation/faculty_and_staff/_auh/_profiles/"
	expect(t, people[len(people)-3:], []Person{
		{Name: "Rana Haddad", College: "College of Technological Innovation", Title: "Chair Professor", URL: folder + "rana_haddad"},
		{Name: "Omar Nasser", College: "College of Technological Innovation", Title: "Chair Professor", URL: folder + "omar_nasser"},
		{Name: "Dina Saleh", College: "College of Humanities and Social Sciences", Title: "Chair Professor", Older: true,
			URL: "https://www.zu.ac.ae/main/en/colleges/colleges/__college_of_humanities_and_social_sciences/faculty_and_staff/_dxb/education_department/_profiles/dina_saleh"},
	})
}

func TestZayedEmail(t *testing.T) {
	for _, test := range []struct{ page, want string }{
		{`<div id="readable"><label>Email:</label><a class="email" href="mailto:old@zu.ac.ae">Rana.<b>Haddad</b>@zu.ac.ae</a><p>Bio</p></div><footer>info@zu.ac.ae</footer>`, "rana.haddad@zu.ac.ae"},
		{`<div id="readable"><a class="email" href="mailto:old@zu.ac.ae">Contact Me</a></div>`, ""},
		{`<div id="readable">a@zu.ac.ae b@zu.ac.ae</div>`, ""},
	} {
		if got := readZayedEmail(parse(t, test.page)); got != test.want {
			t.Errorf("got %q, want %q", got, test.want)
		}
	}
}

func TestTeaches(t *testing.T) {
	for title, want := range map[string]bool{"Senior Instructor": true, "Visiting Faculty": true, "Dean": true, "Academic Advisor": false, "Laboratory Specialist": false, "": false} {
		if (Person{Title: title}).Teaches() != want {
			t.Errorf("%q", title)
		}
	}
}

func TestRetriesWhenTheSiteIsBusy(t *testing.T) {
	requests := 0
	client := serve(t, func(w http.ResponseWriter, r *http.Request) {
		requests++
		if requests < attempts {
			w.WriteHeader(http.StatusServiceUnavailable)
		}
	})
	if _, err := client.get(context.Background(), "https://www.ku.ac.ae/", 0); err != nil || requests != attempts {
		t.Errorf("got %v after %d requests", err, requests)
	}
}
