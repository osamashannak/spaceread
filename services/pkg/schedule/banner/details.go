package banner

import (
	"bytes"
	"errors"
	"fmt"
	"regexp"
	"strings"

	"github.com/osamashannak/uaeu-space/services/pkg/schedule/models"
	"golang.org/x/net/html"
)

var (
	restrictionHeading = regexp.MustCompile(`^(Must|Cannot) be enrolled in one of the following (.+?):?$`)
	valueWithCode      = regexp.MustCompile(`^(.*?)\s*\(([^()]+)\)$`)

	restrictionKinds = map[string]string{
		"Campuses":       "campus",
		"Classes":        "class_year",
		"Cohorts":        "cohort",
		"Colleges":       "college",
		"Concentrations": "concentration",
		"Degrees":        "degree",
		"Departments":    "department",
		"Levels":         "level",
		"Majors":         "major",
		"Minors":         "minor",
		"Programs":       "program",
		"Fields of Study (Major, Minor or Concentration)": "field_of_study",
	}
)

// parseRestrictions reads headings followed by indented values. An unknown kind
// of restriction is an error, so that a rule is never dropped silently.
func parseRestrictions(page []byte) ([]models.Restriction, error) {
	section, err := labelledSection(page, "restrictions")
	if err != nil {
		return nil, err
	}
	restrictions := []models.Restriction{}
	for node := range section.Descendants() {
		if node.Type != html.ElementNode || node.Data != "span" {
			continue
		}
		value := text(node)
		switch attribute(node, "class") {
		case "status-bold":
			if value == "Not all restrictions are applicable." {
				continue
			}
			heading := restrictionHeading.FindStringSubmatch(value)
			if heading == nil || restrictionKinds[heading[2]] == "" {
				return nil, fmt.Errorf("unknown restriction %q", value)
			}
			restrictions = append(restrictions, models.Restriction{
				Kind:    restrictionKinds[heading[2]],
				Allowed: heading[1] == "Must",
				Values:  []models.RestrictionValue{},
			})
		case "detail-popup-indentation":
			if len(restrictions) == 0 {
				return nil, fmt.Errorf("restriction value %q has no heading", value)
			}
			current := &restrictions[len(restrictions)-1]
			parsed := models.RestrictionValue{Name: value}
			if match := valueWithCode.FindStringSubmatch(value); match != nil {
				parsed = models.RestrictionValue{Name: match[1], Code: match[2]}
			}
			current.Values = append(current.Values, parsed)
		}
	}
	return restrictions, nil
}

func parsePrerequisites(page []byte) ([]models.Prerequisite, error) {
	section, err := labelledSection(page, "preReqs")
	if err != nil {
		return nil, err
	}
	prerequisites := []models.Prerequisite{}
	for _, cells := range tableRows(section) {
		if len(cells) != 9 {
			return nil, fmt.Errorf("prerequisite row has %d columns", len(cells))
		}
		prerequisites = append(prerequisites, models.Prerequisite{
			Operator:     strings.ToLower(cells[0]),
			Open:         cells[1],
			Test:         cells[2],
			Score:        cells[3],
			Subject:      cells[4],
			CourseNumber: cells[5],
			Level:        cells[6],
			Grade:        cells[7],
			Close:        cells[8],
		})
	}
	return prerequisites, nil
}

func parseCorequisites(page []byte) ([]models.Corequisite, error) {
	section, err := labelledSection(page, "coReqs")
	if err != nil {
		return nil, err
	}
	corequisites := []models.Corequisite{}
	for _, cells := range tableRows(section) {
		switch len(cells) {
		case 3: // subject, number and title
			corequisites = append(corequisites, models.Corequisite{Subject: cells[0], CourseNumber: cells[1]})
		case 5: // the same between the CRN and the section number
			corequisites = append(corequisites, models.Corequisite{CRN: cells[0], Subject: cells[1], CourseNumber: cells[2]})
		default:
			return nil, fmt.Errorf("corequisite row has %d columns", len(cells))
		}
	}
	return corequisites, nil
}

// tableRows returns the text of each cell, without the heading row.
func tableRows(section *html.Node) [][]string {
	var rows [][]string
	for row := range section.Descendants() {
		if row.Type != html.ElementNode || row.Data != "tr" {
			continue
		}
		var cells []string
		for cell := range row.ChildNodes() {
			if cell.Type == html.ElementNode && cell.Data == "td" {
				cells = append(cells, text(cell))
			}
		}
		if len(cells) > 0 {
			rows = append(rows, cells)
		}
	}
	return rows
}

// labelledSection finds the part of a page holding the answer. Error and login
// pages don't have it, so they can't be mistaken for "no restrictions".
func labelledSection(page []byte, label string) (*html.Node, error) {
	document, err := html.Parse(bytes.NewReader(page))
	if err != nil {
		return nil, err
	}
	for node := range document.Descendants() {
		if node.Type == html.ElementNode && attribute(node, "aria-labelledby") == label {
			return node, nil
		}
	}
	return nil, errors.New("unexpected page")
}

func attribute(node *html.Node, name string) string {
	for _, attribute := range node.Attr {
		if attribute.Key == name {
			return attribute.Val
		}
	}
	return ""
}

func text(node *html.Node) string {
	var builder strings.Builder
	for child := range node.Descendants() {
		if child.Type == html.TextNode {
			builder.WriteString(child.Data)
		}
	}
	return clean(builder.String())
}
