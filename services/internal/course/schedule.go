package course

import (
	"compress/gzip"
	"context"
	"encoding/json"
	"net/http"
	"regexp"
	"slices"
	"strings"
	"time"

	v1 "github.com/osamashannak/uaeu-space/services/internal/api/v1"
	"github.com/osamashannak/uaeu-space/services/internal/course/database"
	"github.com/osamashannak/uaeu-space/services/internal/schedule"
	"github.com/osamashannak/uaeu-space/services/pkg/jsonutil"
	"github.com/osamashannak/uaeu-space/services/pkg/logging"
	"github.com/osamashannak/uaeu-space/services/pkg/schedule/models"
)

const (
	// Seats are copied from the university less often than this.
	scheduleCatalogTTL = 5 * time.Minute
	// More courses than anyone can register for in a semester.
	maxScheduleCourses = 12
	// How old the copy can get before a visit to the planner starts a new one.
	refreshWhileMoving = time.Hour
	refreshWhileCalm   = 3 * time.Hour
	startSyncTimeout   = 5 * time.Second
)

// loadedSchedule is what a term's sections looked like at a version of the saved schedule.
type loadedSchedule struct {
	version string
	courses []v1.ScheduleCourse
	rules   []json.RawMessage
}

var courseTagPattern = regexp.MustCompile(`^[A-Z]{2,5}[0-9]{3,4}[A-Z]?$`)

// GetScheduleCatalog lists the courses offered in a term, the next one by default.
func (s *Server) GetScheduleCatalog() http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		ctx := r.Context()
		logger := logging.FromContext(ctx)
		requested := r.URL.Query().Get("term")

		if cached, ok := s.catalogs.Get(requested); ok {
			writeCompressedJSON(w, r, cached)
			return
		}

		saved, err := s.db.GetScheduleTerms(ctx)
		if err != nil {
			logger.Errorf("failed to get schedule terms: %v", err)
			writeScheduleError(w, http.StatusInternalServerError, "an error occurred. please try again later.")
			return
		}
		available := make([]models.Term, 0, len(saved))
		for _, term := range saved {
			available = append(available, term.Term)
		}
		terms := schedule.PlanningTerms(available, time.Now())
		index := 0
		if requested != "" {
			index = slices.IndexFunc(terms, func(term models.Term) bool { return term.Code == requested })
		}
		if index < 0 || len(terms) == 0 {
			writeScheduleError(w, http.StatusNotFound, "there is no schedule for this term yet")
			return
		}

		// Seats are copied for every upcoming term at once, so the first one is enough to go by.
		defer s.refreshSchedule(ctx, terms[0].Code)()

		code := terms[index].Code
		response := v1.ScheduleCatalogResponse{Term: code}
		for _, term := range terms {
			response.Terms = append(response.Terms, v1.ScheduleTerm{Code: term.Code, Name: term.Name})
		}
		version := ""
		for _, term := range saved {
			if term.Code == code {
				response.UpdatedAt = term.SyncedAt.UTC().Format(time.RFC3339)
				version = term.Version
			}
		}

		// The sections are over a megabyte, so they are only loaded again after they changed.
		loaded, ok := s.schedules.Get(code)
		if !ok || loaded.version != version {
			sections, err := s.db.GetScheduleCatalog(ctx, code)
			if err != nil {
				logger.Errorf("failed to get schedule catalog for term %s: %v", code, err)
				writeScheduleError(w, http.StatusInternalServerError, "an error occurred. please try again later.")
				return
			}
			loaded = loadedSchedule{version: version}
			loaded.courses, loaded.rules = scheduleCourses(sections)
			s.schedules.Set(code, loaded)
		}
		response.Courses, response.Rules = loaded.courses, loaded.rules

		s.catalogs.Set(requested, response)
		writeCompressedJSON(w, r, response)
	})
}

// refreshSchedule starts a new copy of the schedule when it's time for one, while
// the current copy is being read. The returned function waits until it's started,
// since the service only runs while it answers a request.
func (s *Server) refreshSchedule(ctx context.Context, term string) func() {
	if s.startSync == nil {
		return func() {}
	}
	done := make(chan struct{})
	go func() {
		defer close(done)
		// A student who leaves early shouldn't stop it.
		ctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), startSyncTimeout)
		defer cancel()
		logger := logging.FromContext(ctx)
		due, err := s.db.ClaimScheduleRefresh(ctx, term, refreshWhileMoving, refreshWhileCalm)
		if err != nil {
			logger.Errorf("failed to check the age of the schedule: %v", err)
			return
		}
		if !due {
			return
		}
		if err := s.startSync(ctx); err != nil {
			logger.Errorf("failed to start the schedule sync: %v", err)
			return
		}
		logger.Infow("schedule sync started", "term", term)
	}()
	return func() { <-done }
}

