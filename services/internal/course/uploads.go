package course

import (
	"errors"
	"net/http"
	"strconv"

	v1 "github.com/osamashannak/uaeu-space/services/internal/api/v1"
	"github.com/osamashannak/uaeu-space/services/internal/course/database"
	"github.com/osamashannak/uaeu-space/services/pkg/jsonutil"
	"github.com/osamashannak/uaeu-space/services/pkg/logging"
)

// GetUploads lists the files of whoever is signed in, including the ones that aren't public.
func (s *Server) GetUploads() http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		userID, ok := s.signedInUser(w, r)
		if !ok {
			return
		}

		uploads, err := s.db.GetUploads(r.Context(), userID)
		if err != nil {
			logging.FromContext(r.Context()).Errorf("failed to get the uploads of user %d: %v", userID, err)
			jsonutil.MarshalResponse(w, http.StatusInternalServerError, v1.ErrorResponse{
				Message: "an error occurred. please try again later.",
				Error:   http.StatusInternalServerError,
			})
			return
		}
		jsonutil.MarshalResponse(w, http.StatusOK, v1.UploadsResponse{Uploads: uploads})
	})
}

func (s *Server) DeleteUpload() http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		respondError := func(status int, message string) {
			jsonutil.MarshalResponse(w, status, v1.ErrorResponse{Message: message, Error: status})
		}

		userID, ok := s.signedInUser(w, r)
		if !ok {
			return
		}
		fileID, err := strconv.ParseInt(r.URL.Query().Get("fileId"), 10, 64)
		if err != nil || fileID <= 0 {
			respondError(http.StatusBadRequest, "invalid file id")
			return
		}

		err = s.db.DeleteUpload(r.Context(), fileID, userID)
		switch {
		case errors.Is(err, database.ErrFileNotFound):
			respondError(http.StatusNotFound, "file not found")
		case err != nil:
			logging.FromContext(r.Context()).Errorf("failed to delete course file %d: %v", fileID, err)
			respondError(http.StatusInternalServerError, "an error occurred. please try again later.")
		default:
			jsonutil.MarshalResponse(w, http.StatusOK, v1.SuccessResponse{Success: true, Message: "file deleted"})
		}
	})
}

// signedInUser returns false once it has answered with an error.
func (s *Server) signedInUser(w http.ResponseWriter, r *http.Request) (int64, bool) {
	profile, ok := s.gateway.GetProfile(r.Context())
	if !ok || profile.UserId == nil {
		jsonutil.MarshalResponse(w, http.StatusUnauthorized, v1.ErrorResponse{
			Message: "authentication required",
			Error:   http.StatusUnauthorized,
		})
		return 0, false
	}
	return *profile.UserId, true
}
