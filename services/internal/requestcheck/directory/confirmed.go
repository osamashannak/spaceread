package directory

import (
	_ "embed"
	"encoding/json"
	"fmt"
	"sync"
)

// People the lists leave out, or show without their address or with a misspelled name. Someone read
// these details on the page next to them. The address is missing when the page has none.
//
//go:embed confirmed.json
var confirmedPeople []byte

type confirmedPerson struct {
	University string   `json:"university"`
	Name       string   `json:"name"`
	OtherNames []string `json:"other_names"`
	Email      string   `json:"email"`
	College    string   `json:"college"`
	Title      string   `json:"title"`
	URL        string   `json:"url"`
}

var readConfirmed = sync.OnceValue(func() map[string][]Person {
	var people []confirmedPerson
	if err := json.Unmarshal(confirmedPeople, &people); err != nil {
		panic(fmt.Sprintf("confirmed.json: %v", err))
	}
	byUniversity := map[string][]Person{}
	for _, person := range people {
		byUniversity[person.University] = append(byUniversity[person.University], Person{
			Name: person.Name, OtherNames: person.OtherNames, Email: person.Email,
			College: person.College, Title: person.Title, URL: person.URL,
		})
	}
	return byUniversity
})

// Confirmed returns the people of a university that were looked up by hand.
func Confirmed(university string) []Person {
	return readConfirmed()[university]
}
