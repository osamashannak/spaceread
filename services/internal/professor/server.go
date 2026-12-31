package professor

import (
	"context"
	"net/http"
	"time"

	v1 "github.com/osamashannak/uaeu-space/services/internal/api/v1"
	"github.com/osamashannak/uaeu-space/services/internal/middleware"
	"github.com/osamashannak/uaeu-space/services/internal/professor/database"
	"github.com/osamashannak/uaeu-space/services/pkg/azure/blobstorage"
	"github.com/osamashannak/uaeu-space/services/pkg/azure/vision"
	"github.com/osamashannak/uaeu-space/services/pkg/cache"
	"github.com/osamashannak/uaeu-space/services/pkg/gateway"
	"github.com/osamashannak/uaeu-space/services/pkg/google/recaptcha"
	"github.com/osamashannak/uaeu-space/services/pkg/google/translate"
	"github.com/osamashannak/uaeu-space/services/pkg/jsonutil"
	"github.com/osamashannak/uaeu-space/services/pkg/openai/moderation"
	"github.com/osamashannak/uaeu-space/services/pkg/ses"
	"github.com/osamashannak/uaeu-space/services/pkg/snowflake"
)

type recaptchaVerifier interface {
	Verify(context.Context, string, string, string) (bool, error)
}

type contentModerator interface {
	Check(context.Context, moderation.Input) (*moderation.Result, error)
}

type Server struct {
	db               *database.ProfessorDB
	generator        *snowflake.Generator
	recaptcha        recaptchaVerifier
	moderation       contentModerator
	vision           *vision.AzureVision
	translate        *translate.Translate
	cache            *cache.Cache[*jsonutil.Compressed]
	similarProfCache *cache.Cache[[]v1.SimilarProfessor]
	courseCache      *cache.Cache[[]v1.CourseInList]
	summaryCache     *cache.Cache[[]v1.ProfessorSummary]
	alternativeCache *cache.Cache[[]v1.ProfessorSummary]
	listRefresh      listRefresh
	storage          *blobstorage.BlobStorage
	gateway          *gateway.Gateway
	sesClient        *ses.Client
}

func NewServer(db *database.ProfessorDB,
	generator *snowflake.Generator,
	recaptcha *recaptcha.Recaptcha,
	moderation *moderation.Client,
	vision *vision.AzureVision,
	translate *translate.Translate,
	storage *blobstorage.BlobStorage,
	gateway *gateway.Gateway,
	sesClient *ses.Client) (*Server, error) {
	return &Server{
		db:               db,
		generator:        generator,
		recaptcha:        recaptcha,
		moderation:       moderation,
		vision:           vision,
		translate:        translate,
		cache:            cache.New[*jsonutil.Compressed](12 * time.Hour),
		similarProfCache: cache.New[[]v1.SimilarProfessor](7 * 24 * time.Hour),
		courseCache:      cache.New[[]v1.CourseInList](7 * 24 * time.Hour),
		summaryCache:     cache.New[[]v1.ProfessorSummary](time.Hour),
		alternativeCache: cache.New[[]v1.ProfessorSummary](12 * time.Hour),
		listRefresh:      listRefresh{latest: db.LatestVisibilityChanges},
		storage:          storage,
		gateway:          gateway,
		sesClient:        sesClient,
	}, nil
}

func (s *Server) Routes() http.Handler {
	mux := http.NewServeMux()

	mux.Handle("GET /professor", s.gateway.OptionalAuthMiddleware(s.withFreshLists(s.Get())))
	mux.Handle("GET /professor/all", s.withFreshLists(s.GetAll()))
	mux.Handle("GET /professor/popular", s.withFreshLists(s.GetPopularProfessors()))
	mux.Handle("GET /professor/teaching", s.withFreshLists(s.GetCourseProfessors()))
	mux.Handle("GET /professor/alternatives", s.withFreshLists(s.GetAlternativeProfessors()))
	mux.Handle("GET /professor/request", s.gateway.Middleware(s.PrepareProfessorRequest()))
	mux.Handle("POST /professor/request", s.gateway.OptionalAuthMiddleware(s.gateway.RequireCSRF(s.RequestProfessor())))

	mux.Handle("POST /comment", s.gateway.OptionalAuthMiddleware(s.gateway.RequireCSRF(s.PostReview())))
	mux.Handle("DELETE /comment", s.gateway.OptionalAuthMiddleware(s.gateway.RequireCSRF(s.DeleteReview())))
	mux.Handle("GET /comment/translate", s.TranslateReview())
	mux.Handle("POST /comment/report", s.gateway.OptionalAuthMiddleware(s.gateway.RequireCSRF(s.ReportReview())))
	mux.Handle("POST /comment/attachment", s.gateway.Middleware(s.gateway.RequireCSRF(s.UploadReviewAttachment())))
	mux.Handle("POST /comment/rating", s.gateway.OptionalAuthMiddleware(s.gateway.RequireCSRF(s.AddReviewRating())))
	mux.Handle("DELETE /comment/rating", s.gateway.OptionalAuthMiddleware(s.gateway.RequireCSRF(s.DeleteReviewRating())))

	mux.Handle("GET /comment/reply", s.gateway.OptionalAuthMiddleware(s.GetReplies()))
	mux.Handle("GET /comment/reply/name", s.gateway.OptionalAuthMiddleware(s.GetReplyName()))
	mux.Handle("POST /comment/reply", s.gateway.OptionalAuthMiddleware(s.gateway.RequireCSRF(s.PostReply())))
	mux.Handle("DELETE /comment/reply", s.gateway.OptionalAuthMiddleware(s.gateway.RequireCSRF(s.DeleteReply())))
	mux.Handle("POST /comment/reply/report", s.gateway.OptionalAuthMiddleware(s.gateway.RequireCSRF(s.ReportReply())))
	mux.Handle("POST /comment/reply/like", s.gateway.OptionalAuthMiddleware(s.gateway.RequireCSRF(s.LikeReply())))
	mux.Handle("DELETE /comment/reply/like", s.gateway.OptionalAuthMiddleware(s.gateway.RequireCSRF(s.UnlikeReply())))

	return middleware.CORS(mux)
}
