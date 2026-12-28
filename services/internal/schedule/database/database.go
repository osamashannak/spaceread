package database

import (
	"context"
	"encoding/json"
	"time"

	"github.com/osamashannak/uaeu-space/services/internal/schedule"
	"github.com/osamashannak/uaeu-space/services/pkg/database"
	"github.com/osamashannak/uaeu-space/services/pkg/schedule/models"
)

const university = "United Arab Emirates University"

type ScheduleDB struct {
	db *database.DB
}

func New(db *database.DB) *ScheduleDB {
	return &ScheduleDB{db: db}
}

func (s *ScheduleDB) Professors(ctx context.Context) ([]schedule.Professor, error) {
	rows, err := s.db.Pool.Query(ctx, `
		SELECT email, name, COALESCE(aliases, '{}')
		FROM professor.professor
		WHERE visible AND university = $1`, university)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var professors []schedule.Professor
	for rows.Next() {
		var professor schedule.Professor
		if err := rows.Scan(&professor.Email, &professor.Name, &professor.Aliases); err != nil {
			return nil, err
		}
		professors = append(professors, professor)
	}
	return professors, rows.Err()
}

func (s *ScheduleDB) SectionCount(ctx context.Context, term string) (int, error) {
	var count int
	err := s.db.Pool.QueryRow(ctx, `SELECT count(*) FROM schedule.section WHERE term = $1`, term).Scan(&count)
	return count, err
}

type sectionRow struct {
	CRN            string           `json:"crn"`
	CourseTag      string           `json:"course_tag"`
	Subject        string           `json:"subject"`
	CourseNumber   string           `json:"course_number"`
	Title          string           `json:"title"`
	Sequence       string           `json:"sequence"`
	Campus         string           `json:"campus"`
	ScheduleType   string           `json:"schedule_type"`
	PartOfTerm     string           `json:"part_of_term"`
	CreditHours    float64          `json:"credit_hours"`
	CreditHoursMax *float64         `json:"credit_hours_max"`
	SeatsAvailable int              `json:"seats_available"`
	MaxEnrollment  int              `json:"max_enrollment"`
	Enrollment     int              `json:"enrollment"`
	Attributes     []string         `json:"attributes"`
	Meetings       []models.Meeting `json:"meetings"`
	Linked         bool             `json:"linked"`
}

type instructorRow struct {
	CRN            string `json:"crn"`
	Position       int    `json:"position"`
	Name           string `json:"name"`
	Email          string `json:"email"`
	IsPrimary      bool   `json:"is_primary"`
	ProfessorEmail string `json:"professor_email"`
}

// Seats are moving once one section in this many has changed since the last copy.
// Outside of registration, about one in 85 changes in a day and a half.
const movingShare = 50