// GetScheduleSections returns the sections of up to maxScheduleCourses courses.
func (s *Server) GetScheduleSections() http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		ctx := r.Context()
		term := r.URL.Query().Get("term")

		var courses []string
		for _, tag := range strings.Split(strings.ToUpper(r.URL.Query().Get("courses")), ",") {
			if tag = strings.TrimSpace(tag); tag == "" || slices.Contains(courses, tag) {
				continue
			}
			if !courseTagPattern.MatchString(tag) {
				writeScheduleError(w, http.StatusBadRequest, "invalid course")
				return
			}
			courses = append(courses, tag)
		}
		if term == "" || len(courses) == 0 || len(courses) > maxScheduleCourses {
			writeScheduleError(w, http.StatusBadRequest, "a term and 1 to 12 courses are required")
			return
		}

		sections, err := s.db.GetScheduleSections(ctx, term, courses)
		if err != nil {
			logging.FromContext(ctx).Errorf("failed to get schedule sections for term %s: %v", term, err)
			writeScheduleError(w, http.StatusInternalServerError, "an error occurred. please try again later.")
			return
		}
		writeCompressedJSON(w, r, v1.ScheduleSectionsResponse{Term: term, Sections: sections})
	})
}

// scheduleCourses groups sections, which are sorted by course, into courses.
func scheduleCourses(sections []database.ScheduleCatalogRow) ([]v1.ScheduleCourse, []json.RawMessage) {
	courses := []v1.ScheduleCourse{}
	rules := []json.RawMessage{}
	ruleIndex := map[string]int{}

	for start := 0; start < len(sections); {
		end := start
		hasCredit := false
		for ; end < len(sections) && sections[end].CourseTag == sections[start].CourseTag; end++ {
			hasCredit = hasCredit || sections[end].CreditHours > 0
		}

		course := v1.ScheduleCourse{Tag: sections[start].CourseTag, Options: []v1.ScheduleCourseOption{}}
		for _, section := range sections[start:end] {
			// Labs listed on their own don't stand for the course.
			if hasCredit && section.CreditHours == 0 {
				continue
			}
			if course.Title == "" {
				course.Title = section.Title
			}
			course.CreditHours = max(course.CreditHours, section.CreditHours)
			if course.Prerequisites == "" {
				course.Prerequisites = prerequisiteExpression(section.Prerequisites)
			}
			for _, corequisite := range section.Corequisites {
				// A lecture can list the lab of its own course, which is already linked to it.
				if tag := corequisite.CourseTag; tag != "" && tag != course.Tag && !slices.Contains(course.Corequisites, tag) {
					course.Corequisites = append(course.Corequisites, tag)
				}
			}

			encoded, err := json.Marshal(section.Restrictions)
			if err != nil || len(section.Restrictions) == 0 {
				encoded = []byte("[]")
			}
			index, ok := ruleIndex[string(encoded)]
			if !ok {
				index = len(rules)
				ruleIndex[string(encoded)] = index
				rules = append(rules, encoded)
			}
			option := v1.ScheduleCourseOption{Campus: section.Campus, Open: section.SeatsAvailable > 0, Rules: index}
			if !slices.Contains(course.Options, option) {
				course.Options = append(course.Options, option)
			}
		}
		courses = append(courses, course)
		start = end
	}
	return courses, rules
}

// prerequisiteExpression turns prerequisite lines into an expression like
// "(MATH105|MATH115)&PHYS105". Requirements that aren't a known course, such as
// placement tests, become "?".
func prerequisiteExpression(lines []models.Prerequisite) string {
	var expression strings.Builder
	for i, line := range lines {
		if i > 0 {
			if strings.EqualFold(line.Operator, "or") {
				expression.WriteByte('|')
			} else {
				expression.WriteByte('&')
			}
		}
		expression.WriteString(strings.Repeat("(", strings.Count(line.Open, "(")))
		if line.CourseTag != "" {
			expression.WriteString(line.CourseTag)
		} else {
			expression.WriteByte('?')
		}
		expression.WriteString(strings.Repeat(")", strings.Count(line.Close, ")")))
	}
	return expression.String()
}

func writeScheduleError(w http.ResponseWriter, status int, message string) {
	jsonutil.MarshalResponse(w, status, v1.ErrorResponse{Message: message, Error: status})
}

// writeCompressedJSON compresses large responses, which Cloud Run doesn't do.
func writeCompressedJSON(w http.ResponseWriter, r *http.Request, response any) {
	w.Header().Add("Vary", "Accept-Encoding")
	if !strings.Contains(r.Header.Get("Accept-Encoding"), "gzip") {
		jsonutil.MarshalResponse(w, http.StatusOK, response)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Content-Encoding", "gzip")
	compressed := gzip.NewWriter(w)
	defer compressed.Close()
	_ = json.NewEncoder(compressed).Encode(response)
}
