// Package models describes a university's published class schedule.
package models

import "time"

type Term struct {
	Code string
	Name string
}

// Section is one scheduled class of a course, identified by its CRN within a term.
type Section struct {
	CRN          string
	Subject      string
	SubjectName  string
	CourseNumber string
	Title        string
	Sequence     string
	Campus       string
	ScheduleType string
	PartOfTerm   string
	CreditHours  float64
	// CreditHoursMax is set when students choose how many credit hours to take.
	CreditHoursMax *float64
	// SeatsAvailable is negative when a section is over-enrolled.
	SeatsAvailable int
	MaxEnrollment  int
	Enrollment     int
	// Linked sections must be taken together with another one, like a lecture and its lab.
	Linked      bool
	Attributes  []string
	Instructors []Instructor
	Meetings    []Meeting
}

// CourseTag matches the tags used for SpaceRead courses, like ACCT111.
func (s Section) CourseTag() string {
	return s.Subject + s.CourseNumber
}

type Instructor struct {
	Name    string
	Email   string
	Primary bool
	// ProfessorEmail is the matching SpaceRead professor, or empty when there is none.
	ProfessorEmail string
}

type MeetingKind string

const (
	MeetingClass MeetingKind = "class"
	MeetingFinal MeetingKind = "final"
)

// Meeting is a weekly class or a final exam. Start and End are minutes after
// midnight, and are nil when the university has not set a time.
type Meeting struct {
	Kind      MeetingKind    `json:"kind"`
	Days      []time.Weekday `json:"days"`
	Start     *int           `json:"start"`
	End       *int           `json:"end"`
	StartDate string         `json:"start_date"`
	EndDate   string         `json:"end_date"`
	Building  string         `json:"building,omitempty"`
	Room      string         `json:"room,omitempty"`
}

// Details are the registration rules of a section. A nil list means the rule
// could not be read, and an empty one means there is no such rule.
type Details struct {
	// Links lists the choices for a linked section. Registering needs every CRN of one choice.
	Links         [][]string
	Restrictions  []Restriction
	Prerequisites []Prerequisite
	// Corequisites have to be taken in the same term, unless they were passed before.
	Corequisites []Corequisite
}

// Restriction limits who can register, such as "only the Law college" or "not first years".
type Restriction struct {
	Kind string `json:"kind"`
	// Allowed is true when only the listed values can register, and false when they cannot.
	Allowed bool               `json:"allowed"`
	Values  []RestrictionValue `json:"values"`
}

type RestrictionValue struct {
	Code string `json:"code,omitempty"`
	Name string `json:"name"`
}

// Prerequisite is one line of a prerequisite expression. Lines are read in
// order, joined by Operator and grouped by Open and Close parentheses.
type Prerequisite struct {
	Operator     string `json:"operator,omitempty"`
	Open         string `json:"open,omitempty"`
	Test         string `json:"test,omitempty"`
	Score        string `json:"score,omitempty"`
	Subject      string `json:"subject,omitempty"`
	CourseNumber string `json:"course_number,omitempty"`
	CourseTag    string `json:"course_tag,omitempty"`
	Level        string `json:"level,omitempty"`
	Grade        string `json:"grade,omitempty"`
	Close        string `json:"close,omitempty"`
}

type Corequisite struct {
	// CRN is set when only that section of the course counts.
	CRN          string `json:"crn,omitempty"`
	Subject      string `json:"subject"`
	CourseNumber string `json:"course_number"`
	CourseTag    string `json:"course_tag,omitempty"`
}