// SaveSections replaces a term's sections in one transaction, so readers never
// see half a schedule. Registration rules already saved are kept.
func (s *ScheduleDB) SaveSections(ctx context.Context, term models.Term, sections []models.Section) error {
	sectionRows := make([]sectionRow, 0, len(sections))
	instructorRows := []instructorRow{}
	for _, section := range sections {
		sectionRows = append(sectionRows, sectionRow{
			CRN:            section.CRN,
			CourseTag:      section.CourseTag(),
			Subject:        section.Subject,
			CourseNumber:   section.CourseNumber,
			Title:          section.Title,
			Sequence:       section.Sequence,
			Campus:         section.Campus,
			ScheduleType:   section.ScheduleType,
			PartOfTerm:     section.PartOfTerm,
			CreditHours:    section.CreditHours,
			CreditHoursMax: section.CreditHoursMax,
			SeatsAvailable: section.SeatsAvailable,
			MaxEnrollment:  section.MaxEnrollment,
			Enrollment:     section.Enrollment,
			Attributes:     section.Attributes,
			Meetings:       section.Meetings,
			Linked:         section.Linked,
		})
		for i, instructor := range section.Instructors {
			instructorRows = append(instructorRows, instructorRow{
				CRN:            section.CRN,
				Position:       i,
				Name:           instructor.Name,
				Email:          instructor.Email,
				IsPrimary:      instructor.Primary,
				ProfessorEmail: instructor.ProfessorEmail,
			})
		}
	}
	sectionJSON, err := json.Marshal(sectionRows)
	if err != nil {
		return err
	}
	instructorJSON, err := json.Marshal(instructorRows)
	if err != nil {
		return err
	}

	tx, err := s.db.Pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)

	// This has to come before the saved seats are replaced.
	var changed int
	if err := tx.QueryRow(ctx, `
		SELECT count(*)
		FROM schedule.section s
		JOIN jsonb_to_recordset($2::jsonb) AS n(crn text, seats_available integer) ON n.crn = s.crn
		WHERE s.term = $1 AND n.seats_available <> s.seats_available`,
		term.Code, string(sectionJSON)).Scan(&changed); err != nil {
		return err
	}
	if _, err := tx.Exec(ctx, `
		INSERT INTO schedule.term (code, name, synced_at, seats_moving)
		VALUES ($1, $2, now(), $3)
		ON CONFLICT (code) DO UPDATE SET
			name = EXCLUDED.name,
			synced_at = EXCLUDED.synced_at,
			seats_moving = EXCLUDED.seats_moving`,
		term.Code, term.Name, changed*movingShare >= len(sections)); err != nil {
		return err
	}
	if _, err := tx.Exec(ctx, `
		INSERT INTO schedule.section (
			term, crn, course_tag, subject, course_number, title, sequence, campus, schedule_type,
			part_of_term, credit_hours, credit_hours_max, seats_available, max_enrollment, enrollment,
			attributes, meetings, linked)
		SELECT
			$1, crn, course_tag, subject, course_number, title, sequence, campus, schedule_type,
			part_of_term, credit_hours, credit_hours_max, seats_available, max_enrollment, enrollment,
			attributes, meetings, linked
		FROM jsonb_to_recordset($2::jsonb) AS s(
			crn text, course_tag text, subject text, course_number text, title text, sequence text,
			campus text, schedule_type text, part_of_term text, credit_hours numeric, credit_hours_max numeric,
			seats_available integer, max_enrollment integer, enrollment integer, attributes text[],
			meetings jsonb, linked boolean)
		ON CONFLICT (term, crn) DO UPDATE SET
			course_tag = EXCLUDED.course_tag,
			subject = EXCLUDED.subject,
			course_number = EXCLUDED.course_number,
			title = EXCLUDED.title,
			sequence = EXCLUDED.sequence,
			campus = EXCLUDED.campus,
			schedule_type = EXCLUDED.schedule_type,
			part_of_term = EXCLUDED.part_of_term,
			credit_hours = EXCLUDED.credit_hours,
			credit_hours_max = EXCLUDED.credit_hours_max,
			seats_available = EXCLUDED.seats_available,
			max_enrollment = EXCLUDED.max_enrollment,
			enrollment = EXCLUDED.enrollment,
			attributes = EXCLUDED.attributes,
			meetings = EXCLUDED.meetings,
			linked = EXCLUDED.linked,
			-- A section that was linked or unlinked needs its rules fetched again.
			details_checked_at = CASE WHEN section.linked = EXCLUDED.linked THEN section.details_checked_at END`,
		term.Code, string(sectionJSON)); err != nil {
		return err
	}
	if _, err := tx.Exec(ctx, `
		DELETE FROM schedule.section
		WHERE term = $1
			AND crn NOT IN (SELECT s->>'crn' FROM jsonb_array_elements($2::jsonb) AS s)`,
		term.Code, string(sectionJSON)); err != nil {
		return err
	}
	// Only changes are saved, because most sections keep the same numbers for weeks. A section that
	// is gone gets a row without numbers.
	if _, err := tx.Exec(ctx, `
		WITH latest AS (
			SELECT DISTINCT ON (crn) crn, enrollment, max_enrollment, seats_available
			FROM schedule.seat_history
			WHERE term = $1
			ORDER BY crn, day DESC
		), current AS (
			SELECT crn, enrollment, max_enrollment, seats_available
			FROM schedule.section
			WHERE term = $1
		)
		INSERT INTO schedule.seat_history (term, crn, day, enrollment, max_enrollment, seats_available)
		SELECT $1, crn, (now() AT TIME ZONE 'Asia/Dubai')::date,
			current.enrollment, current.max_enrollment, current.seats_available
		FROM latest
		FULL JOIN current USING (crn)
		WHERE (latest.enrollment, latest.max_enrollment, latest.seats_available)
			IS DISTINCT FROM (current.enrollment, current.max_enrollment, current.seats_available)
		ON CONFLICT (term, crn, day) DO UPDATE SET
			enrollment = EXCLUDED.enrollment,
			max_enrollment = EXCLUDED.max_enrollment,
			seats_available = EXCLUDED.seats_available`,
		term.Code); err != nil {
		return err
	}
	if _, err := tx.Exec(ctx, `DELETE FROM schedule.section_instructor WHERE term = $1`, term.Code); err != nil {
		return err
	}
	// The join skips professors removed since the match was made.
	if _, err := tx.Exec(ctx, `
		INSERT INTO schedule.section_instructor (term, crn, position, name, email, is_primary, professor_email)
		SELECT $1, i.crn, i.position, i.name, NULLIF(i.email, ''), i.is_primary, p.email
		FROM jsonb_to_recordset($2::jsonb) AS i(
			crn text, position smallint, name text, email text, is_primary boolean, professor_email text)
		LEFT JOIN professor.professor p ON p.email = i.professor_email`,
		term.Code, string(instructorJSON)); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

