package course

import (
	v1 "github.com/osamashannak/uaeu-space/services/internal/api/v1"
	"github.com/osamashannak/uaeu-space/services/pkg/jsonutil"
	"github.com/osamashannak/uaeu-space/services/pkg/logging"
	"github.com/osamashannak/uaeu-space/services/pkg/utils"
	"net/http"
	"time"
)

const courseDownloadSASDuration = 15 * time.Minute

func (s *Server) Get() http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {

		ctx := r.Context()

		logger := logging.FromContext(ctx)

		tag := r.URL.Query().Get("tag")

		logger.Debugf("received request to get course with tag: %s", tag)

		if tag == "" {
			errorResponse := v1.ErrorResponse{
				Message: "tag is required",
				Error:   http.StatusBadRequest,
			}
			jsonutil.MarshalResponse(w, http.StatusBadRequest, errorResponse)
			return
		}

		course, files, err := s.db.GetCourseWithFiles(ctx, tag)

		if err != nil {
			logger.Errorf("failed to get course with tag %s: %v", tag, err)
			errorResponse := v1.ErrorResponse{
				Message: "an error occurred. please try again later.",
				Error:   http.StatusInternalServerError,
			}
			jsonutil.MarshalResponse(w, http.StatusInternalServerError, errorResponse)
			return
		}

		if course == nil {
			logger.Debugf("course with tag %s not found", tag)
			errorResponse := v1.ErrorResponse{
				Message: "course not found",
				Error:   http.StatusNotFound,
			}
			jsonutil.MarshalResponse(w, http.StatusNotFound, errorResponse)
			return
		}

		response := v1.CourseFindResponse{
			Tag:   course.Tag,
			Name:  course.Name,
			Files: files,
		}

		jsonutil.MarshalResponse(w, http.StatusOK, response)
	})
}

func (s *Server) GetCourseList() http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		ctx := r.Context()

		logger := logging.FromContext(ctx)

		logger.Debugf("received request to get courses list")

		if cached, ok := s.cache.Get("courses"); ok {
			logger.Debugf("returning cached courses list")
			cached.Send(w, r)
			return
		}

		logger.Debugf("caching courses list")

		var list *jsonutil.Compressed
		courses, err := s.db.GetCourses(ctx)
		if err == nil {
			list, err = jsonutil.Compress(courses)
		}

		if err != nil {
			logger.Errorf("failed to get courses list")
			errorResponse := v1.ErrorResponse{
				Message: "failed to get professors",
				Error:   http.StatusInternalServerError,
			}
			jsonutil.MarshalResponse(w, http.StatusInternalServerError, errorResponse)
			return
		}

		s.cache.Set("courses", list)

		list.Send(w, r)

	})
}

func (s *Server) DownloadCourseFile() http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		ctx := r.Context()

		logger := logging.FromContext(ctx)

		// Downloads are files, not pages; robots.txt also disallows this endpoint.
		w.Header().Set("X-Robots-Tag", "noindex, nofollow")

		fileId := r.URL.Query().Get("fileId")

		logger.Debugf("received request to download course file with id: %s", fileId)

		if fileId == "" {
			errorResponse := v1.ErrorResponse{
				Message: "file id is required",
				Error:   http.StatusBadRequest,
			}
			jsonutil.MarshalResponse(w, http.StatusBadRequest, errorResponse)
			return
		}

		file, err := s.db.GetCourseFileForPreview(ctx, fileId)

		if err != nil {
			logger.Errorf("failed to get course file blob name with id %s: %v", fileId, err)
			errorResponse := v1.ErrorResponse{
				Message: "an error occurred. please try again later.",
				Error:   http.StatusInternalServerError,
			}
			jsonutil.MarshalResponse(w, http.StatusInternalServerError, errorResponse)
			return
		}

		if file == nil {
			logger.Debugf("course file with id %s not found", fileId)
			errorResponse := v1.ErrorResponse{
				Message: "file not found",
				Error:   http.StatusNotFound,
			}
			jsonutil.MarshalResponse(w, http.StatusNotFound, errorResponse)
			return
		}

		ipAddress := utils.LinkIP(r)

		expiresOn := time.Now().Add(courseDownloadSASDuration)
		// Force a download: older blobs were stored without an attachment disposition.
		queryParams, err := s.storage.GenerateAttachmentSASToken(file.BlobName, file.Name, ipAddress, expiresOn)
		if err != nil || queryParams == "" {
			logger.Errorf("failed to generate SAS token for file %s and ip address %s: %v", fileId, ipAddress, err)
			errorResponse := v1.ErrorResponse{
				Message: "an error occurred. please try again later.",
				Error:   http.StatusInternalServerError,
			}
			jsonutil.MarshalResponse(w, http.StatusInternalServerError, errorResponse)
			return
		}

		downloadUrl := s.storage.FormatSASURL(file.BlobName, queryParams)

		err = s.db.IncrementCourseFileDownloadCount(ctx, fileId)

		if err != nil {
			logger.Warnf("failed to increment download count for course file with id %s: %v", fileId, err)
		}

		http.Redirect(w, r, downloadUrl, http.StatusSeeOther)
	})
}
