// Package schedule keeps a copy of UAEU's class schedule for the schedule planner.
package schedule

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"sync"
	"time"

	"github.com/osamashannak/uaeu-space/services/pkg/logging"
	"github.com/osamashannak/uaeu-space/services/pkg/schedule/banner"
	"github.com/osamashannak/uaeu-space/services/pkg/schedule/models"
)

const (
	detailsConcurrency = 4
	detailsBatchSize   = 100
	// A batch where most sections fail, and at least this many, means the class
	// search is down or has changed. A few sections always fail.
	outageFailures = 25
	// Sections with details that could not be read are tried again after this long.
	retryDetailsAfter = 24 * time.Hour
)

// SectionRef is a section whose registration rules need fetching.
type SectionRef struct {
	CRN    string
	Linked bool
	// Incomplete means the section was checked before, but some of its rules could never be read.
	Incomplete bool
}

type SectionDetails struct {
	CRN string
	models.Details
	// Backdate makes the check count as this much older, so that the section is due again sooner.
	Backdate time.Duration
}

type Store interface {
	Professors(ctx context.Context) ([]Professor, error)
	SectionCount(ctx context.Context, term string) (int, error)
	// SaveSections replaces the term's sections, removing any that are gone.
	SaveSections(ctx context.Context, term models.Term, sections []models.Section) error
	// SectionsNeedingDetails lists sections whose rules were never checked, or not since before.
	SectionsNeedingDetails(ctx context.Context, term string, before time.Time) ([]SectionRef, error)
	// SaveDetails marks the sections as checked and saves their rules. Rules that
	// could not be read keep their saved value.
	SaveDetails(ctx context.Context, term string, details []SectionDetails) error
}

type Options struct {
	// Terms limits the sync to these term codes. By default every upcoming term is synced.
	Terms []string
	// DetailsMaxAge is how old registration rules can get before they are fetched again.
	DetailsMaxAge time.Duration
}

type Syncer struct {
	banner  *banner.Client
	store   Store
	options Options
	now     func() time.Time
}

func New(client *banner.Client, store Store, options Options) *Syncer {
	return &Syncer{banner: client, store: store, options: options, now: time.Now}
}

// Run copies each term. A term that fails keeps its last good copy and doesn't
// stop the others.
func (s *Syncer) Run(ctx context.Context) error {
	terms, err := s.terms(ctx)
	if err != nil {
		return err
	}
	professors, err := s.store.Professors(ctx)
	if err != nil {
		return fmt.Errorf("list professors: %w", err)
	}
	index := newProfessorIndex(professors)

	var failures []error
	for _, term := range terms {
		if err := s.syncTerm(ctx, term, index); err != nil {
			failures = append(failures, fmt.Errorf("sync %s: %w", term.Name, err))
		}
	}
	return errors.Join(failures...)
}

func (s *Syncer) terms(ctx context.Context) ([]models.Term, error) {
	available, err := s.banner.Terms(ctx)
	if err != nil {
		return nil, err
	}
	if len(s.options.Terms) == 0 {
		terms := upcomingTerms(available, s.now())
		if len(terms) == 0 {
			logging.FromContext(ctx).Warn("no upcoming terms are published")
		}
		return terms, nil
	}
	var terms []models.Term
	for _, code := range s.options.Terms {
		found := false
		for _, term := range available {
			if term.Code == code {
				terms = append(terms, term)
				found = true
			}
		}
		if !found {
			return nil, fmt.Errorf("term %s is not in the class search", code)
		}
	}
	return terms, nil
}

func (s *Syncer) syncTerm(ctx context.Context, term models.Term, professors professorIndex) error {
	logger := logging.FromContext(ctx)
	session, err := s.banner.Open(ctx, term.Code)
	if err != nil {
		return err
	}
	all, err := session.Sections(ctx)
	if err != nil {
		return err
	}

	var sections []models.Section
	courses := newCourseIndex()
	matched := 0
	for _, section := range all {
		if !undergraduate(section) {
			continue
		}
		hasProfessor := false
		for i := range section.Instructors {
			instructor := &section.Instructors[i]
			instructor.ProfessorEmail = professors.match(*instructor)
			hasProfessor = hasProfessor || instructor.ProfessorEmail != ""
		}
		if hasProfessor {
			matched++
		}
		sections = append(sections, section)
		courses.add(section)
	}

	previous, err := s.store.SectionCount(ctx, term.Code)
	if err != nil {
		return fmt.Errorf("count saved sections: %w", err)
	}
	if len(sections) == 0 && previous == 0 {
		logger.Infow("no sections are published yet", "term", term.Name)
		return nil
	}
	// A list that suddenly halves is far more likely to be a fault than real.
	if len(sections) == 0 || len(sections) < previous/2 {
		return fmt.Errorf("class search returned %d sections but %d are saved, keeping the saved copy", len(sections), previous)
	}
	if err := s.store.SaveSections(ctx, term, sections); err != nil {
		return fmt.Errorf("save sections: %w", err)
	}
	logger.Infow("sections saved", "term", term.Name, "sections", len(sections), "with_professor", matched)

	return s.syncDetails(ctx, session, term, courses)
}

