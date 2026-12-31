package admin

import (
	"net/http"
	"strings"
	"time"

	admindb "github.com/osamashannak/uaeu-space/services/internal/admin/database"
	v1 "github.com/osamashannak/uaeu-space/services/internal/api/v1"
	"github.com/osamashannak/uaeu-space/services/pkg/jsonutil"
	"github.com/osamashannak/uaeu-space/services/pkg/logging"
)

const (
	defaultFeedLimit = 50
	maxFeedLimit     = 100
	maxSearchLen     = 200
)

func (s *Server) GetQueueCounts() http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		counts, err := s.db.GetQueueCounts(r.Context())
		if err != nil {
			logging.FromContext(r.Context()).Errorf("failed to load queue counts: %v", err)
			writeError(w, http.StatusInternalServerError, "failed to load queue counts")
			return
		}
		jsonutil.MarshalResponse(w, http.StatusOK, counts)
	})
}

func (s *Server) GetOverview() http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		overview, err := s.db.GetOverview(r.Context(), time.Now())
		if err != nil {
			logging.FromContext(r.Context()).Errorf("failed to load overview: %v", err)
			writeError(w, http.StatusInternalServerError, "failed to load the overview")
			return
		}
		jsonutil.MarshalResponse(w, http.StatusOK, overview)
	})
}

// activityTypes are the filters of the activity page.
var activityTypes = map[string][]string{
	"reviews":  {"professor_review"},
	"replies":  {"review_reply"},
	"photos":   {"review_attachment"},
	"ratings":  {"review_rating"},
	"files":    {"course_file"},
	"requests": {"professor_request"},
	"catalog":  {"professor", "course"},
}

func (s *Server) ListActivity() http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		query := r.URL.Query()
		entries, hasMore, err := s.db.ListActivity(r.Context(), admindb.ListActivityOptions{
			Limit:       parseBoundedInt(query.Get("limit"), defaultFeedLimit, 1, maxFeedLimit),
			Offset:      parseBoundedInt(query.Get("offset"), 0, 0, 1_000_000),
			TargetTypes: activityTypes[query.Get("type")],
		})
		if err != nil {
			logging.FromContext(r.Context()).Errorf("failed to list activity: %v", err)
			writeError(w, http.StatusInternalServerError, "failed to load the activity log")
			return
		}
		jsonutil.MarshalResponse(w, http.StatusOK, v1.AdminActivityResponse{Entries: entries, HasMore: hasMore})
	})
}

func (s *Server) Search() http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		query := strings.TrimSpace(r.URL.Query().Get("q"))
		if query == "" || len(query) > maxSearchLen {
			jsonutil.MarshalResponse(w, http.StatusOK, v1.AdminSearchResponse{Results: []v1.AdminSearchResult{}})
			return
		}
		if address, ok := parseIPAddress(query); ok {
			jsonutil.MarshalResponse(w, http.StatusOK, v1.AdminSearchResponse{Results: []v1.AdminSearchResult{
				{Kind: "ip", ID: address, Title: address, Subtitle: "Everything sent from this address"},
			}})
			return
		}
		results, err := s.db.Search(r.Context(), query)
		if err != nil {
			logging.FromContext(r.Context()).Errorf("failed to search: %v", err)
			writeError(w, http.StatusInternalServerError, "search failed")
			return
		}
		jsonutil.MarshalResponse(w, http.StatusOK, v1.AdminSearchResponse{Results: results})
	})
}

func feedOptions(r *http.Request) admindb.FeedOptions {
	query := r.URL.Query()
	return admindb.FeedOptions{
		Limit:   parseBoundedInt(query.Get("limit"), defaultFeedLimit, 1, maxFeedLimit),
		Offset:  parseBoundedInt(query.Get("offset"), 0, 0, 1_000_000),
		Visible: parseBoolChoiceQuery(r, "visible", "visible", "hidden"),
		Search:  strings.TrimSpace(query.Get("search")),
	}
}

func (s *Server) ListReviewReplies() http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		opts := feedOptions(r)
		opts.Reported = r.URL.Query().Get("open_reports") == "has"
		replies, hasMore, err := s.db.ListReviewReplies(r.Context(), opts)
		if err != nil {
			logging.FromContext(r.Context()).Errorf("failed to list replies: %v", err)
			writeError(w, http.StatusInternalServerError, "failed to list replies")
			return
		}
		jsonutil.MarshalResponse(w, http.StatusOK, v1.AdminReviewReplyListResponse{Replies: replies, HasMore: hasMore})
	})
}

func (s *Server) ListReviewAttachments() http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		opts := feedOptions(r)
		opts.AllUploads = r.URL.Query().Get("all_uploads") == "true"
		attachments, hasMore, err := s.db.ListReviewAttachments(r.Context(), opts)
		if err != nil {
			logging.FromContext(r.Context()).Errorf("failed to list photos: %v", err)
			writeError(w, http.StatusInternalServerError, "failed to list photos")
			return
		}
		jsonutil.MarshalResponse(w, http.StatusOK, v1.AdminReviewAttachmentListResponse{Attachments: attachments, HasMore: hasMore})
	})
}
