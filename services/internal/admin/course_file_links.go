package admin

import (
	"context"
	"io"
	"net"
	"net/http"
	"time"

	v1 "github.com/osamashannak/uaeu-space/services/internal/api/v1"
	"github.com/osamashannak/uaeu-space/services/internal/filepreview"
	"github.com/osamashannak/uaeu-space/services/pkg/coursefile"
	"github.com/osamashannak/uaeu-space/services/pkg/jsonutil"
	"github.com/osamashannak/uaeu-space/services/pkg/logging"
	"github.com/osamashannak/uaeu-space/services/pkg/utils"
)

const courseFileLinkDuration = 15 * time.Minute

// CourseFileStorage reads stored course files and creates short-lived signed
// links to them.
type CourseFileStorage interface {
	GenerateInlineSASToken(blobName, fileName, contentType string, ipAddress net.IP, expiresOn time.Time) (string, error)
	GenerateAttachmentSASToken(blobName, fileName string, ipAddress net.IP, expiresOn time.Time) (string, error)
	FormatSASURL(blobName, queryParams string) string
	ObjectReader
}

type ObjectReader interface {
	OpenObject(ctx context.Context, name string) (io.ReadCloser, error)
}

type ObjectDeleter interface {
	DeleteObject(ctx context.Context, name string) error
}

// GetCourseFileContent streams a file's bytes for the review screen, which
// draws PDF pages itself. Browsers can't scroll their own PDF viewer from a page.
func (s *Server) GetCourseFileContent() http.Handler {
	return s.sendCourseFile(s.courseFileStorage, func(file *v1.AdminCourseFileSummary) string {
		return file.BlobName
	})
}

// GetCourseFilePreview streams the PDF copy of an Office file. Only this
// endpoint gives access to it; students always get the original.
func (s *Server) GetCourseFilePreview() http.Handler {
	return s.sendCourseFile(s.previewStorage, func(file *v1.AdminCourseFileSummary) string {
		preview := file.Scan.Preview
		if preview == nil || !preview.Converted || file.Scan.SHA256 == nil {
			return ""
		}
		return filepreview.BlobName(*file.Scan.SHA256)
	})
}

// sendCourseFile streams the blob that blobName picks for the file.
func (s *Server) sendCourseFile(storage ObjectReader, blobName func(*v1.AdminCourseFileSummary) string) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		fileID, ok := parsePathID(w, r, "fileID")
		if !ok {
			return
		}
		if storage == nil {
			writeError(w, http.StatusServiceUnavailable, "file storage is not configured")
			return
		}
		logger := logging.FromContext(r.Context())
		file, err := s.db.GetCourseFile(r.Context(), fileID)
		if err != nil {
			logger.Errorf("failed to get course file %d for content: %v", fileID, err)
			writeError(w, http.StatusInternalServerError, "failed to get course file")
			return
		}
		name := ""
		if file != nil {
			name = blobName(file)
		}
		if name == "" {
			writeError(w, http.StatusNotFound, "course file not found")
			return
		}
		body, err := storage.OpenObject(r.Context(), name)
		if err != nil {
			logger.Errorf("failed to open course file %d: %v", fileID, err)
			writeError(w, http.StatusBadGateway, "failed to read course file")
			return
		}
		defer body.Close()

		// Never let a browser display an upload as part of this site.
		w.Header().Set("Content-Type", "application/octet-stream")
		w.Header().Set("Content-Disposition", "attachment")
		w.Header().Set("Cache-Control", "no-store")
		if _, err := io.Copy(w, body); err != nil {
			if r.Context().Err() == nil {
				logger.Errorf("failed to send course file %d: %v", fileID, err)
			}
			// Break the connection so a partial file isn't taken as complete.
			panic(http.ErrAbortHandler)
		}
	})
}

// GetCourseFileLink returns a signed link for any course file, including hidden
// ones awaiting review. mode=preview opens supported types in the browser;
// mode=download always saves the file. Links are locked to the admin's IP.
func (s *Server) GetCourseFileLink() http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		fileID, ok := parsePathID(w, r, "fileID")
		if !ok {
			return
		}
		mode := r.URL.Query().Get("mode")
		if mode != "preview" && mode != "download" {
			writeError(w, http.StatusBadRequest, "mode must be preview or download")
			return
		}
		if s.courseFileStorage == nil {
			writeError(w, http.StatusServiceUnavailable, "file storage is not configured")
			return
		}

		logger := logging.FromContext(r.Context())
		file, err := s.db.GetCourseFile(r.Context(), fileID)
		if err != nil {
			logger.Errorf("failed to get course file %d for link: %v", fileID, err)
			writeError(w, http.StatusInternalServerError, "failed to get course file")
			return
		}
		if file == nil || file.BlobName == "" {
			writeError(w, http.StatusNotFound, "course file not found")
			return
		}

		ip := net.ParseIP(utils.GetClientIP(r))
		expiresOn := time.Now().Add(courseFileLinkDuration)
		var query string
		if mode == "preview" {
			contentType, previewable := coursefile.PreviewContentType(file.Type)
			if !previewable {
				writeError(w, http.StatusUnsupportedMediaType, "preview is only available for PDF, image, audio and video files")
				return
			}
			query, err = s.courseFileStorage.GenerateInlineSASToken(file.BlobName, file.Name, contentType, ip, expiresOn)
		} else {
			query, err = s.courseFileStorage.GenerateAttachmentSASToken(file.BlobName, file.Name, ip, expiresOn)
		}
		if err != nil || query == "" {
			logger.Errorf("failed to sign %s link for course file %d: %v", mode, fileID, err)
			writeError(w, http.StatusInternalServerError, "failed to create file link")
			return
		}

		jsonutil.MarshalResponse(w, http.StatusOK, struct {
			URL       string    `json:"url"`
			ExpiresAt time.Time `json:"expires_at"`
		}{URL: s.courseFileStorage.FormatSASURL(file.BlobName, query), ExpiresAt: expiresOn})
	})
}
