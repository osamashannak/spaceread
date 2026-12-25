package course

import (
	"context"
	"net/http"
	"strings"

	v1 "github.com/osamashannak/uaeu-space/services/internal/api/v1"
	"github.com/osamashannak/uaeu-space/services/pkg/jsonutil"
	"github.com/osamashannak/uaeu-space/services/pkg/logging"
)

// GetCoursesWithFiles answers which of the asked courses have files. Few courses do, so all of them are kept in memory.
func (s *Server) GetCoursesWithFiles() http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		asked := make(map[string]bool)
		for _, tag := range strings.Split(r.URL.Query().Get("tags"), ",") {
			if tag = strings.ToUpper(strings.TrimSpace(tag)); tag != "" {
				asked[tag] = true
			}
		}
		if len(asked) == 0 {
			jsonutil.MarshalResponse(w, http.StatusBadRequest, v1.ErrorResponse{
				Message: "tags is required",
				Error:   http.StatusBadRequest,
			})
			return
		}

		all, ok := s.fileCounts(w, r, "all", s.db.GetCoursesWithFiles)
		if !ok {
			return
		}
		courses := make([]v1.CourseFileCount, 0, len(asked))
		for _, course := range all {
			if asked[course.Tag] {
				courses = append(courses, course)
			}
		}
		jsonutil.MarshalResponse(w, http.StatusOK, courses)
	})
}

func (s *Server) GetPopularCourseFiles() http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if courses, ok := s.fileCounts(w, r, "popular", s.db.GetMostDownloadedCourses); ok {
			// Every course page shows the same list, so browsers keep it for five minutes.
			w.Header().Set("Cache-Control", "private, max-age=300")
			jsonutil.MarshalResponse(w, http.StatusOK, courses)
		}
	})
}

// fileCounts returns false once it has answered with an error.
func (s *Server) fileCounts(
	w http.ResponseWriter,
	r *http.Request,
	key string,
	load func(context.Context) ([]v1.CourseFileCount, error),
) ([]v1.CourseFileCount, bool) {
	if cached, ok := s.fileCache.Get(key); ok {
		return cached, true
	}

	courses, err := load(r.Context())
	if err != nil {
		logging.FromContext(r.Context()).Errorf("failed to get %s courses with files: %v", key, err)
		jsonutil.MarshalResponse(w, http.StatusInternalServerError, v1.ErrorResponse{
			Message: "failed to get courses",
			Error:   http.StatusInternalServerError,
		})
		return nil, false
	}

	s.fileCache.Set(key, courses)
	return courses, true
}
