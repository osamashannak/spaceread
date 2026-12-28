package course

import (
	"context"
	"errors"
	"fmt"
	"mime"
	"net/http"
	"strconv"
	"time"

	v1 "github.com/osamashannak/uaeu-space/services/internal/api/v1"
	"github.com/osamashannak/uaeu-space/services/internal/course/database"
	"github.com/osamashannak/uaeu-space/services/internal/course/model"
	"github.com/osamashannak/uaeu-space/services/pkg/azure/blobstorage"
	"github.com/osamashannak/uaeu-space/services/pkg/jsonutil"
	"github.com/osamashannak/uaeu-space/services/pkg/logging"
	"github.com/osamashannak/uaeu-space/services/pkg/utils"
)

const (
	maxCourseFileSize = 100 << 20
	// The browser has to start sending the file within this time.
	uploadLinkDuration = 15 * time.Minute
)

var tooLarge = fmt.Sprintf("file size cannot exceed %d MB", maxCourseFileSize>>20)

// StartUpload returns a link that the browser sends the file to. Files go straight to storage, because Cloud Run
// refuses requests over 32 MiB. Nothing is published before FinishUpload has checked what arrived.
func (s *Server) StartUpload() http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		ctx := r.Context()
		logger := logging.FromContext(ctx)

		profile, ok := s.gateway.GetProfile(ctx)
		if !ok || profile.SessionId == 0 {
			writeUploadError(w, http.StatusUnauthorized, "session missing")
			return
		}
		var request v1.StartUploadRequest
		if code, err := jsonutil.Unmarshal(w, r, &request); err != nil {
			writeUploadError(w, code, err.Error())
			return
		}
		name, err := courseMaterialDisplayName(request.FileName, request.Title)
		if err != nil {
			writeUploadError(w, http.StatusBadRequest, err.Error())
			return
		}
		if request.Size <= 0 {
			writeUploadError(w, http.StatusBadRequest, "file must not be empty")
			return
		}
		if request.Size > maxCourseFileSize {
			writeUploadError(w, http.StatusRequestEntityTooLarge, tooLarge)
			return
		}

		course, err := s.db.GetCourse(ctx, request.Tag)
		if err != nil {
			logger.Errorf("failed to get course %q for an upload: %v", request.Tag, err)
			writeUploadError(w, http.StatusInternalServerError, "an error occurred. please try again later.")
			return
		}
		if course == nil {
			writeUploadError(w, http.StatusBadRequest, "invalid course tag")
			return
		}

		upload := database.PendingUpload{
			ID:        int64(s.generator.Next()),
			SessionID: profile.SessionId,
			CourseTag: course.Tag,
			Name:      name,
		}
		id := strconv.FormatInt(upload.ID, 10)
		url, err := s.storage.UploadURL(id, time.Now().Add(uploadLinkDuration))
		if err == nil {
			err = s.db.StartUpload(ctx, upload, utils.SenderOf(r))
		}
		if errors.Is(err, database.ErrTooManyUploads) {
			writeUploadError(w, http.StatusTooManyRequests, "too many uploads. please try again later.")
			return
		}
		if err != nil {
			logger.Errorf("failed to start an upload: %v", err)
			writeUploadError(w, http.StatusInternalServerError, "an error occurred. please try again later.")
			return
		}
		jsonutil.MarshalResponse(w, http.StatusCreated, v1.StartUploadResponse{ID: id, URL: url})
	})
}

// FinishUpload checks a file that the browser sent to storage, and puts it in line for the scan and a moderator.
// The browser may ask again when it didn't get an answer.
func (s *Server) FinishUpload() http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		ctx := r.Context()
		logger := logging.FromContext(ctx)

		profile, ok := s.gateway.GetProfile(ctx)
		if !ok || profile.SessionId == 0 {
			writeUploadError(w, http.StatusUnauthorized, "session missing")
			return
		}
		var request v1.FinishUploadRequest
		if code, err := jsonutil.Unmarshal(w, r, &request); err != nil {
			writeUploadError(w, code, err.Error())
			return
		}
		id, err := strconv.ParseInt(request.ID, 10, 64)
		if err != nil || id <= 0 {
			writeUploadError(w, http.StatusBadRequest, "invalid upload id")
			return
		}

		var file *model.CourseFile
		upload, err := s.db.GetPendingUpload(ctx, id, profile.SessionId)
		if err == nil {
			file, err = s.checkUpload(ctx, upload)
		}
		if err == nil {
			file.UserId = profile.UserId
			file.SessionId = &profile.SessionId
			file.Sender = utils.SenderOf(r)
			err = s.db.FinishUpload(ctx, file)
		}
		if errors.Is(err, database.ErrUploadNotFound) {
			var finished bool
			if finished, err = s.db.IsFinished(ctx, id, profile.SessionId); err == nil && !finished {
				writeUploadError(w, http.StatusGone, "this upload has expired")
				return
			}
		}

		var refused *refusedUpload
		switch {
		case errors.As(err, &refused):
			logger.Infow("refused an upload", "upload_id", id, "reason", refused.reason)
			// The daily job deletes it too, for when this fails or the link is used again.
			if err := s.storage.DeleteObject(ctx, request.ID); err != nil {
				logger.Errorf("failed to delete refused upload %d: %v", id, err)
			}
			writeUploadError(w, refused.status, refused.reason)
		case errors.Is(err, blobstorage.ErrObjectNotFound):
			writeUploadError(w, http.StatusUnprocessableEntity, "the file has not been uploaded")
		case err != nil:
			logger.Errorf("failed to finish upload %d: %v", id, err)
			writeUploadError(w, http.StatusInternalServerError, "an error occurred. please try again later.")
		default:
			w.WriteHeader(http.StatusCreated)
		}
	})
}

type refusedUpload struct {
	status int
	reason string
}

func (e *refusedUpload) Error() string {
	return e.reason
}

// checkUpload applies the upload rules to a file in storage, and sets the headers that it's served with.
func (s *Server) checkUpload(ctx context.Context, upload *database.PendingUpload) (*model.CourseFile, error) {
	id := strconv.FormatInt(upload.ID, 10)
	contents, err := s.storage.OpenUploaded(ctx, id)
	if errors.Is(err, blobstorage.ErrObjectUnusable) {
		return nil, &refusedUpload{http.StatusBadRequest, err.Error()}
	}
	if err != nil {
		return nil, err
	}
	if contents.Size() > maxCourseFileSize {
		return nil, &refusedUpload{http.StatusRequestEntityTooLarge, tooLarge}
	}

	contentType, err := validateMaterialContents(upload.Name, contents, contents.Size())
	if contents.Err() != nil {
		return nil, contents.Err()
	}
	if err != nil {
		return nil, &refusedUpload{http.StatusBadRequest, err.Error()}
	}

	// The browser chose the ones it was sent with.
	disposition := mime.FormatMediaType("attachment", map[string]string{"filename": upload.Name})
	if err := s.storage.SetObjectHeaders(ctx, id, contentType, "max-age=31536000, immutable", disposition); err != nil {
		return nil, err
	}
	return &model.CourseFile{
		ID:        id,
		BlobName:  id,
		Name:      upload.Name,
		Type:      contentType,
		Size:      int(contents.Size()),
		CourseTag: upload.CourseTag,
	}, nil
}

func writeUploadError(w http.ResponseWriter, status int, message string) {
	jsonutil.MarshalResponse(w, status, v1.ErrorResponse{Message: message, Error: status})
}
