package course

import (
	"compress/gzip"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"reflect"
	"testing"

	v1 "github.com/osamashannak/uaeu-space/services/internal/api/v1"
	"github.com/osamashannak/uaeu-space/services/internal/course/database"
	"github.com/osamashannak/uaeu-space/services/pkg/schedule/models"
)

func TestPrerequisiteExpression(t *testing.T) {
	course := func(operator, open, tag, close string) models.Prerequisite {
		return models.Prerequisite{Operator: operator, Open: open, CourseTag: tag, Close: close}
	}
	tests := []struct {
		name  string
		lines []models.Prerequisite
		want  string
	}{
		{"none", nil, ""},
		{"one course", []models.Prerequisite{course("", "", "CSBP219", "")}, "CSBP219"},
		{"grouped alternatives", []models.Prerequisite{
			course("", "(", "MATH105", ""), course("or", "", "MATH115", ")"), course("and", "", "PHYS105", ""),
		}, "(MATH105|MATH115)&PHYS105"},
		{"nested groups", []models.Prerequisite{
			course("", "((", "A100", ")"), course("Or", "(", "B100", "))"),
		}, "((A100)|(B100))"},
		{"tests and unknown courses", []models.Prerequisite{
			{Test: "Bench Mark", Score: "1"}, {Operator: "or", Subject: "Literature", CourseNumber: "220"},
		}, "?|?"},
	}
	for _, test := range tests {
		if got := prerequisiteExpression(test.lines); got != test.want {
			t.Errorf("%s: got %q, want %q", test.name, got, test.want)
		}
	}
}

func TestScheduleCourses(t *testing.T) {
	law := []models.Restriction{{Kind: "college", Allowed: true, Values: []models.RestrictionValue{{Code: "LW", Name: "Law"}}}}
	courses, rules := scheduleCourses([]database.ScheduleCatalogRow{
		{CourseTag: "ACCT111", Title: "Accounting Lab", CreditHours: 0, Campus: "Male_Campus", SeatsAvailable: 9},
		{CourseTag: "ACCT111", Title: "Accounting", CreditHours: 3, Campus: "Male_Campus", SeatsAvailable: 5},
		{CourseTag: "ACCT111", Title: "Accounting", CreditHours: 3, Campus: "Male_Campus", SeatsAvailable: 2},
		{CourseTag: "ACCT111", Title: "Accounting", CreditHours: 3, Campus: "Male_Campus", SeatsAvailable: -1},
		{CourseTag: "PRVT214", Title: "Contracts", CreditHours: 3, Campus: "Female_Campus", SeatsAvailable: 1, Restrictions: law,
			Prerequisites: []models.Prerequisite{{CourseTag: "PRVT113"}}, Corequisites: []models.Corequisite{{CourseTag: "PRVT215"}, {Subject: "Unknown"}}},
		{CourseTag: "PRVT214", Title: "Contracts", CreditHours: 3, Campus: "Female_Campus", SeatsAvailable: 1, Restrictions: law,
			Corequisites: []models.Corequisite{{CourseTag: "PRVT215"}, {CRN: "7", CourseTag: "PRVT214"}}},
		{CourseTag: "SEMI100", Title: "Seminar", Campus: "Online", SeatsAvailable: 1},
	})
	want := []v1.ScheduleCourse{
		{Tag: "ACCT111", Title: "Accounting", CreditHours: 3, Options: []v1.ScheduleCourseOption{
			{Campus: "Male_Campus", Open: true}, {Campus: "Male_Campus", Open: false}}},
		{Tag: "PRVT214", Title: "Contracts", CreditHours: 3, Prerequisites: "PRVT113", Corequisites: []string{"PRVT215"},
			Options: []v1.ScheduleCourseOption{{Campus: "Female_Campus", Open: true, Rules: 1}}},
		{Tag: "SEMI100", Title: "Seminar", Options: []v1.ScheduleCourseOption{{Campus: "Online", Open: true}}},
	}
	if !reflect.DeepEqual(courses, want) {
		t.Errorf("got %+v, want %+v", courses, want)
	}
	if len(rules) != 2 || string(rules[0]) != "[]" {
		t.Errorf("unexpected rules: %s", rules)
	}
}

func TestScheduleSectionsRejectsBadRequests(t *testing.T) {
	handler := (&Server{}).GetScheduleSections()
	for _, query := range []string{
		"", "term=202720", "courses=ACCT111", "term=202720&courses=,", "term=202720&courses=ACCT111'--",
		"term=202720&courses=A101,A102,A103,A104,A105,A106,A107,A108,A109,A110,A111,AB101,AB102",
		"term=202720&courses=AB101,AB102,AB103,AB104,AB105,AB106,AB107,AB108,AB109,AB110,AB111,AB112,AB113",
	} {
		recorder := httptest.NewRecorder()
		handler.ServeHTTP(recorder, httptest.NewRequest(http.MethodGet, "/schedule/sections?"+query, nil))
		if recorder.Code != http.StatusBadRequest {
			t.Errorf("%q: got status %d", query, recorder.Code)
		}
	}
}

func TestWriteCompressedJSON(t *testing.T) {
	request := httptest.NewRequest(http.MethodGet, "/", nil)
	request.Header.Set("Accept-Encoding", "gzip, br")
	recorder := httptest.NewRecorder()
	writeCompressedJSON(recorder, request, v1.ScheduleSectionsResponse{Term: "202720"})

	reader, err := gzip.NewReader(recorder.Body)
	if err != nil {
		t.Fatal(err)
	}
	var response v1.ScheduleSectionsResponse
	if err := json.NewDecoder(reader).Decode(&response); err != nil || response.Term != "202720" {
		t.Errorf("got %+v, %v", response, err)
	}
}
