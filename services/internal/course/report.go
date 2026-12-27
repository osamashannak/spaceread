package course

import (
	"errors"
	"net/http"
	"strconv"
	"strings"
	"unicode/utf8"

	v1 "github.com/osamashannak/uaeu-space/services/internal/api/v1"
	"github.com/osamashannak/uaeu-space/services/internal/course/database"
	"github.com/osamashannak/uaeu-space/services/pkg/jsonutil"
	"github.com/osamashannak/uaeu-space/services/pkg/logging"
	"github.com/osamashannak/uaeu-space/services/pkg/utils"
)

const maxReportDetails = 500

// Each must be allowed by the check constraint on course.file_report.
var fileReportReasons = setOf("harmful", "wrong_course", "copyright", "personal_info", "other")

func (s *Server) ReportCourseFile() http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		ctx := r.Context()
		respondError := func(status int, message string) {
			jsonutil.MarshalResponse(w, status, v1.ErrorResponse{Message: message, Error: status})
		}

		profile, ok := s.gateway.GetProfile(ctx)
		if !ok || profile.SessionId == 0 {
			respondError(http.StatusUnauthorized, "session missing")
			return
		}
		var request v1.CourseFileReportRequest
		if code, err := jsonutil.Unmarshal(w, r, &request); err != nil {
			respondError(code, err.Error())
			return
		}
		fileID, err := strconv.ParseInt(request.FileID, 10, 64)
		if err != nil || fileID <= 0 {
			respondError(http.StatusBadRequest, "invalid file id")
			return
		}
		if _, ok := fileReportReasons[request.Reason]; !ok {
			respondError(http.StatusBadRequest, "invalid report reason")
			return
		}
		details := strings.TrimSpace(request.Details)
		if utf8.RuneCountInString(details) > maxReportDetails {
			respondError(http.StatusBadRequest, "report details are too long")
			return
		}

		err = s.db.InsertFileReport(ctx, database.FileReport{
			FileID:    fileID,
			Reason:    request.Reason,
			Details:   details,
			SessionID: profile.SessionId,
			Sender:    utils.SenderOf(r),
		})
		switch {
		case errors.Is(err, database.ErrFileNotFound):
			respondError(http.StatusNotFound, "file not found")
		case errors.Is(err, database.ErrTooManyReports):
			respondError(http.StatusTooManyRequests, "too many reports. please try again later.")
		case err != nil:
			logging.FromContext(ctx).Errorf("failed to report course file %d: %v", fileID, err)
			respondError(http.StatusInternalServerError, "an error occurred. please try again later.")
		default:
			w.WriteHeader(http.StatusCreated)
		}
	})
}
