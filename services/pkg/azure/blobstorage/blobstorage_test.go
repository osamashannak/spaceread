package blobstorage

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"testing"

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
