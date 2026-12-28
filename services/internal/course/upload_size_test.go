package course

import (
	"bytes"
	"context"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/osamashannak/uaeu-space/services/pkg/authsession"
	"github.com/osamashannak/uaeu-space/services/pkg/gateway"
	"github.com/osamashannak/uaeu-space/services/pkg/snowflake"
)

type anySession struct{ authsession.SessionStore }

func (anySession) CreateSession(context.Context, int64, string, string, string) error { return nil }

func TestUploadSizeLimit(t *testing.T) {
	server := &Server{gateway: gateway.New(anySession{}, snowflake.New(1), gateway.Config{JWTSecret: "test"}, nil)}
	const (
		limit    = 30 << 20
		cloudRun = 32 << 20
		tooLarge = "file size cannot exceed 30 MB"
		// Files of the right size get as far as the check of their contents.
		accepted = "file contents do not match the file extension"
	)
	for _, test := range []struct {
		name         string
		file, others int
		status       int
		message      string
	}{
		{"largest file", limit, 0, http.StatusBadRequest, accepted},
		{"largest file with a long form", limit, 500 << 10, http.StatusBadRequest, accepted},
		{"one byte over", limit + 1, 0, http.StatusRequestEntityTooLarge, tooLarge},
		{"far over", limit + 5<<20, 0, http.StatusRequestEntityTooLarge, tooLarge},
	} {
		t.Run(test.name, func(t *testing.T) {
			var body bytes.Buffer
			form := multipart.NewWriter(&body)
			_ = form.WriteField("course_tag", "TEST101")
			_ = form.WriteField("file_name", strings.Repeat("n", test.others))
			file, err := form.CreateFormFile("contents", "notes.pdf")
			if err != nil {
				t.Fatal(err)
			}
			_, _ = file.Write(make([]byte, test.file))
			_ = form.Close()
			if test.message == accepted && body.Len() > cloudRun {
				t.Fatalf("Cloud Run wouldn't let a request of %d bytes through", body.Len())
			}

			request := httptest.NewRequest("POST", "/course/upload", &body)
			request.Header.Set("Content-Type", form.FormDataContentType())
			recorder := httptest.NewRecorder()
			server.gateway.Middleware(server.UploadCourseFile()).ServeHTTP(recorder, request)
			if recorder.Code != test.status || !strings.Contains(recorder.Body.String(), test.message) {
				t.Errorf("got %d %s, want %d %s", recorder.Code, recorder.Body, test.status, test.message)
			}
		})
	}
	if maxCourseUploadSize >= cloudRun {
		t.Errorf("requests of %d bytes don't get past Cloud Run", maxCourseUploadSize)
	}
}
