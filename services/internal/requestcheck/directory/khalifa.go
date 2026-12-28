package directory

import (
	"context"
	"strings"
	"unicode"

	"golang.org/x/net/html"
)

const khalifaList = "https://www.ku.ac.ae/faculty-directory"

func listKhalifa(ctx context.Context, client *Client) ([]Person, error) {
	page, err := client.page(ctx, khalifaList)
	if err != nil {
		return nil, err
	}
	people := readKhalifa(page)
	if len(people) == 0 {
		return nil, errNobody
	}
	return people, nil
}

func readKhalifa(page *html.Node) []Person {
	var people []Person
	for card := range page.Descendants() {
		if !isElement(card, "div", "blk") {
			continue
		}
		link := find(card, "a", "")
		name := cleanName(text(find(card, "span", "name")))
		if link == nil || name == "" {
			continue
		}
		person := Person{
			Name:    capitalize(name),
			College: text(find(card, "span", "department")),
			Title:   text(find(card, "span", "title")),
			URL:     attribute(link, "href"),
		}
		if emails := addressesIn(text(find(card, "span", "email")), "ku.ac.ae"); len(emails) == 1 {
			person.Email = emails[0]
		}
		people = append(people, person)
	}
	return people
}

// capitalize is for names that a page has in small letters and only shows with capitals.
func capitalize(name string) string {
	if name != strings.ToLower(name) {
		return name
	}
	start := true
	return strings.Map(func(r rune) rune {
		if start {
			r = unicode.ToUpper(r)
		}
		start = r == ' ' || r == '-'
		return r
	}, name)
}