// syncDetails refreshes registration rules. They need separate requests and
// rarely change, so only missing and old ones are fetched.
func (s *Syncer) syncDetails(ctx context.Context, session *banner.Session, term models.Term, courses courseIndex) error {
	logger := logging.FromContext(ctx)
	refs, err := s.store.SectionsNeedingDetails(ctx, term.Code, s.now().Add(-s.options.DetailsMaxAge))
	if err != nil {
		return fmt.Errorf("list sections needing details: %w", err)
	}

	complete, incomplete := 0, 0
	for len(refs) > 0 {
		batch := refs[:min(detailsBatchSize, len(refs))]
		refs = refs[len(batch):]

		details, errs := fetchDetails(ctx, session, batch)
		if err := ctx.Err(); err != nil {
			return fmt.Errorf("stopped with %d sections left to check: %w", len(refs)+len(batch), err)
		}
		var failures []error
		// Sections that always fail are due together, which doesn't make it an outage.
		others, otherFailures := 0, 0
		for i, err := range errs {
			if !batch[i].Incomplete {
				others++
			}
			if err == nil {
				continue
			}
			failures = append(failures, err)
			if !batch[i].Incomplete {
				otherFailures++
			}
			details[i].Backdate = max(0, s.options.DetailsMaxAge-retryDetailsAfter)
		}
		if otherFailures >= outageFailures && otherFailures > others/2 {
			return fmt.Errorf("details failed for %d of %d sections: %w", len(failures), len(batch), failures[0])
		}
		for i := range details {
			for j := range details[i].Prerequisites {
				prerequisite := &details[i].Prerequisites[j]
				prerequisite.CourseTag = courses.tag(prerequisite.Subject, prerequisite.CourseNumber)
			}
			for j := range details[i].Corequisites {
				corequisite := &details[i].Corequisites[j]
				corequisite.CourseTag = courses.tag(corequisite.Subject, corequisite.CourseNumber)
			}
		}
		if err := s.store.SaveDetails(ctx, term.Code, details); err != nil {
			return fmt.Errorf("save details: %w", err)
		}
		for _, failure := range failures {
			logger.Warnw("some section details could not be read", "term", term.Name, "error", failure)
		}
		complete += len(details) - len(failures)
		incomplete += len(failures)
	}
	logger.Infow("section details saved", "term", term.Name, "complete", complete, "incomplete", incomplete)
	return nil
}

// fetchDetails returns what could be read for every section, and an error in the
// same place for each section where something could not.
func fetchDetails(ctx context.Context, session *banner.Session, refs []SectionRef) ([]SectionDetails, []error) {
	details := make([]SectionDetails, len(refs))
	errs := make([]error, len(refs))
	var wg sync.WaitGroup
	slots := make(chan struct{}, detailsConcurrency)
	for i, ref := range refs {
		wg.Add(1)
		go func() {
			defer wg.Done()
			slots <- struct{}{}
			defer func() { <-slots }()
			found, err := session.Details(ctx, ref.CRN, ref.Linked)
			details[i], errs[i] = SectionDetails{CRN: ref.CRN, Details: found}, err
		}()
	}
	wg.Wait()
	return details, errs
}

// courseIndex finds course tags from subject names, which is all that
// prerequisites and corequisites give.
type courseIndex struct {
	subjects map[string][]string // subject codes by name
	tags     map[string]bool
}

func newCourseIndex() courseIndex {
	return courseIndex{subjects: map[string][]string{}, tags: map[string]bool{}}
}

func (c courseIndex) add(section models.Section) {
	c.tags[section.CourseTag()] = true
	if codes := c.subjects[section.SubjectName]; !slices.Contains(codes, section.Subject) {
		c.subjects[section.SubjectName] = append(codes, section.Subject)
	}
}

// tag returns an empty string when it can't tell which course is meant. Some
// subjects share a name, like PSYC and PSY, and then only one of the possible
// courses may be offered in the term.
func (c courseIndex) tag(subjectName, courseNumber string) string {
	codes := c.subjects[subjectName]
	if len(codes) == 1 {
		return codes[0] + courseNumber
	}
	found := ""
	for _, code := range codes {
		if tag := code + courseNumber; c.tags[tag] {
			if found != "" {
				return ""
			}
			found = tag
		}
	}
	return found
}

// undergraduate reports whether a course is numbered below the graduate levels, which start at 600.
func undergraduate(section models.Section) bool {
	return section.CourseNumber != "" && section.CourseNumber[0] >= '0' && section.CourseNumber[0] <= '5'
}
