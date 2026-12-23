package filepreview

import (
	"context"
	"errors"
	"strings"
	"testing"

	"github.com/osamashannak/uaeu-space/services/pkg/azure/blobstorage"
)

type fakeStore struct {
	files   []File
	started []string
	saved   map[string]Preview
}

func (s *fakeStore) PendingFiles(context.Context) ([]File, error) { return s.files, nil }
func (s *fakeStore) StartPreview(_ context.Context, sha256 string) error {
	s.started = append(s.started, sha256)
	return nil
}
func (s *fakeStore) SavePreview(_ context.Context, sha256 string, preview Preview) error {
	s.saved[sha256] = preview
	return nil
}

type fakeStorage struct {
	errs   map[string]error
	stored map[string]string
}

func (s *fakeStorage) ReadObject(_ context.Context, name string, _ int64) ([]byte, error) {
	return []byte(name), s.errs[name]
}
func (s *fakeStorage) CreateObject(_ context.Context, name string, contentType, _, _, _ *string, contents []byte) error {
	s.stored[name] = *contentType + " " + string(contents)
	return nil
}

type fakeTools struct {
	ooxml  []byte
	hidden []Item
}

func (fakeTools) Check(context.Context) error { return nil }
func (f fakeTools) Convert(_ context.Context, contents []byte, format string) (*Converted, error) {
	if string(contents) == "broken" {
		return nil, errors.New("can't convert")
	}
	return &Converted{PDF: []byte("pdf from " + format), OOXML: f.ooxml}, nil
}
func (f fakeTools) HiddenText(context.Context, []byte) ([]Item, error) { return f.hidden, nil }

const docx = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"

func TestRun(t *testing.T) {
	store := &fakeStore{saved: map[string]Preview{}, files: []File{
		{Type: docx + "; charset=binary", BlobName: "notes", SHA256: "a"},
		{Type: docx, BlobName: "notes copy", SHA256: "a"},
		{Type: docx, BlobName: "broken", SHA256: "b"},
		{Type: "application/pdf", BlobName: "slides", SHA256: "c"},
		{Type: "application/pdf", BlobName: "gone", SHA256: "d"},
		{Type: "application/pdf", BlobName: "offline", SHA256: "e"},
	}}
	storage := &fakeStorage{stored: map[string]string{}, errs: map[string]error{
		"gone": blobstorage.ErrObjectNotFound, "offline": errors.New("timeout"),
	}}
	hidden := []Item{{Kind: KindHiddenText, Text: " Top of  Form "}, {Kind: KindInvisibleText, Page: 2, Text: "a\x00 \n b" + strings.Repeat("ب", 400)}}
	for range maxItems + 1 {
		hidden = append(hidden, Item{Kind: KindTinyText, Page: 3, Text: "tiny"})
	}
	tools := fakeTools{ooxml: officeZip(t, map[string]string{"word/document.xml": "<a/>"}), hidden: hidden}
	if err := New(store, storage, storage, tools).Run(context.Background()); err != nil {
		t.Fatal(err)
	}

	if got := strings.Join(store.started, ""); got != "abcde" {
		t.Errorf("started %q, want each file's contents once", got)
	}
	if len(storage.stored) != 1 || storage.stored["a.pdf"] != "application/pdf pdf from docx" {
		t.Errorf("stored previews = %v", storage.stored)
	}
	a := store.saved["a"]
	if a.Status != StatusReady || !a.Converted || len(a.Hidden) != maxItems || a.MoreHidden != 2 {
		t.Errorf("a = %+v", a)
	}
	if text := a.Hidden[0].Text; !strings.HasPrefix(text, "a bب") || len([]rune(text)) != maxItemLength+1 {
		t.Errorf("text wasn't cleaned: %q", text)
	}
	if c := store.saved["c"]; c.Status != StatusReady || c.Converted {
		t.Errorf("c = %+v", c)
	}
	for _, sha256 := range []string{"b", "d"} {
		if store.saved[sha256].Status != StatusFailed || store.saved[sha256].Version != Version {
			t.Errorf("%s = %+v", sha256, store.saved[sha256])
		}
	}
	if _, ok := store.saved["e"]; ok {
		t.Error("a storage problem should be retried in the next run")
	}
}

func TestRunStopsWhenEverythingFails(t *testing.T) {
	store, storage := &fakeStore{saved: map[string]Preview{}}, &fakeStorage{errs: map[string]error{"x": errors.New("timeout")}}
	for _, sha256 := range []string{"a", "b", "c", "d"} {
		store.files = append(store.files, File{Type: "application/pdf", BlobName: "x", SHA256: sha256})
	}
	if err := New(store, storage, storage, fakeTools{}).Run(context.Background()); err == nil || len(store.started) != maxConsecutiveFailures {
		t.Errorf("err = %v after %d files", err, len(store.started))
	}
}
