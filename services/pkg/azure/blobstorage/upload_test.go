package blobstorage

import (
	"bytes"
	"context"
	"encoding/base64"
	"errors"
	"fmt"
	"io"
	"math/rand"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
	"time"
)

func newTestStorage(t *testing.T, handler http.HandlerFunc) *BlobStorage {
	t.Helper()
	server := httptest.NewServer(handler)
	t.Cleanup(server.Close)
	t.Setenv("AZURE_STORAGE_ACCOUNT", "files")
	t.Setenv("AZURE_STORAGE_ACCESS_KEY", base64.StdEncoding.EncodeToString([]byte("test")))
	t.Setenv("AZURE_STORAGE_URL", server.URL)
	storage, err := New("materials")
	if err != nil {
		t.Fatal(err)
	}
	return storage
}

func TestUploadURL(t *testing.T) {
	t.Setenv("AZURE_STORAGE_ACCOUNT", "files")
	t.Setenv("AZURE_STORAGE_ACCESS_KEY", base64.StdEncoding.EncodeToString([]byte("test")))
	for _, test := range []struct{ publicURL, address, protocol string }{
		{"", "https://files.blob.core.windows.net/materials/7", "https"},
		{"http://localhost:10000/files", "http://localhost:10000/files/materials/7", "https,http"},
	} {
		t.Setenv("AZURE_STORAGE_PUBLIC_URL", test.publicURL)
		storage, err := New("materials")
		if err != nil {
			t.Fatal(err)
		}
		link, err := storage.UploadURL("7", time.Date(2026, 1, 2, 3, 4, 5, 0, time.UTC))
		if err != nil {
			t.Fatal(err)
		}
		address, token, _ := strings.Cut(link, "?")
		query, err := url.ParseQuery(token)
		if err != nil {
			t.Fatal(err)
		}
		// "c" can only create a blob, and "b" is only this one.
		if address != test.address || query.Get("sp") != "c" || query.Get("sr") != "b" || query.Get("spr") != test.protocol ||
			query.Get("se") != "2026-01-02T03:04:05Z" || query.Get("sig") == "" {
			t.Errorf("got %s", link)
		}
	}
}

func TestAllowUploadsFrom(t *testing.T) {
	const other = `<CorsRule><AllowedOrigins>https://other.example</AllowedOrigins><AllowedMethods>GET</AllowedMethods><AllowedHeaders></AllowedHeaders><ExposedHeaders></ExposedHeaders><MaxAgeInSeconds>5</MaxAgeInSeconds></CorsRule>`
	rules, saves := other, 0
	storage := newTestStorage(t, func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Query().Get("restype") != "service" || r.URL.Query().Get("comp") != "properties" {
			w.WriteHeader(http.StatusBadRequest)
			return
		}
		if r.Method == http.MethodGet {
			w.Header().Set("Content-Type", "application/xml")
			fmt.Fprintf(w, `<StorageServiceProperties><DeleteRetentionPolicy><Enabled>true</Enabled><Days>7</Days></DeleteRetentionPolicy><Cors>%s</Cors></StorageServiceProperties>`, rules)
			return
		}
		body, _ := io.ReadAll(r.Body)
		saves++
		_, saved, _ := strings.Cut(string(body), "<Cors>")
		rules, _, _ = strings.Cut(saved, "</Cors>")
		// Storage keeps the settings that aren't mentioned.
		if strings.Contains(string(body), "DeleteRetentionPolicy") {
			t.Errorf("changed other settings: %s", body)
		}
		w.WriteHeader(http.StatusAccepted)
	})

	for range 2 {
		if err := storage.AllowUploadsFrom(context.Background(), []string{"https://a.example", "https://b.example"}); err != nil {
			t.Fatal(err)
		}
	}
	if saves != 1 {
		t.Errorf("saved %d times, want once", saves)
	}
	for _, want := range []string{"https://other.example", "<AllowedOrigins>https://a.example,https://b.example</AllowedOrigins>", "<AllowedMethods>PUT</AllowedMethods>"} {
		if !strings.Contains(rules, want) {
			t.Errorf("%s is not in %s", want, rules)
		}
	}
}

func TestObjectReader(t *testing.T) {
	contents := make([]byte, 2*readerBlocks*readerBlockSize+12345)
	rand.New(rand.NewSource(1)).Read(contents)
	requests, down, encoding := 0, false, ""
	storage := newTestStorage(t, func(w http.ResponseWriter, r *http.Request) {
		if down {
			w.WriteHeader(http.StatusForbidden)
			return
		}
		w.Header().Set("x-ms-blob-type", "BlockBlob")
		w.Header().Set("Etag", `"1"`)
		if encoding != "" {
			w.Header().Set("Content-Encoding", encoding)
		}
		if r.Method == http.MethodHead {
			w.Header().Set("Content-Length", fmt.Sprint(len(contents)))
			return
		}
		requests++
		r.Header.Set("Range", r.Header.Get("x-ms-range"))
		http.ServeContent(w, r, "", time.Time{}, bytes.NewReader(contents))
	})
	open := func() *ObjectReader {
		t.Helper()
		reader, err := storage.OpenUploaded(context.Background(), "7")
		if err != nil {
			t.Fatal(err)
		}
		return reader
	}

	reader := open()
	if reader.Size() != int64(len(contents)) {
		t.Fatalf("size %d, want %d", reader.Size(), len(contents))
	}
	all, err := io.ReadAll(io.NewSectionReader(reader, 0, reader.Size()))
	if err != nil || !bytes.Equal(all, contents) {
		t.Errorf("read %d bytes that aren't the same, err = %v", len(all), err)
	}
	if want := 2*readerBlocks + 1; requests != want {
		t.Errorf("made %d requests, want %d", requests, want)
	}
	if len(reader.blocks) != readerBlocks {
		t.Errorf("kept %d blocks, want %d", len(reader.blocks), readerBlocks)
	}
	end := make([]byte, 10)
	if n, err := reader.ReadAt(end, reader.Size()-4); n != 4 || err != io.EOF {
		t.Errorf("at the end: read %d, err = %v", n, err)
	}

	// Reading the same parts over and over stops, and isn't an error of storage.
	reader, requests = open(), 0
	for i := 0; err == nil || err == io.EOF; i++ {
		_, err = reader.ReadAt(end, int64(i%(readerBlocks+1))*readerBlockSize)
	}
	if reader.Err() != nil || requests > 5*2*readerBlocks {
		t.Errorf("stopped after %d requests, err = %v", requests, reader.Err())
	}

	// It would be read decompressed, which isn't what is stored.
	encoding = "gzip"
	if _, err := storage.OpenUploaded(context.Background(), "7"); !errors.Is(err, ErrObjectUnusable) {
		t.Errorf("opened a file that says it's compressed: %v", err)
	}
	encoding = ""

	reader, down = open(), true
	if _, err := reader.ReadAt(end, 0); err == nil || !errors.Is(err, reader.Err()) {
		t.Errorf("storage is down: %v, %v", err, reader.Err())
	}
}
