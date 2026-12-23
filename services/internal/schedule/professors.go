package schedule

import (
	"slices"
	"strings"
	"unicode"

	"github.com/osamashannak/uaeu-space/services/pkg/schedule/models"
)

// Professor is a SpaceRead professor that instructors can be matched to.
type Professor struct {
	Email   string
	Name    string
	Aliases []string
}

type professorIndex struct {
	byEmail map[string]string
	// byName holds an empty email for names shared by several professors.
	byName map[string]string
}

func newProfessorIndex(professors []Professor) professorIndex {
	index := professorIndex{byEmail: map[string]string{}, byName: map[string]string{}}
	for _, professor := range professors {
		index.byEmail[strings.ToLower(professor.Email)] = professor.Email
		for _, name := range append([]string{professor.Name}, professor.Aliases...) {
			key := nameKey(name)
			if key == "" {
				continue
			}
			if existing, ok := index.byName[key]; ok && existing != professor.Email {
				index.byName[key] = ""
				continue
			}
			index.byName[key] = professor.Email
		}
	}
	return index
}

// match finds an instructor by email, or by full name because the class search
// leaves out many emails.
func (index professorIndex) match(instructor models.Instructor) string {
	if email := index.byEmail[instructor.Email]; email != "" {
		return email
	}
	return index.byName[nameKey(instructor.Name)]
}

// nameKey ignores word order and punctuation, so "Yaacob, Hisham" and "Hisham
// Yaacob" are the same. Single words are too vague to identify someone.
func nameKey(name string) string {
	words := strings.FieldsFunc(strings.ToLower(name), func(r rune) bool { return !unicode.IsLetter(r) })
	words = slices.DeleteFunc(words, func(word string) bool { return word == "dr" || word == "prof" })
	if len(words) < 2 {
		return ""
	}
	slices.Sort(words)
	return strings.Join(words, " ")
}
