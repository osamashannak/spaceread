package directory

import (
	"context"
	"crypto/tls"
	"fmt"
	"net/http"
	"net/url"
	"strings"

	"golang.org/x/net/html"

	"github.com/osamashannak/uaeu-space/services/pkg/logging"
)

const zayedColleges = "https://www.zu.ac.ae/main/en/colleges/colleges/"

var zayedLists = []struct{ folder, name string }{
	{"__college_of_arts_and_creative_enterprises/faculty_and_staff/", "College of Arts and Creative Enterprises"},
	{"__college_of_business/faculty_and_staff/", "College of Business"},
	{"__college_of_comm_media_sciences/faculty-and-staff/", "College of Communication and Media Sciences"},
	{"__college_of_humanities_and_social_sciences/faculty_and_staff/", "College of Humanities and Social Sciences"},
	{"__college_of_interdisciplinary_studies/faculty_and_staff/", "College of Interdisciplinary Studies"},
	{"__college_of_natural_and_health_sciences/faculty_and_staff/", "College of Natural and Health Sciences"},
	{"__college_of_technological_innovation/faculty_and_staff/", "College of Technological Innovation"},
}

// Pages of departments that moved or closed. They are still on the site, but the lists above don't
// link to them.
var zayedOlderLists = []struct{ page, name string }{
	{"__college_of_humanities_and_social_sciences/faculty_and_staff/_auh/education_department/index", "College of Humanities and Social Sciences"},
	{"__college_of_humanities_and_social_sciences/faculty_and_staff/_dxb/education_department/index", "College of Humanities and Social Sciences"},
	{"__college_of_humanities_and_social_sciences/faculty_and_staff/_ed_faculty_and_staff/index", "College of Humanities and Social Sciences"},
	{"__college_of_natural_and_health_sciences/faculty_and_staff/_profiles/index", "College of Natural and Health Sciences"},
	{"__college_of_interdisciplinary_studies/faculty_and_staff/_links/index", "College of Interdisciplinary Studies"},
	{"__university_college/faculty_and_staff/_auh-faculty-and-staff/_auh-faculty-and-staff/index", "College of Interdisciplinary Studies"},
}

// zayedTransport is for a site that drops connections with Go's usual settings. It is older, so this
// leaves out the newest key exchanges and allows the older ciphers that browsers still offer too.
// The certificate is checked as always.
func zayedTransport() *http.Transport {
	ciphers := []uint16{
		tls.TLS_RSA_WITH_AES_128_GCM_SHA256, tls.TLS_RSA_WITH_AES_256_GCM_SHA384,
		tls.TLS_RSA_WITH_AES_128_CBC_SHA, tls.TLS_RSA_WITH_AES_256_CBC_SHA,
	}
	for _, suite := range tls.CipherSuites() {
		ciphers = append(ciphers, suite.ID)
	}
	transport := http.DefaultTransport.(*http.Transport).Clone()
	transport.TLSClientConfig = &tls.Config{
		MinVersion:       tls.VersionTLS12,
		CipherSuites:     ciphers,
		CurvePreferences: []tls.CurveID{tls.X25519, tls.CurveP256, tls.CurveP384},
	}
	return transport
}

// listZayed reads every college's list, and the lists for its campuses and departments. The
// addresses are only on each person's own page, so zayedEmail loads those when they are needed.
func listZayed(ctx context.Context, client *Client) ([]Person, error) {
	var people []Person
	listed := map[string]bool{}
	for _, college := range zayedLists {
		root := zayedColleges + college.folder
		lists := []string{root + "index"}
		read := map[string]bool{lists[0]: true}
		found := 0
		for i := 0; i < len(lists); i++ {
			page, err := client.page(ctx, lists[i])
			if err != nil {
				return nil, err
			}
			cards, children := readZayed(page, lists[i], root)
			for _, person := range cards {
				found++
				if !listed[person.URL] {
					listed[person.URL] = true
					person.College = college.name
					people = append(people, person)
				}
			}
			for _, child := range children {
				if !read[child] {
					read[child] = true
					lists = append(lists, child)
				}
			}
		}
		if found == 0 {
			return nil, fmt.Errorf("%s: %w", root, errNobody)
		}
	}

	for _, older := range zayedOlderLists {
		address := zayedColleges + older.page
		page, err := client.page(ctx, address)
		if err != nil {
			// These can disappear at any time.
			logging.FromContext(ctx).Warnf("could not read an older staff list: %v", err)
			continue
		}
		cards, _ := readZayed(page, address, address)
		for _, person := range cards {
			if !listed[person.URL] {
				listed[person.URL] = true
				person.College, person.Older = older.name, true
				people = append(people, person)
			}
		}
	}
	return people, nil
}

func readZayed(page *html.Node, address, root string) (people []Person, lists []string) {
	for link := range page.Descendants() {
		if !isElement(link, "a", "") {
			continue
		}
		target := zayedAddress(address, attribute(link, "href"))
		if !isElement(link, "a", "inside-media-body") {
			// The lists in these folders are copies that nobody updates.
			if strings.HasPrefix(target, root) && strings.HasSuffix(target, "/index") &&
				!strings.Contains(target, "/_profiles/") && !strings.Contains(target, "/_links/") {
				lists = append(lists, target)
			}
			continue
		}
		var titles []string
		for node := range link.Descendants() {
			if isElement(node, "p", "") {
				titles = append(titles, text(node))
			}
		}
		if name := cleanName(strings.ReplaceAll(text(find(link, "", "media-heading")), "_", " ")); name != "" && target != "" {
			people = append(people, Person{Name: name, Title: clean(strings.Join(titles, " ")), URL: target})
		}
	}
	return people, lists
}

// zayedAddress gives the different links to a page the same address, or nothing for other sites.
func zayedAddress(base, link string) string {
	from, err := url.Parse(base)
	if err != nil || strings.TrimSpace(link) == "" {
		return ""
	}
	target, err := from.Parse(strings.TrimSpace(link))
	if err != nil || (target.Host != "www.zu.ac.ae" && target.Host != "zu.ac.ae") {
		return ""
	}
	path := strings.TrimSuffix(strings.TrimSuffix(strings.ToLower(target.Path), "/"), ".aspx")
	return (&url.URL{Scheme: "https", Host: "www.zu.ac.ae", Path: path}).String()
}

func zayedEmail(ctx context.Context, client *Client, person Person) (string, error) {
	page, err := client.page(ctx, person.URL)
	if err != nil {
		return "", err
	}
	return readZayedEmail(page), nil
}

// readZayedEmail only uses an address that visitors can see. Some links open an address that
// belongs to someone else.
func readZayedEmail(page *html.Node) string {
	for node := range page.Descendants() {
		if attribute(node, "id") == "readable" {
			page = node
			break
		}
	}
	if emails := addressesIn(text(page), "zu.ac.ae"); len(emails) == 1 {
		return emails[0]
	}
	return ""
}