func (s *ScheduleDB) SectionsNeedingDetails(ctx context.Context, term string, before time.Time) ([]schedule.SectionRef, error) {
	rows, err := s.db.Pool.Query(ctx, `
		SELECT crn, linked, details_checked_at IS NOT NULL
			AND (links IS NULL OR restrictions IS NULL OR prerequisites IS NULL OR corequisites IS NULL)
		FROM schedule.section
		WHERE term = $1 AND (details_checked_at IS NULL OR details_checked_at < $2)
		ORDER BY details_checked_at NULLS FIRST, crn`, term, before)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var refs []schedule.SectionRef
	for rows.Next() {
		var ref schedule.SectionRef
		if err := rows.Scan(&ref.CRN, &ref.Linked, &ref.Incomplete); err != nil {
			return nil, err
		}
		refs = append(refs, ref)
	}
	return refs, rows.Err()
}

func (s *ScheduleDB) SaveDetails(ctx context.Context, term string, details []schedule.SectionDetails) error {
	type row struct {
		CRN           string                `json:"crn"`
		Links         [][]string            `json:"links"`
		Restrictions  []models.Restriction  `json:"restrictions"`
		Prerequisites []models.Prerequisite `json:"prerequisites"`
		Corequisites  []models.Corequisite  `json:"corequisites"`
		Backdate      float64               `json:"backdate"` // in seconds
	}
	rows := make([]row, 0, len(details))
	for _, d := range details {
		rows = append(rows, row{d.CRN, d.Links, d.Restrictions, d.Prerequisites, d.Corequisites, d.Backdate.Seconds()})
	}
	payload, err := json.Marshal(rows)
	if err != nil {
		return err
	}
	_, err = s.db.Pool.Exec(ctx, `
		UPDATE schedule.section
		SET links = COALESCE(d.links, section.links),
			restrictions = COALESCE(d.restrictions, section.restrictions),
			prerequisites = COALESCE(d.prerequisites, section.prerequisites),
			corequisites = COALESCE(d.corequisites, section.corequisites),
			details_checked_at = now() - make_interval(secs => d.backdate)
		FROM jsonb_to_recordset($2::jsonb) AS d(
			crn text, links jsonb, restrictions jsonb, prerequisites jsonb, corequisites jsonb, backdate double precision)
		WHERE section.term = $1 AND section.crn = d.crn`, term, string(payload))
	return err
}
