package directory

import (
	"context"
	"fmt"

	"golang.org/x/net/html"
)

// Every college's contact page lists its teachers and other staff.
var uaeuColleges = []struct{ folder, name string }{
	{"cos", "College of Science"},
	{"chss", "College of Humanities and Social Sciences"},
	{"eng", "College of Engineering"},
	{"cmhs", "College of Medicine and Health Sciences"},
	{"cbe", "College of Business and Economics"},
	{"cit", "College of Information Technology"},
	{"cedu", "College of Education"},
	{"cl", "College of Law"},
	{"cavm", "College of Agriculture and Veterinary Medicine"},
}

func listUAEU(ctx context.Context, client *Client) ([]Person, error) {
	var people []Person
	for _, college := range uaeuColleges {
		url := "https://www.uaeu.ac.ae/en/" + college.folder + "/contact.shtml"
		page, err := client.page(ctx, url)
		if err != nil {
			return nil, err
		}
		found := readUAEU(page, college.name, url)
		if len(found) == 0 {
			return nil, fmt.Errorf("%s: %w", url, errNobody)
		}
		people = append(people, found...)
	}
	return people, nil
}

// readUAEU reads rows with a name, a title, an address and a phone number.
func readUAEU(page *html.Node, college, url string) []Person {
	var people []Person
	for row := range page.Descendants() {
		if !isElement(row, "tr", "") {
			continue
		}
		var cells []string
		for cell := range row.ChildNodes() {
			if isElement(cell, "td", "") {
				cells = append(cells, text(cell))
			}
		}
		emails := addressesIn(text(row), "uaeu.ac.ae")
		if len(cells) < 3 || len(emails) != 1 {
			continue
		}
		name := cleanName(cells[0])
		if name == "" || address.MatchString(name) {
			continue
		}
		people = append(people, Person{Name: name, Email: emails[0], College: college, Title: cells[1], URL: url})
	}
	return people
}
