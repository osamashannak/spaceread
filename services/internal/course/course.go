package course

import (
	"bytes"
	"errors"
	"fmt"
	v1 "github.com/osamashannak/uaeu-space/services/internal/api/v1"
	"github.com/osamashannak/uaeu-space/services/internal/course/model"
	"github.com/osamashannak/uaeu-space/services/pkg/coursefile"
	"github.com/osamashannak/uaeu-space/services/pkg/jsonutil"
	"github.com/osamashannak/uaeu-space/services/pkg/logging"
	"github.com/osamashannak/uaeu-space/services/pkg/utils"
	"io"
	"mime"
	"net/http"
	"strconv"
	"time"
)

// Pages that are still open send the whole file here instead of using StartUpload. Cloud Run refuses requests
// over 32 MiB, so the file and the rest of the form have to stay below that.
const (
	maxFormFileSize = 30 << 20
	maxFormSize     = 31 << 20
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

func (s *Server) UploadCourseFile() http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		ctx := r.Context()

		logger := logging.FromContext(ctx)

		profile, ok := s.gateway.GetProfile(ctx)

		if !ok {
			logger.Debugf("profile not found in context, session missing")
			errorResponse := v1.ErrorResponse{
				Message: "session missing",
				Error:   http.StatusUnauthorized,
			}
			jsonutil.MarshalResponse(w, http.StatusUnauthorized, errorResponse)
			return
		}

		r.Body = http.MaxBytesReader(w, r.Body, maxFormSize)
		err := r.ParseMultipartForm(maxFormSize)
		if err != nil {
			var maxBytesErr *http.MaxBytesError
			if errors.As(err, &maxBytesErr) {
				writeCourseFileTooLarge(w, maxFormFileSize)
				return
			}

			jsonutil.MarshalResponse(w, http.StatusBadRequest, v1.ErrorResponse{
				Message: "failed to parse multipart form",
				Error:   http.StatusBadRequest,
			})
			return
		}

		file, fileHeader, err := r.FormFile("contents")
		if err != nil {
			jsonutil.MarshalResponse(w, http.StatusBadRequest, v1.ErrorResponse{
				Message: "file is required",
				Error:   http.StatusBadRequest,
			})
			return
		}
		defer file.Close()

		if fileHeader.Size > maxFormFileSize {
			writeCourseFileTooLarge(w, maxFormFileSize)
			return
		}

		contents, err := io.ReadAll(file)
		if err != nil {
			jsonutil.MarshalResponse(w, http.StatusInternalServerError, v1.ErrorResponse{
				Message: "an error occurred. please try again later.",
				Error:   http.StatusInternalServerError,
			})
			return
		}

		tag := r.FormValue("course_tag")
		if _, err := courseMaterialExtension(fileHeader.Filename); err != nil {
			jsonutil.MarshalResponse(w, http.StatusBadRequest, v1.ErrorResponse{
				Message: err.Error(),
				Error:   http.StatusBadRequest,
			})
			return
		}
		contentType, err := validateMaterialContents(fileHeader.Filename, bytes.NewReader(contents), int64(len(contents)))
		if err != nil {
			logger.Debugf("invalid course material upload: %v", err)
			jsonutil.MarshalResponse(w, http.StatusBadRequest, v1.ErrorResponse{
				Message: err.Error(),
				Error:   http.StatusBadRequest,
			})
			return
		}
		fileName, err := courseMaterialDisplayName(fileHeader.Filename, r.FormValue("file_name"))
		if err != nil {
			jsonutil.MarshalResponse(w, http.StatusBadRequest, v1.ErrorResponse{
				Message: err.Error(),
				Error:   http.StatusBadRequest,
			})
			return
		}

		logger.Debugf("received request to upload course file by session id: %d", profile.SessionId)

		course, err := s.db.GetCourse(ctx, tag)

		if err != nil || course == nil {
			logger.Debugf("course with tag %s not found: %v", tag, err)
			errorResponse := v1.ErrorResponse{
				Message: "invalid course tag",
				Error:   http.StatusBadRequest,
			}
			jsonutil.MarshalResponse(w, http.StatusBadRequest, errorResponse)
			return
		}

		fileId := strconv.FormatUint(s.generator.Next(), 10)

		// Audio/video is already compressed, and gzip would break range requests
		// that browsers use to stream and seek, so media is stored as-is.
		storedContents := contents
		var encoding *string
		if !coursefile.IsMedia(contentType) {
			storedContents, err = utils.CompressData(contents)
			if err != nil {
				logger.Errorf("failed to compress file contents: %v", err)
				errorResponse := v1.ErrorResponse{
					Message: "an error occurred. please try again later.",
					Error:   http.StatusInternalServerError,
				}
				jsonutil.MarshalResponse(w, http.StatusInternalServerError, errorResponse)
				return
			}
			gzipEncoding := "gzip"
			encoding = &gzipEncoding
		}

		cacheControl := "max-age=31536000, immutable"
		disposition := mime.FormatMediaType("attachment", map[string]string{"filename": fileName})

		// CreateObject may rewrite the blob's content type (it clears it for video),
		// so pass a copy to keep the real type for the database row below.
		blobContentType := contentType
		err = s.storage.CreateObject(ctx, fileId, &blobContentType, &cacheControl, encoding, &disposition, storedContents)

		if err != nil {
			logger.Errorf("failed to upload file to blob storage: %v", err)
			errorResponse := v1.ErrorResponse{
				Message: "an error occurred. please try again later.",
				Error:   http.StatusInternalServerError,
			}
			jsonutil.MarshalResponse(w, http.StatusInternalServerError, errorResponse)
			return
		}

		err = s.db.InsertCourseFile(ctx, &model.CourseFile{
			ID:        fileId,
			BlobName:  fileId,
			Name:      fileName,
			Type:      contentType,
			Size:      len(storedContents),
			CourseTag: course.Tag,
			UserId:    profile.UserId,
			SessionId: &profile.SessionId,
			Sender:    utils.SenderOf(r),
		})

		if err != nil {
			logger.Errorf("failed to insert course file record to database: %v", err)
			errorResponse := v1.ErrorResponse{
				Message: "an error occurred. please try again later.",
				Error:   http.StatusInternalServerError,
			}
			jsonutil.MarshalResponse(w, http.StatusInternalServerError, errorResponse)
			return
		}

		w.WriteHeader(http.StatusCreated)

	})
}

func writeCourseFileTooLarge(w http.ResponseWriter, limit int64) {
	jsonutil.MarshalResponse(w, http.StatusRequestEntityTooLarge, v1.ErrorResponse{
		Message: fmt.Sprintf("file size cannot exceed %d MB", limit>>20),
		Error:   http.StatusRequestEntityTooLarge,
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
