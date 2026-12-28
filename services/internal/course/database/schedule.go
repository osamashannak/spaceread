package database

import (
	"context"
	"encoding/json"
	"time"

	v1 "github.com/osamashannak/uaeu-space/services/internal/api/v1"
	"github.com/osamashannak/uaeu-space/services/pkg/schedule/models"
)

// ScheduleTerm is a term with a saved class schedule.
type ScheduleTerm struct {
	models.Term
	SyncedAt time.Time
	// Version changes whenever the term's sections do.
	Version string
}

func (db *CourseDB) GetScheduleTerms(ctx context.Context) ([]ScheduleTerm, error) {
	// A sync saves the sections first and then their rules, a few at a time. It backdates the check of
	// rules that could not all be read, so the latest time alone doesn't show every change.
	rows, err := db.Db.Pool.Query(ctx, `
		SELECT code, name, synced_at, concat_ws(' ', synced_at, (
			SELECT sum(extract(epoch FROM details_checked_at)) FROM schedule.section WHERE term = code))
		FROM schedule.term`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var terms []ScheduleTerm
	for rows.Next() {
		var term ScheduleTerm
		if err := rows.Scan(&term.Code, &term.Name, &term.SyncedAt, &term.Version); err != nil {
			return nil, err
		}
		terms = append(terms, term)
	}
	return terms, rows.Err()
}

// ClaimScheduleRefresh reports whether a term's copy is old enough for a new one.
// The next copy comes sooner while seats are moving. Only one caller gets to
// start it, and a copy that failed isn't tried again within the shorter time.
func (db *CourseDB) ClaimScheduleRefresh(ctx context.Context, term string, moving, calm time.Duration) (bool, error) {
	now := time.Now()
	result, err := db.Db.Pool.Exec(ctx, `
		UPDATE schedule.term
		SET refresh_started_at = $2::timestamptz
		WHERE code = $1
			AND synced_at < CASE WHEN seats_moving THEN $3::timestamptz ELSE $4::timestamptz END
			AND (refresh_started_at IS NULL OR refresh_started_at < $3::timestamptz)`,
		term, now, now.Add(-moving), now.Add(-calm))
	if err != nil {
		return false, err
	}
	return result.RowsAffected() == 1, nil
}

// ScheduleCatalogRow is a section with only what is needed to list its course.
type ScheduleCatalogRow struct {
	CourseTag      string
	Title          string
	CreditHours    float64
	Campus         string
	SeatsAvailable int
	Restrictions   []models.Restriction
	Prerequisites  []models.Prerequisite
	Corequisites   []models.Corequisite
}

func (db *CourseDB) GetScheduleCatalog(ctx context.Context, term string) ([]ScheduleCatalogRow, error) {
	rows, err := db.Db.Pool.Query(ctx, `
		SELECT course_tag, title, credit_hours::float8, campus, seats_available,
			`+planningRestrictions+`, COALESCE(prerequisites, '[]')::text, COALESCE(corequisites, '[]')::text
		FROM schedule.section s
		WHERE term = $1
		ORDER BY course_tag, sequence, crn`, term)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var sections []ScheduleCatalogRow
	for rows.Next() {
		var (
			section                                   ScheduleCatalogRow
			restrictions, prerequisites, corequisites string
		)
		if err := rows.Scan(&section.CourseTag, &section.Title, &section.CreditHours, &section.Campus,
			&section.SeatsAvailable, &restrictions, &prerequisites, &corequisites); err != nil {
			return nil, err
		}
		if err := json.Unmarshal([]byte(restrictions), &section.Restrictions); err != nil {
			return nil, err
		}
		if err := json.Unmarshal([]byte(prerequisites), &section.Prerequisites); err != nil {
			return nil, err
		}
		if err := json.Unmarshal([]byte(corequisites), &section.Corequisites); err != nil {
			return nil, err
		}
		sections = append(sections, section)
	}
	return sections, rows.Err()
}

// planningRestrictions keeps the rules the planner understands. Majors and
// programs are left out, because students aren't asked for them in enough detail.
const planningRestrictions = `
	COALESCE((
		SELECT jsonb_agg(rule)
		FROM jsonb_array_elements(s.restrictions) AS rule
		WHERE rule->>'kind' IN ('campus', 'college', 'class_year')
	), '[]')::text`

// GetScheduleSections returns every section of the courses, and the sections
// that have to be taken with them.
func (db *CourseDB) GetScheduleSections(ctx context.Context, term string, courses []string) ([]v1.ScheduleSection, error) {
	// Scores follow the same rules as professor pages: visible reviews from the last two years.
	rows, err := db.Db.Pool.Query(ctx, `
		WITH wanted AS (
			SELECT * FROM schedule.section WHERE term = $1 AND course_tag = ANY($2::text[])
		), sections AS (
			SELECT * FROM wanted
			UNION
			SELECT * FROM schedule.section
			WHERE term = $1 AND crn IN (
				SELECT jsonb_array_elements_text(choice)
				FROM wanted, jsonb_array_elements(COALESCE(wanted.links, '[]')) AS choice)
		), scores AS (
			SELECT r.professor_email, round(avg(r.score), 2)::float8 AS score, count(*) AS review_count
			FROM professor.review r
			WHERE r.visible AND r.deleted_at IS NULL AND r.created_at >= now() - INTERVAL '2 years'
				AND r.professor_email IN (
					SELECT i.professor_email
					FROM schedule.section_instructor i
					JOIN sections USING (term, crn))
			GROUP BY r.professor_email
		)
		SELECT s.crn, s.course_tag, s.title, s.sequence, s.campus, s.schedule_type, s.credit_hours::float8,
			s.seats_available, s.meetings::text, s.linked, COALESCE(s.links::text, 'null'),
			CASE WHEN s.restrictions IS NULL THEN 'null' ELSE `+planningRestrictions+` END,
			COALESCE((
				SELECT jsonb_agg(jsonb_build_object(
					'name', i.name,
					'is_primary', i.is_primary,
					'professor_email', p.email,
					'score', scores.score,
					'review_count', COALESCE(scores.review_count, 0)
				) ORDER BY i.position)
				FROM schedule.section_instructor i
				LEFT JOIN professor.professor p ON p.email = i.professor_email AND p.visible
				LEFT JOIN scores ON scores.professor_email = p.email
				WHERE i.term = s.term AND i.crn = s.crn
			), '[]')::text
		FROM sections s
		ORDER BY s.course_tag, s.sequence, s.crn`, term, courses)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	sections := make([]v1.ScheduleSection, 0)
	for rows.Next() {
		var (
			section                                    v1.ScheduleSection
			meetings, links, restrictions, instructors string
		)
		if err := rows.Scan(&section.CRN, &section.CourseTag, &section.Title, &section.Sequence, &section.Campus,
			&section.ScheduleType, &section.CreditHours, &section.SeatsAvailable, &meetings, &section.Linked,
			&links, &restrictions, &instructors); err != nil {
			return nil, err
		}
		section.Meetings = json.RawMessage(meetings)
		section.Links = json.RawMessage(links)
		section.Restrictions = json.RawMessage(restrictions)
		if err := json.Unmarshal([]byte(instructors), &section.Instructors); err != nil {
			return nil, err
		}
		sections = append(sections, section)
	}
	return sections, rows.Err()
}
