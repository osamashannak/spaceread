package course

import (
	"context"
	v1 "github.com/osamashannak/uaeu-space/services/internal/api/v1"
	"github.com/osamashannak/uaeu-space/services/internal/course/database"
	"github.com/osamashannak/uaeu-space/services/internal/middleware"
	"github.com/osamashannak/uaeu-space/services/pkg/azure/blobstorage"
	"github.com/osamashannak/uaeu-space/services/pkg/cache"
	"github.com/osamashannak/uaeu-space/services/pkg/gateway"
	"github.com/osamashannak/uaeu-space/services/pkg/jsonutil"
	"github.com/osamashannak/uaeu-space/services/pkg/snowflake"
	"net/http"
	"time"
)

type Server struct {
	db        *database.CourseDB
	generator *snowflake.Generator
	cache     *cache.Cache[*jsonutil.Compressed]
	catalogs  *cache.Cache[v1.ScheduleCatalogResponse]
	schedules *cache.Cache[loadedSchedule]
	fileCache *cache.Cache[[]v1.CourseFileCount]
	storage   *blobstorage.BlobStorage
	gateway   *gateway.Gateway
	// startSync starts the job that copies the class schedule. It's nil without one.
	startSync func(context.Context) error
}

func NewServer(db *database.CourseDB, generator *snowflake.Generator, storage *blobstorage.BlobStorage, gateway *gateway.Gateway, startSync func(context.Context) error) (*Server, error) {
	return &Server{
		db:        db,
		generator: generator,
		cache:     cache.New[*jsonutil.Compressed](24 * time.Hour),
		catalogs:  cache.New[v1.ScheduleCatalogResponse](scheduleCatalogTTL),
		schedules: cache.New[loadedSchedule](24 * time.Hour),
		fileCache: cache.New[[]v1.CourseFileCount](time.Hour),
		storage:   storage,
		gateway:   gateway,
		startSync: startSync,
	}, nil
}

func (s *Server) Routes() http.Handler {
	mux := http.NewServeMux()

	mux.Handle("GET /robots.txt", s.RobotsTxt())
	mux.Handle("GET /course", s.Get())
	mux.Handle("GET /course/list", s.GetCourseList())
	mux.Handle("GET /course/files", s.GetCoursesWithFiles())
	mux.Handle("GET /course/files/popular", s.GetPopularCourseFiles())
	mux.Handle("POST /course/upload", s.gateway.OptionalAuthMiddleware(s.gateway.RequireCSRF(s.UploadCourseFile())))
	mux.Handle("POST /course/uploads/start", s.gateway.OptionalAuthMiddleware(s.gateway.RequireCSRF(s.StartUpload())))
	mux.Handle("POST /course/uploads/finish", s.gateway.OptionalAuthMiddleware(s.gateway.RequireCSRF(s.FinishUpload())))
	mux.Handle("GET /course/uploads", s.gateway.RequireAuth(s.GetUploads()))
	mux.Handle("DELETE /course/uploads", s.gateway.RequireAuth(s.gateway.RequireCSRF(s.DeleteUpload())))
	mux.Handle("POST /course/report", s.gateway.OptionalAuthMiddleware(s.gateway.RequireCSRF(s.ReportCourseFile())))
	mux.Handle("GET /course/download", s.DownloadCourseFile())
	mux.Handle("GET /course/preview", s.PreviewCourseFile())
	mux.Handle("GET /schedule/courses", s.GetScheduleCatalog())
	mux.Handle("GET /schedule/sections", s.GetScheduleSections())

	return middleware.CORS(mux)
}
