package course

import (
	"archive/zip"
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"strings"
	"sync"
	"testing"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	v1 "github.com/osamashannak/uaeu-space/services/internal/api/v1"
	coursedb "github.com/osamashannak/uaeu-space/services/internal/course/database"
	"github.com/osamashannak/uaeu-space/services/pkg/authsession"
	"github.com/osamashannak/uaeu-space/services/pkg/azure/blobstorage"
	"github.com/osamashannak/uaeu-space/services/pkg/database"
	"github.com/osamashannak/uaeu-space/services/pkg/gateway"
	"github.com/osamashannak/uaeu-space/services/pkg/snowflake"
)

type anySession struct{ authsession.SessionStore }

func (anySession) CreateSession(context.Context, int64, string, string, string) error { return nil }

// fakeStorage answers like Azure for the few requests that uploads need.
type fakeStorage struct {
	mu    sync.Mutex
	files map[string]*storedFile
	sent  int64
	down  bool
}

type storedFile struct {
	contents []byte
	size     int64 // when it's more than the contents
	kind     string
	headers  http.Header
}

func (s *fakeStorage) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	s.mu.Lock()
	defer s.mu.Unlock()
	name := strings.TrimPrefix(r.URL.Path, "/materials/")
	file := s.files[name]
	switch {
	case s.down:
		w.Header().Set("x-ms-error-code", "AuthenticationFailed")
		w.WriteHeader(http.StatusForbidden)
	case file == nil:
		w.Header().Set("x-ms-error-code", "BlobNotFound")
		w.WriteHeader(http.StatusNotFound)
	case r.Method == http.MethodDelete:
		delete(s.files, name)
		w.WriteHeader(http.StatusAccepted)
	case r.Method == http.MethodPut && r.URL.Query().Get("comp") == "properties":
		file.headers = r.Header.Clone()
	default:
		size := max(file.size, int64(len(file.contents)))
		w.Header().Set("x-ms-blob-type", file.kind)
		w.Header().Set("Etag", `"1"`)
		if r.Method == http.MethodHead {
			w.Header().Set("Content-Length", fmt.Sprint(size))
			return
		}
		var start, end int64
		if _, err := fmt.Sscanf(r.Header.Get("x-ms-range"), "bytes=%d-%d", &start, &end); err != nil {
			w.WriteHeader(http.StatusBadRequest)
			return
		}
		part := make([]byte, min(end+1, size)-start)
		if start < int64(len(file.contents)) {
			copy(part, file.contents[start:])
		}
		s.sent += int64(len(part))
		w.Header().Set("Content-Range", fmt.Sprintf("bytes %d-%d/%d", start, start+int64(len(part))-1, size))
		w.Header().Set("Content-Length", fmt.Sprint(len(part)))
		w.WriteHeader(http.StatusPartialContent)
		_, _ = w.Write(part)
	}
}

func docx(t *testing.T) []byte {
	t.Helper()
	var archive bytes.Buffer
	writer := zip.NewWriter(&archive)
	for name, contents := range map[string]string{
		"[Content_Types].xml": `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`,
		"_rels/.rels":         `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`,
		"word/document.xml":   `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"/>`,
	} {
		part, err := writer.Create(name)
		if err != nil {
			t.Fatal(err)
		}
		_, _ = part.Write([]byte(contents))
	}
	if err := writer.Close(); err != nil {
		t.Fatal(err)
	}
	return archive.Bytes()
}

