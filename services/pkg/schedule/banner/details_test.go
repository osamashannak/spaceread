package banner

import (
	"reflect"
	"testing"

	"github.com/osamashannak/uaeu-space/services/pkg/schedule/models"
)

// Copied from the class search, including its unbalanced </br>.
const restrictionsPage = `
<section aria-labelledby="restrictions">
    <div class="infoicon"><span class="status-bold">Not all restrictions are applicable.</span></div> <br/>
            <span class="status-bold">Must be enrolled in one of the following Colleges:</span><br/>
                <span class="detail-popup-indentation">Agriculture &amp; Veterinary Med. (AV)</span><br/>
                <span class="detail-popup-indentation">Business &amp; Economics(BE)</span><br/>
        <br/>
            <span class="status-bold">Cannot be enrolled in one of the following Classes:</span><br/>
                <span class="detail-popup-indentation">First Year (Y1)</span><br/>
        <br/>
            <span class="status-bold">Cannot be enrolled in one of the following Cohorts:</span><br/>
                <span class="detail-popup-indentation">Cohort 2025 &quot;Fall&quot; (202610)</span><br/>
        <br/>
                    <span class="status-bold">Must be enrolled in one of the following Fields of Study (Major, Minor or Concentration):</span> <br/>
                    <span class="detail-popup-indentation">Comp&amp;Artificial IntelligenceEN (CAIE)</span><br/>
                </br>
        <br/>
</section>`

const prerequisitesPage = `
<section aria-labelledby="preReqs">
    <h3>Catalog Prerequisites</h3>
    <table class="basePreqTable">
        <thead><tr><th>And/Or</th><th></th><th>Test</th><th>Score</th><th>Subject</th><th>Course Number</th><th>Level</th><th>Grade</th><th></th></tr></thead>
        <tbody>
            <tr><td></td><td>(</td><td></td><td></td><td>Information Technology</td><td>280</td><td>Undergraduate</td><td>D</td><td></td></tr>
            <tr><td>Or</td><td></td><td>IELTS &amp; TOEFL</td><td>5</td><td></td><td></td><td></td><td></td><td>)</td></tr>
        </tbody>
    </table>
</section>`

func TestParseRestrictions(t *testing.T) {
	got, err := parseRestrictions([]byte(restrictionsPage))
	if err != nil {
		t.Fatal(err)
	}
	want := []models.Restriction{
		{Kind: "college", Allowed: true, Values: []models.RestrictionValue{
			{Code: "AV", Name: "Agriculture & Veterinary Med."}, {Code: "BE", Name: "Business & Economics"}}},
		{Kind: "class_year", Values: []models.RestrictionValue{{Code: "Y1", Name: "First Year"}}},
		{Kind: "cohort", Values: []models.RestrictionValue{{Code: "202610", Name: `Cohort 2025 "Fall"`}}},
		{Kind: "field_of_study", Allowed: true, Values: []models.RestrictionValue{{Code: "CAIE", Name: "Comp&Artificial IntelligenceEN"}}},
	}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("got  %+v\nwant %+v", got, want)
	}
}

func TestParsePrerequisites(t *testing.T) {
	got, err := parsePrerequisites([]byte(prerequisitesPage))
	if err != nil {
		t.Fatal(err)
	}
	want := []models.Prerequisite{
		{Open: "(", Subject: "Information Technology", CourseNumber: "280", Level: "Undergraduate", Grade: "D"},
		{Operator: "or", Test: "IELTS & TOEFL", Score: "5", Close: ")"},
	}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("got  %+v\nwant %+v", got, want)
	}
}

func TestUnexpectedPagesAreNotReadAsNoRules(t *testing.T) {
	for name, page := range map[string]string{
		"empty":               ``,
		"login page":          `<html><body>Sign in</body></html>`,
		"unknown restriction": `<section aria-labelledby="restrictions"><span class="status-bold">Special Approvals:</span></section>`,
	} {
		if got, err := parseRestrictions([]byte(page)); err == nil {
			t.Errorf("%s: restrictions = %+v, want an error", name, got)
		}
	}
	if got, err := parsePrerequisites([]byte(`<html></html>`)); err == nil {
		t.Errorf("prerequisites = %+v, want an error", got)
	}
}
