package directory

import (
	"context"
	"fmt"
	"strings"
	"time"

	"golang.org/x/net/html"
)

const (
	ausSite     = "https://www.aus.edu"
	ausList     = ausSite + "/academics/faculty-hub"
	ausMaxPages = 80
	// The site's robots.txt asks for this.
	ausPause = 10 * time.Second
)

// listAUS leaves the addresses out, because the site hides them from programs.
func listAUS(ctx context.Context, client *Client) ([]Person, error) {
	var people []Person
	for number := range ausMaxPages {
		body, err := client.get(ctx, fmt.Sprintf("%s?page=%d", ausList, number), min(client.pause*10, ausPause))
		if err != nil {
			return nil, err
		}
		page, err := html.Parse(strings.NewReader(string(body)))
		if err != nil {
			return nil, err
		}
		found, more := readAUS(page)
		people = append(people, found...)
		if !more {
			break
		}
	}
	if len(people) == 0 {
		return nil, errNobody
	}
	return people, nil
}

func readAUS(page *html.Node) (people []Person, more bool) {
	// Each card has its college's number, and the search form has the name for it.
	colleges := map[string]string{}
	for option := range page.Descendants() {
		if isElement(option, "option", "") && attribute(option.Parent, "id") == "edit-og-group-ref-target-id-entityreference-filter" {
			colleges["college-"+attribute(option, "value")] = text(option)
		}
	}
	for node := range page.Descendants() {
		if isElement(node, "li", "pager-next") && find(node, "a", "") != nil {
			more = true
		}
		if !isElement(node, "div", "node-faculty-member") {
			continue
		}
		link, title := find(node, "a", ""), find(node, "div", "title")
		name := cleanName(text(title))
		if link == nil || name == "" {
			continue
		}
		person := Person{Name: name, Title: text(find(node, "div", "field-name-field-faculty-title")), URL: ausSite + attribute(link, "href")}
		for _, class := range strings.Fields(attribute(title, "class")) {
			if college := colleges[class]; college != "" {
				person.College = college
			}
		}
		people = append(people, person)
	}
	return people, more
}