// Set TEST_DATABASE_URL to a migrated, disposable database to run this test.
func TestDirectUpload(t *testing.T) {
	databaseURL := os.Getenv("TEST_DATABASE_URL")
	if databaseURL == "" {
		t.Skip("TEST_DATABASE_URL is not set")
	}
	ctx := context.Background()
	config, err := pgxpool.ParseConfig(databaseURL)
	if err != nil {
		t.Fatal(err)
	}
	config.ConnConfig.DefaultQueryExecMode = pgx.QueryExecModeSimpleProtocol
	pool, err := pgxpool.NewWithConfig(ctx, config)
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()
	exec := func(sql string, args ...any) {
		t.Helper()
		if _, err := pool.Exec(ctx, sql, args...); err != nil {
			t.Fatal(err)
		}
	}
	cleanUp := func() {
		exec(`DELETE FROM course.pending_upload WHERE course_tag = 'DIRECTTEST'`)
		exec(`DELETE FROM course.file WHERE course_tag = 'DIRECTTEST'`)
		exec(`DELETE FROM course.course WHERE tag = 'DIRECTTEST'`)
		exec(`DELETE FROM account.session WHERE id IN (970001, 970002)`)
	}
	cleanUp()
	defer cleanUp()
	exec(`INSERT INTO course.course (tag, name) VALUES ('DIRECTTEST', 'Direct uploads')`)
	exec(`INSERT INTO account.session (id, token, ip_address) VALUES (970001, 'direct-1', '192.0.2.1'), (970002, 'direct-2', '192.0.2.1')`)

	azure := &fakeStorage{files: map[string]*storedFile{}}
	azureServer := httptest.NewServer(azure)
	defer azureServer.Close()
	t.Setenv("AZURE_STORAGE_ACCOUNT", "files")
	t.Setenv("AZURE_STORAGE_ACCESS_KEY", base64.StdEncoding.EncodeToString([]byte("test")))
	t.Setenv("AZURE_STORAGE_URL", azureServer.URL)
	storage, err := blobstorage.New("materials")
	if err != nil {
		t.Fatal(err)
	}
	server := &Server{
		db:        coursedb.New(&database.DB{Pool: pool}),
		storage:   storage,
		generator: snowflake.New(1),
		gateway:   gateway.New(anySession{}, snowflake.New(1), gateway.Config{JWTSecret: "test"}, nil),
	}

	// post sends a request from one browser.
	post := func(handler http.Handler, session int64, body any) (int, string) {
		t.Helper()
		encoded, err := json.Marshal(body)
		if err != nil {
			t.Fatal(err)
		}
		request := httptest.NewRequest("POST", "/", bytes.NewReader(encoded))
		request.Header.Set("Content-Type", "application/json")
		request.Header.Set("X-Forwarded-For", "203.0.113.7")
		recorder := httptest.NewRecorder()
		server.gateway.Middleware(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			profile, _ := server.gateway.GetProfile(r.Context())
			profile.SessionId = session
			handler.ServeHTTP(w, r)
		})).ServeHTTP(recorder, request)
		return recorder.Code, recorder.Body.String()
	}
	start := func(name string, size int64) (int, v1.StartUploadResponse) {
		t.Helper()
		code, body := post(server.StartUpload(), 970001, v1.StartUploadRequest{Tag: "directtest", FileName: name, Title: "Week 1", Size: size})
		var response v1.StartUploadResponse
		_ = json.Unmarshal([]byte(body), &response)
		return code, response
	}
	finish := func(session int64, id string) (int, string) {
		t.Helper()
		return post(server.FinishUpload(), session, v1.FinishUploadRequest{ID: id})
	}

	const limit = 100 << 20
	for _, test := range []struct {
		name string
		size int64
		want int
	}{
		{"notes.pdf", limit, http.StatusCreated},
		{"notes.pdf", limit + 1, http.StatusRequestEntityTooLarge},
		{"notes.pdf", 0, http.StatusBadRequest},
		{"notes.exe", 1, http.StatusBadRequest},
	} {
		if code, _ := start(test.name, test.size); code != test.want {
			t.Errorf("starting %s of %d bytes: got %d, want %d", test.name, test.size, code, test.want)
		}
	}
	if code, _ := post(server.StartUpload(), 970001, v1.StartUploadRequest{Tag: "NOCOURSE", FileName: "notes.pdf", Size: 1}); code != http.StatusBadRequest {
		t.Errorf("starting an upload to a missing course: got %d", code)
	}

	pdf := []byte("%PDF-1.7\n")
	for _, test := range []struct {
		name, file string
		stored     storedFile
		want       int
		message    string
	}{
		{"largest file", "a.pdf", storedFile{contents: pdf, size: limit}, http.StatusCreated, ""},
		{"document", "a.docx", storedFile{contents: docx(t)}, http.StatusCreated, ""},
		{"larger than it said", "a.pdf", storedFile{contents: pdf, size: limit + 1}, http.StatusRequestEntityTooLarge, "file size cannot exceed 100 MB"},
		{"another type", "a.pdf", storedFile{contents: []byte("MZ program")}, http.StatusBadRequest, "do not match"},
		{"broken document", "a.docx", storedFile{contents: []byte("PK\x03\x04"), size: 50 << 20}, http.StatusBadRequest, "not a valid Office document"},
		{"broken old document", "a.doc", storedFile{contents: cfbMagic, size: 50 << 20}, http.StatusBadRequest, "not a valid Office document"},
		{"empty file", "a.pdf", storedFile{}, http.StatusBadRequest, "must not be empty"},
		{"file that can still grow", "a.pdf", storedFile{contents: pdf, kind: "AppendBlob"}, http.StatusBadRequest, "not a plain file"},
	} {
		t.Run(test.name, func(t *testing.T) {
			code, upload := start(test.file, 1)
			if code != http.StatusCreated {
				t.Fatalf("couldn't start: %d", code)
			}
			link, err := url.Parse(upload.URL)
			if err != nil {
				t.Fatal(err)
			}
			if link.Path != "/materials/"+upload.ID || link.Query().Get("sp") != "c" || link.Query().Get("sr") != "b" {
				t.Errorf("the link can do more than create this file: %s", upload.URL)
			}

			if code, _ := finish(970001, upload.ID); code != http.StatusUnprocessableEntity {
				t.Errorf("finishing before the file arrived: got %d", code)
			}
			stored := test.stored
			if stored.kind == "" {
				stored.kind = "BlockBlob"
			}
			azure.files[upload.ID], azure.sent = &stored, 0
			if code, _ := finish(970002, upload.ID); code != http.StatusGone {
				t.Errorf("finishing someone else's upload: got %d", code)
			}
			azure.down = true
			if code, _ := finish(970001, upload.ID); code != http.StatusInternalServerError {
				t.Errorf("finishing while storage is down: got %d", code)
			}
			azure.down = false

			code, body := finish(970001, upload.ID)
			if code != test.want || !strings.Contains(body, test.message) {
				t.Fatalf("got %d %s, want %d %s", code, body, test.want, test.message)
			}
			if azure.sent > 5<<20 {
				t.Errorf("read %d bytes to check the file", azure.sent)
			}

			var saved string
			err = pool.QueryRow(ctx, `
				SELECT concat_ws(' ', name, type, size, visible, reviewed, scan_status, session_id, host(ip_address))
				FROM course.file WHERE id = $1`, upload.ID).Scan(&saved)
			if test.want != http.StatusCreated {
				if err != pgx.ErrNoRows {
					t.Errorf("a refused file was saved: %s, %v", saved, err)
				}
				if azure.files[upload.ID] != nil {
					t.Error("a refused file is still in storage")
				}
				return
			}
			if err != nil {
				t.Fatal(err)
			}
			ext := test.file[1:]
			contentType := allowedCourseMaterialTypes[ext].canonical
			want := fmt.Sprintf("Week 1%s %s %d f f pending 970001 203.0.113.7", ext, contentType, max(stored.size, int64(len(stored.contents))))
			if saved != want {
				t.Errorf("saved %s, want %s", saved, want)
			}
			if stored.headers.Get("x-ms-blob-content-type") != contentType || !strings.Contains(stored.headers.Get("x-ms-blob-content-disposition"), "Week 1"+ext) ||
				stored.headers.Get("x-ms-blob-content-encoding") != "" {
				t.Errorf("served with %v", stored.headers)
			}
			if code, _ := finish(970001, upload.ID); code != http.StatusCreated {
				t.Errorf("finishing again: got %d", code)
			}
			if code, _ := finish(970002, upload.ID); code != http.StatusGone {
				t.Errorf("finishing someone else's file: got %d", code)
			}
		})
	}

	exec(`INSERT INTO course.pending_upload (id, session_id, course_tag, name, ip_address)
		SELECT 970100 + n, 970001, 'DIRECTTEST', 'n.pdf', '203.0.113.7' FROM generate_series(1, 100) n`)
	if code, _ := start("notes.pdf", 1); code != http.StatusTooManyRequests {
		t.Errorf("over the limit of unfinished uploads: got %d", code)
	}
	exec(`UPDATE course.pending_upload SET created_at = now() - interval '61 minutes' WHERE course_tag = 'DIRECTTEST'`)
	if code, _ := start("notes.pdf", 1); code != http.StatusCreated {
		t.Errorf("an hour later: got %d", code)
	}
}
