package banner

import (
	"fmt"
	"html"
	"strings"
	"time"

	"github.com/osamashannak/uaeu-space/services/pkg/schedule/models"
)

type rawTerm struct {
	Code        string `json:"code"`
	Description string `json:"description"`
}

type sectionPage struct {
	Success    bool         `json:"success"`
	TotalCount int          `json:"totalCount"`
	Data       []rawSection `json:"data"`
}

type linkedSections struct {
	Choices [][]rawSection `json:"linkedData"`
}

type rawSection struct {
	CRN                 string         `json:"courseReferenceNumber"`
	Subject             string         `json:"subject"`
	SubjectDescription  string         `json:"subjectDescription"`
	CourseNumber        string         `json:"courseNumber"`
	Title               string         `json:"courseTitle"`
	SequenceNumber      string         `json:"sequenceNumber"`
	Campus              string         `json:"campusDescription"`
	ScheduleType        string         `json:"scheduleTypeDescription"`
	PartOfTerm          string         `json:"partOfTerm"`
	CreditHours         *float64       `json:"creditHours"`
	CreditHourLow       *float64       `json:"creditHourLow"`
	CreditHourHigh      *float64       `json:"creditHourHigh"`
	CreditHourIndicator string         `json:"creditHourIndicator"`
	SeatsAvailable      int            `json:"seatsAvailable"`
	MaximumEnrollment   int            `json:"maximumEnrollment"`
	Enrollment          int            `json:"enrollment"`
	Linked              bool           `json:"isSectionLinked"`
	Attributes          []rawAttribute `json:"sectionAttributes"`
	Faculty             []rawFaculty   `json:"faculty"`
	Meetings            []rawMeeting   `json:"meetingsFaculty"`
}

type rawAttribute struct {
	Code string `json:"code"`
}

type rawFaculty struct {
	Email       string `json:"emailAddress"`
	DisplayName string `json:"displayName"`
	Primary     bool   `json:"primaryIndicator"`
}

type rawMeeting struct {
	MeetingTime struct {
		BeginTime   string `json:"beginTime"`
		EndTime     string `json:"endTime"`
		StartDate   string `json:"startDate"`
		EndDate     string `json:"endDate"`
		Building    string `json:"building"`
		Room        string `json:"room"`
		MeetingType string `json:"meetingType"` // "CLAS" or "FINL"
		Sunday      bool   `json:"sunday"`
		Monday      bool   `json:"monday"`
		Tuesday     bool   `json:"tuesday"`
		Wednesday   bool   `json:"wednesday"`
		Thursday    bool   `json:"thursday"`
		Friday      bool   `json:"friday"`
		Saturday    bool   `json:"saturday"`
	} `json:"meetingTime"`
}

func toSections(raw []rawSection) ([]models.Section, error) {
	sections := make([]models.Section, 0, len(raw))
	for _, r := range raw {
		section, err := toSection(r)
		if err != nil {
			return nil, fmt.Errorf("section %s: %w", r.CRN, err)
		}
		sections = append(sections, section)
	}
	return sections, nil
}

func toSection(r rawSection) (models.Section, error) {
	section := models.Section{
		CRN:            r.CRN,
		Subject:        r.Subject,
		SubjectName:    clean(r.SubjectDescription),
		CourseNumber:   r.CourseNumber,
		Title:          clean(r.Title),
		Sequence:       r.SequenceNumber,
		Campus:         clean(r.Campus),
		ScheduleType:   clean(r.ScheduleType),
		PartOfTerm:     r.PartOfTerm,
		SeatsAvailable: r.SeatsAvailable,
		MaxEnrollment:  r.MaximumEnrollment,
		Enrollment:     r.Enrollment,
		Linked:         r.Linked,
		Attributes:     make([]string, 0, len(r.Attributes)),
		Instructors:    make([]models.Instructor, 0, len(r.Faculty)),
		Meetings:       make([]models.Meeting, 0, len(r.Meetings)),
	}

	// Banner only fills creditHours when the section differs from the catalog.
	if r.CreditHourLow != nil {
		section.CreditHours = *r.CreditHourLow
	}
	if r.CreditHours != nil {
		section.CreditHours = *r.CreditHours
	} else if r.CreditHourIndicator != "" {
		section.CreditHoursMax = r.CreditHourHigh
	}

	for _, attribute := range r.Attributes {
		section.Attributes = append(section.Attributes, attribute.Code)
	}
	for _, faculty := range r.Faculty {
		section.Instructors = append(section.Instructors, models.Instructor{
			Name:    clean(faculty.DisplayName),
			Email:   strings.ToLower(strings.TrimSpace(faculty.Email)),
			Primary: faculty.Primary,
		})
	}
	for _, m := range r.Meetings {
		meeting, err := toMeeting(m)
		if err != nil {
			return models.Section{}, err
		}
		section.Meetings = append(section.Meetings, meeting)
	}
	return section, nil
}

func toMeeting(r rawMeeting) (models.Meeting, error) {
	t := r.MeetingTime
	meeting := models.Meeting{
		Kind:     models.MeetingClass,
		Days:     []time.Weekday{},
		Building: clean(t.Building),
		Room:     clean(t.Room),
	}
	if t.MeetingType == "FINL" {
		meeting.Kind = models.MeetingFinal
	}
	for day, meets := range []bool{t.Sunday, t.Monday, t.Tuesday, t.Wednesday, t.Thursday, t.Friday, t.Saturday} {
		if meets {
			meeting.Days = append(meeting.Days, time.Weekday(day))
		}
	}

	var err error
	if meeting.Start, err = minutes(t.BeginTime); err != nil {
		return meeting, err
	}
	if meeting.End, err = minutes(t.EndTime); err != nil {
		return meeting, err
	}
	if meeting.StartDate, err = isoDate(t.StartDate); err != nil {
		return meeting, err
	}
	if meeting.EndDate, err = isoDate(t.EndDate); err != nil {
		return meeting, err
	}
	return meeting, nil
}

// minutes turns Banner's "1430" into minutes after midnight.
func minutes(value string) (*int, error) {
	if value == "" {
		return nil, nil
	}
	parsed, err := time.Parse("1504", value)
	if err != nil {
		return nil, fmt.Errorf("unexpected time %q", value)
	}
	total := parsed.Hour()*60 + parsed.Minute()
	return &total, nil
}

// isoDate turns Banner's "05/04/2027" (month first) into "2027-05-04".
func isoDate(value string) (string, error) {
	if value == "" {
		return "", nil
	}
	parsed, err := time.Parse("01/02/2006", value)
	if err != nil {
		return "", fmt.Errorf("unexpected date %q", value)
	}
	return parsed.Format(time.DateOnly), nil
}

// clean decodes the HTML entities Banner leaves in names and tidies the spacing.
func clean(value string) string {
	return strings.Join(strings.Fields(html.UnescapeString(value)), " ")
}
