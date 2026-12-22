package v1

import "encoding/json"

type ScheduleTerm struct {
	Code string `json:"code"`
	Name string `json:"name"`
}

// ScheduleCatalogResponse lists every course offered in a term.
type ScheduleCatalogResponse struct {
	// Terms are the terms students can plan for. The first is the default.
	Terms []ScheduleTerm `json:"terms"`
	// Term is the code of the term the courses belong to.
	Term string `json:"term"`
	// UpdatedAt is when seats were last copied from the university.
	UpdatedAt string `json:"updated_at"`
	// Rules are the distinct sets of registration rules that options refer to.
	Rules   []json.RawMessage `json:"rules"`
	Courses []ScheduleCourse  `json:"courses"`
}

type ScheduleCourse struct {
	Tag         string  `json:"tag"`
	Title       string  `json:"title"`
	CreditHours float64 `json:"credit_hours"`
	// Prerequisites is an expression such as "(MATH105|MATH115)&PHYS105", where
	// "?" is a requirement that isn't a course. Empty when there are none.
	Prerequisites string `json:"prerequisites,omitempty"`
	// Corequisites are courses to take in the same term, unless they were passed before.
	Corequisites []string               `json:"corequisites,omitempty"`
	Options      []ScheduleCourseOption `json:"options"`
}

// ScheduleCourseOption is a kind of section a course has, without repeating
// sections that are the same for this purpose.
type ScheduleCourseOption struct {
	Campus string `json:"campus"`
	Open   bool   `json:"open"`
	// Rules is an index into the rules of the response.
	Rules int `json:"rules"`
}

type ScheduleSectionsResponse struct {
	Term     string            `json:"term"`
	Sections []ScheduleSection `json:"sections"`
}

type ScheduleSection struct {
	CRN            string               `json:"crn"`
	CourseTag      string               `json:"course_tag"`
	Title          string               `json:"title"`
	Sequence       string               `json:"sequence"`
	Campus         string               `json:"campus"`
	ScheduleType   string               `json:"schedule_type"`
	CreditHours    float64              `json:"credit_hours"`
	SeatsAvailable int                  `json:"seats_available"`
	Meetings       json.RawMessage      `json:"meetings"`
	Instructors    []ScheduleInstructor `json:"instructors"`
	Linked         bool                 `json:"linked"`
	// Links and Restrictions are null when unknown.
	Links        json.RawMessage `json:"links"`
	Restrictions json.RawMessage `json:"restrictions"`
}

type ScheduleInstructor struct {
	Name           string  `json:"name"`
	IsPrimary      bool    `json:"is_primary"`
	ProfessorEmail *string `json:"professor_email"`
	// Score is null when there are no reviews.
	Score       *float64 `json:"score"`
	ReviewCount int      `json:"review_count"`
}
