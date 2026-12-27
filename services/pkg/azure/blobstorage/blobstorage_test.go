package blobstorage

import (
	"context"
	"encoding/base64"
	"errors"
	"net/http"
	"net/http/httptest"
	"net/url"
	"testing"
	"time"

	"github.com/Azure/azure-sdk-for-go/sdk/storage/azblob"
	"github.com/osamashannak/uaeu-space/services/pkg/utils"
)

func TestReadObject(t *testing.T) {
	compressed, err := utils.CompressData([]byte("lecture notes"))
	if err != nil {
		t.Fatal(err)
	}
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/materials/gzip":
			w.Header().Set("Content-Encoding", "gzip")
			_, _ = w.Write(compressed)
		case "/materials/plain":
			_, _ = w.Write([]byte("lecture notes"))
		default:
			w.Header().Set("x-ms-error-code", "BlobNotFound")
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	defer server.Close()
	client, err := azblob.NewClientWithNoCredential(server.URL, nil)
	if err != nil {
		t.Fatal(err)
	}
	storage := &BlobStorage{accountClient: client, containerName: "materials"}

	for _, name := range []string{"gzip", "plain"} {
		contents, err := storage.ReadObject(context.Background(), name, 13)
		if err != nil || string(contents) != "lecture notes" {
			t.Errorf("%s: contents = %q, err = %v", name, contents, err)
		}
		if _, err := storage.ReadObject(context.Background(), name, 12); !errors.Is(err, ErrObjectTooLarge) {
			t.Errorf("%s: err = %v, want ErrObjectTooLarge", name, err)
		}
	}
	if _, err := storage.ReadObject(context.Background(), "gone", 10); !errors.Is(err, ErrObjectNotFound) {
		t.Errorf("err = %v, want ErrObjectNotFound", err)
	}
}

func TestDeleteObject(t *testing.T) {
	var deleted []string
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case r.Method != http.MethodDelete:
			w.WriteHeader(http.StatusMethodNotAllowed)
		case r.URL.Path == "/attachments/photo":
			deleted = append(deleted, r.URL.Path)
			w.WriteHeader(http.StatusAccepted)
		case r.URL.Path == "/attachments/gone":
			w.Header().Set("x-ms-error-code", "BlobNotFound")
			w.WriteHeader(http.StatusNotFound)
		default:
			w.Header().Set("x-ms-error-code", "AuthorizationFailure")
			w.WriteHeader(http.StatusForbidden)
		}
	}))
	defer server.Close()
	client, err := azblob.NewClientWithNoCredential(server.URL, nil)
	if err != nil {
		t.Fatal(err)
	}
	storage := &BlobStorage{accountClient: client, containerName: "attachments"}

	if err := storage.DeleteObject(context.Background(), "photo"); err != nil || len(deleted) != 1 {
		t.Errorf("photo: err = %v, deleted = %v", err, deleted)
	}
	if err := storage.DeleteObject(context.Background(), "gone"); err != nil {
		t.Errorf("a missing blob should count as deleted, got %v", err)
	}
	if err := storage.DeleteObject(context.Background(), "forbidden"); err == nil {
		t.Error("a refused delete should return an error")
	}
}

func TestTemporaryURL(t *testing.T) {
	t.Setenv("AZURE_STORAGE_ACCOUNT", "photos")
	t.Setenv("AZURE_STORAGE_ACCESS_KEY", base64.StdEncoding.EncodeToString([]byte("test")))
	storage, err := New("attachments")
	if err != nil {
		t.Fatal(err)
	}
	link := func(clock string) string {
		now, err := time.Parse(time.RFC3339, clock)
		if err != nil {
			t.Fatal(err)
		}
		return storage.temporaryURL("1.jpg", now)
	}

	first := link("2026-01-02T10:00:00Z")
	parsed, err := url.Parse(first)
	if err != nil {
		t.Fatal(err)
	}
	query := parsed.Query()
	if parsed.Path != "/attachments/1.jpg" || query.Get("sig") == "" || query.Get("sp") != "r" || query.Get("spr") != "https" ||
		query.Get("se") != "2026-01-02T12:00:00Z" || query.Get("rscc") != TemporaryCacheControl {
		t.Errorf("got %s", first)
	}
	if link("2026-01-02T10:59:59Z") != first {
		t.Error("the link should stay the same within an hour, so that browsers can keep the photo")
	}
	if link("2026-01-02T11:00:00Z") == first {
		t.Error("the link should change every hour")
	}
}
