package professor

import (
	"context"
	"net/http"
	"strings"

	v1 "github.com/osamashannak/uaeu-space/services/internal/api/v1"
	"github.com/osamashannak/uaeu-space/services/pkg/cache"
	"github.com/osamashannak/uaeu-space/services/pkg/jsonutil"
	"github.com/osamashannak/uaeu-space/services/pkg/logging"
)

// Every professor page shows the same popular professors, so browsers keep a list for five minutes.
const summaryCacheControl = "private, max-age=300"

func (s *Server) GetPopularProfessors() http.Handler {
	return s.professorSummaries(s.summaryCache, "university", strings.TrimSpace, s.db.GetPopularProfessors)
}

func (s *Server) GetCollegeProfessors() http.Handler {
	return s.professorSummaries(s.summaryCache, "university", strings.TrimSpace, s.db.GetCollegeProfessors)
}

func (s *Server) GetCourseProfessors() http.Handler {
	return s.professorSummaries(s.summaryCache, "course", func(tag string) string {
		return strings.ToUpper(strings.TrimSpace(tag))
	}, s.db.GetCourseProfessors)
}

// Every professor has their own list, so few are asked for twice within an hour and they are kept for longer.
func (s *Server) GetAlternativeProfessors() http.Handler {
	return s.professorSummaries(s.alternativeCache, "email", func(email string) string {
		return strings.ToLower(strings.TrimSpace(email))
	}, s.db.GetAlternativeProfessors)
}

func (s *Server) professorSummaries(
	lists *cache.Cache[[]v1.ProfessorSummary],
	param string,
	normalize func(string) string,
	load func(context.Context, string) ([]v1.ProfessorSummary, error),
) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		ctx := r.Context()
		logger := logging.FromContext(ctx)

		value := normalize(r.URL.Query().Get(param))
		if value == "" {
			jsonutil.MarshalResponse(w, http.StatusBadRequest, v1.ErrorResponse{
				Message: param + " is required",
				Error:   http.StatusBadRequest,
			})
			return
		}

		// Two lists can be about the same university.
		key := r.URL.Path + ":" + value
		if cached, ok := lists.Get(key); ok {
			w.Header().Set("Cache-Control", summaryCacheControl)
			jsonutil.MarshalResponse(w, http.StatusOK, cached)
			return
		}

		professors, err := load(ctx, value)
		if err != nil {
			logger.Errorf("failed to get professors by %s %q: %v", param, value, err)
			jsonutil.MarshalResponse(w, http.StatusInternalServerError, v1.ErrorResponse{
				Message: "failed to get professors",
				Error:   http.StatusInternalServerError,
			})
			return
		}

		// Anyone can ask for made-up names, so empty answers would let the cache grow without end.
		if len(professors) > 0 {
			lists.Set(key, professors)
			w.Header().Set("Cache-Control", summaryCacheControl)
		}
		jsonutil.MarshalResponse(w, http.StatusOK, professors)
	})
}
