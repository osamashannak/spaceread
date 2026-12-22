package virustotal

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"
)

func testClient(t *testing.T, limit int, handler http.HandlerFunc) *Client {
	t.Helper()
	server := httptest.NewServer(handler)
	t.Cleanup(server.Close)
	return New(Config{APIKey: "key", Endpoint: server.URL, RequestLimit: limit}, server.Client())
}

func TestUploadAndAnalysis(t *testing.T) {
	client := testClient(t, 10, func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("x-apikey") != "key" {
			t.Error("missing API key")
		}
		switch r.Method + " " + r.URL.Path {
		case "POST /files":
			file, header, err := r.FormFile("file")
			if err != nil {
				t.Error(err)
				return
			}
			contents, _ := io.ReadAll(file)
			if string(contents) != "notes" || header.Filename != "file.pdf" {
				t.Errorf("uploaded %q as %q", contents, header.Filename)
			}
			_, _ = io.WriteString(w, `{"data":{"type":"analysis","id":"abc=="}}`)
		case "GET /analyses/abc==":
			_, _ = io.WriteString(w, `{"data":{"attributes":{"status":"completed","stats":{"malicious":1,"undetected":60,"type-unsupported":9}}}}`)
		default:
			t.Errorf("unexpected request %s %s", r.Method, r.URL.Path)
		}
	})

	id, err := client.Upload(context.Background(), ".pdf", []byte("notes"))
	if err != nil || id != "abc==" {
		t.Fatalf("id = %q, err = %v", id, err)
	}
	stats, done, err := client.Analysis(context.Background(), id)
	if err != nil || !done || stats.Malicious != 1 || stats.Verdicts() != 61 || stats.TypeUnsupported != 9 {
		t.Fatalf("stats = %+v, done = %v, err = %v", stats, done, err)
	}
	if client.Remaining() != 8 {
		t.Fatalf("remaining = %d", client.Remaining())
	}
}

func TestLargeUploadStaysOnVirusTotal(t *testing.T) {
	large := make([]byte, maxDirectUploadSize+1)
	client := testClient(t, 10, func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/files/upload_url" {
			t.Errorf("unexpected request to %s", r.URL.Path)
		}
		_ = json.NewEncoder(w).Encode(map[string]string{"data": "https://virustotal.com.example.org/upload"})
	})
	if _, err := client.Upload(context.Background(), ".mp4", large); err == nil {
		t.Fatal("expected an unexpected upload host to be refused")
	}
}

func TestQuotaAndRedirects(t *testing.T) {
	limited := testClient(t, 10, func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(http.StatusTooManyRequests) })
	if _, _, err := limited.Analysis(context.Background(), "a"); !errors.Is(err, ErrQuotaExceeded) || limited.Remaining() != 0 {
		t.Fatalf("err = %v, remaining = %d", err, limited.Remaining())
	}

	spent := testClient(t, 0, func(http.ResponseWriter, *http.Request) { t.Error("request sent over the limit") })
	if _, _, err := spent.Analysis(context.Background(), "a"); !errors.Is(err, ErrQuotaExceeded) {
		t.Fatalf("err = %v", err)
	}

	redirected := testClient(t, 10, func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/elsewhere" {
			t.Error("followed a redirect with the API key")
		}
		http.Redirect(w, r, "/elsewhere", http.StatusFound)
	})
	if _, _, err := redirected.Analysis(context.Background(), "a"); err == nil {
		t.Fatal("expected a redirect to fail")
	}
}

func TestRequestsAreSpacedOut(t *testing.T) {
	client := testClient(t, 10, func(w http.ResponseWriter, _ *http.Request) { _, _ = io.WriteString(w, `{}`) })
	client.cfg.RequestInterval = 40 * time.Millisecond
	start := time.Now()
	for range 3 {
		if _, _, err := client.Analysis(context.Background(), "a"); err != nil {
			t.Fatal(err)
		}
	}
	if elapsed := time.Since(start); elapsed < 80*time.Millisecond {
		t.Fatalf("three requests took only %v", elapsed)
	}
}
