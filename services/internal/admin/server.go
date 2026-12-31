package admin

import (
	"net/http"

	"github.com/osamashannak/uaeu-space/services/internal/admin/database"
	"github.com/osamashannak/uaeu-space/services/internal/middleware"
	"github.com/osamashannak/uaeu-space/services/pkg/gateway"
)

type Server struct {
	db                *database.AdminDB
	gateway           *gateway.Gateway
	courseFileStorage CourseFileStorage
	previewStorage    ObjectReader
	photoStorage      ObjectDeleter
}

func NewServer(db *database.AdminDB, gatewayClient *gateway.Gateway, courseFileStorage CourseFileStorage, previewStorage ObjectReader, photoStorage ObjectDeleter) (*Server, error) {
	return &Server{
		db:                db,
		gateway:           gatewayClient,
		courseFileStorage: courseFileStorage,
		previewStorage:    previewStorage,
		photoStorage:      photoStorage,
	}, nil
}

func (s *Server) Routes() http.Handler {
	mux := http.NewServeMux()

	mux.Handle("GET /healthz", http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusNoContent)
	}))
	mux.Handle("GET /session", s.gateway.RequireAdmin(s.Session()))
	mux.Handle("GET /stats", s.gateway.RequireAdmin(s.GetStats()))
	mux.Handle("GET /overview", s.gateway.RequireAdmin(s.GetOverview()))
	mux.Handle("GET /activity", s.gateway.RequireAdmin(s.ListActivity()))
	mux.Handle("GET /search", s.gateway.RequireAdmin(s.Search()))
	mux.Handle("GET /queue-counts", s.gateway.RequireAdmin(s.GetQueueCounts()))
	mux.Handle("GET /professors", s.gateway.RequireAdmin(s.ListCatalogProfessors()))
	mux.Handle("GET /professors/{email}", s.gateway.RequireAdmin(s.GetCatalogProfessor()))
	mux.Handle("POST /professors/{email}", s.gateway.RequireAdmin(s.gateway.RequireCSRF(s.UpdateCatalogProfessor())))
	mux.Handle("POST /professors/{email}/merge", s.gateway.RequireAdmin(s.gateway.RequireCSRF(s.MergeCatalogProfessor())))
	mux.Handle("GET /courses", s.gateway.RequireAdmin(s.ListCatalogCourses()))
	mux.Handle("POST /courses/{tag}", s.gateway.RequireAdmin(s.gateway.RequireCSRF(s.UpdateCatalogCourse())))
	mux.Handle("GET /reasons", s.gateway.RequireAdmin(s.ListReasons()))
	mux.Handle("POST /reasons", s.gateway.RequireAdmin(s.gateway.RequireCSRF(s.CreateReason())))
	mux.Handle("POST /reasons/{reasonCode}", s.gateway.RequireAdmin(s.gateway.RequireCSRF(s.UpdateReason())))
	mux.Handle("GET /reviews", s.gateway.RequireAdmin(s.ListReviews()))
	mux.Handle("GET /reviews/suspicious", s.gateway.RequireAdmin(s.ListSuspiciousReviewPairs()))
	mux.Handle("POST /reviews/suspicious/hide-pair", s.gateway.RequireAdmin(s.gateway.RequireCSRF(s.HideSuspiciousReviewPair())))
	mux.Handle("POST /reviews/suspicious/hide-pairs", s.gateway.RequireAdmin(s.gateway.RequireCSRF(s.HideSuspiciousReviewPairs())))
	mux.Handle("GET /review-ratings/suspicious", s.gateway.RequireAdmin(s.ListSuspiciousReviewRatingPairs()))
	mux.Handle("POST /review-ratings/delete", s.gateway.RequireAdmin(s.gateway.RequireCSRF(s.DeleteReviewRatings())))
	mux.Handle("GET /professor-requests", s.gateway.RequireAdmin(s.ListProfessorRequests()))
	mux.Handle("GET /professor-requests/{requestID}", s.gateway.RequireAdmin(s.GetProfessorRequest()))
	mux.Handle("POST /professor-requests/{requestID}/decision", s.gateway.RequireAdmin(s.gateway.RequireCSRF(s.DecideProfessorRequest())))
	mux.Handle("POST /professor-requests/{requestID}/group-decision", s.gateway.RequireAdmin(s.gateway.RequireCSRF(s.DecideProfessorRequestGroup())))
	mux.Handle("GET /reviews/{reviewID}", s.gateway.RequireAdmin(s.GetReview()))
	mux.Handle("GET /course-files", s.gateway.RequireAdmin(s.ListCourseFiles()))
	mux.Handle("GET /course-files/{fileID}", s.gateway.RequireAdmin(s.GetCourseFile()))
	mux.Handle("GET /course-files/{fileID}/content", s.gateway.RequireAdmin(s.GetCourseFileContent()))
	mux.Handle("GET /course-files/{fileID}/preview", s.gateway.RequireAdmin(s.GetCourseFilePreview()))
	mux.Handle("GET /course-files/{fileID}/link", s.gateway.RequireAdmin(s.GetCourseFileLink()))
	mux.Handle("GET /review-attachments", s.gateway.RequireAdmin(s.ListReviewAttachments()))
	mux.Handle("GET /review-replies", s.gateway.RequireAdmin(s.ListReviewReplies()))
	mux.Handle("GET /review-replies/{replyID}", s.gateway.RequireAdmin(s.GetReviewReply()))
	mux.Handle("GET /sessions/{sessionID}", s.gateway.RequireAdmin(s.GetSessionDetail()))
	mux.Handle("GET /users/{userID}", s.gateway.RequireAdmin(s.GetUserDetail()))
	mux.Handle("POST /users/{userID}/erase", s.gateway.RequireAdmin(s.gateway.RequireCSRF(s.EraseUser())))
	mux.Handle("GET /ip-addresses/lookup", s.gateway.RequireAdmin(s.GetIPDetail()))
	mux.Handle("POST /reviews/{reviewID}/visibility", s.gateway.RequireAdmin(s.gateway.RequireCSRF(s.SetReviewVisibility())))
	mux.Handle("POST /reviews/{reviewID}/reopen", s.gateway.RequireAdmin(s.gateway.RequireCSRF(s.ReopenReview())))
	mux.Handle("POST /reviews/{reviewID}/pin", s.gateway.RequireAdmin(s.gateway.RequireCSRF(s.PinReview())))
	mux.Handle("POST /reviews/{reviewID}/note", s.gateway.RequireAdmin(s.gateway.RequireCSRF(s.SaveReviewNote())))
	mux.Handle("POST /course-files/{fileID}/visibility", s.gateway.RequireAdmin(s.gateway.RequireCSRF(s.SetCourseFileVisibility())))
	mux.Handle("POST /course-files/{fileID}/reopen", s.gateway.RequireAdmin(s.gateway.RequireCSRF(s.ReopenCourseFile())))
	mux.Handle("POST /course-files/{fileID}/rescan", s.gateway.RequireAdmin(s.gateway.RequireCSRF(s.RescanCourseFile())))
	mux.Handle("POST /course-files/{fileID}/note", s.gateway.RequireAdmin(s.gateway.RequireCSRF(s.SaveCourseFileNote())))
	mux.Handle("POST /review-replies/{replyID}/visibility", s.gateway.RequireAdmin(s.gateway.RequireCSRF(s.SetReviewReplyVisibility())))
	mux.Handle("POST /review-replies/{replyID}/reopen", s.gateway.RequireAdmin(s.gateway.RequireCSRF(s.ReopenReviewReply())))
	mux.Handle("POST /review-replies/{replyID}/review", s.gateway.RequireAdmin(s.gateway.RequireCSRF(s.MarkReviewReplyReviewed())))
	mux.Handle("POST /review-replies/{replyID}/note", s.gateway.RequireAdmin(s.gateway.RequireCSRF(s.SaveReviewReplyNote())))
	mux.Handle("POST /review-attachments/{attachmentID}/visibility", s.gateway.RequireAdmin(s.gateway.RequireCSRF(s.SetAttachmentVisibility())))
	mux.Handle("POST /review-attachments/delete", s.gateway.RequireAdmin(s.gateway.RequireCSRF(s.DeleteAttachments())))

	return middleware.CORS(mux)
}
