package filepreview

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"testing"
)

type fakeChecks struct {
	files    []CheckFile
	attempts map[string]int
	saved    map[string]Check
}

func (s *fakeChecks) UncheckedFiles(context.Context) ([]CheckFile, error) { return s.files, nil }
func (s *fakeChecks) CountAttempt(_ context.Context, sha256 string, change int) error {
	s.attempts[sha256] += change
	return nil
}
func (s *fakeChecks) SaveCheck(_ context.Context, sha256 string, check Check) error {
	s.saved[sha256] = check
	return nil
}

// fakeReader treats each line of a file as a page.
type fakeReader struct{}

func (fakeReader) Pages(_ context.Context, pdf []byte, visit func(Page) error) error {
	for i, line := range strings.Split(string(pdf), "\n") {
		if err := visit(Page{Number: i + 1, Text: line}); err != nil {
			return err
		}
	}
	return nil
}
func (fakeReader) ImageText(context.Context, []byte) (string, error) { return "bad", nil }

type fakeFiles map[string]string

func (f fakeFiles) ReadObject(_ context.Context, name string, _ int64) ([]byte, error) {
	if contents, ok := f[name]; ok {
		return []byte(contents), nil
	}
	return nil, errors.New("timeout")
}

type fakeScorer struct {
	limit, calls int
	err          error
}

func (s *fakeScorer) Score(_ context.Context, page Page) (map[string]float64, error) {
	if s.calls++; s.limit > 0 && s.calls > s.limit {
		return nil, s.err
	}
	scores := map[string]float64{"sexual": 0.1, "unknown": 1}
	if strings.Contains(page.Text, "bad") {
		scores["sexual"] = 0.6
	}
	if strings.Contains(page.Text, "worse") {
		scores["sexual"] = 0.9
	}
	return scores, nil
}

func runCheck(t *testing.T, scorer *fakeScorer, wantErr error, files ...CheckFile) *fakeChecks {
	t.Helper()
	store := &fakeChecks{files: files, attempts: map[string]int{}, saved: map[string]Check{}}
	originals := fakeFiles{"pdf": "fine\nbad\nworse", "long": strings.Repeat("ب", maxTextLength) + "bad" + strings.Repeat("ب", maxTextLength) + "worse", "photo": "x"}
	checker := NewChecker(store, originals, fakeFiles{"docx.pdf": "bad"}, fakeReader{}, scorer, map[string]float64{"sexual": 0.5})
	if err := checker.Run(context.Background()); !errors.Is(err, wantErr) {
		t.Fatalf("err = %v, want %v", err, wantErr)
	}
	return store
}

func TestCheck(t *testing.T) {
	store := runCheck(t, &fakeScorer{}, nil,
		CheckFile{Type: "application/pdf", BlobName: "pdf", SHA256: "a"},
		CheckFile{Type: "application/pdf", BlobName: "pdf copy", SHA256: "a"},
		CheckFile{Type: docx, BlobName: "original", SHA256: "docx", Converted: true},
		CheckFile{Type: "image/png", BlobName: "photo", SHA256: "photo"},
		CheckFile{Type: "application/pdf", BlobName: "offline", SHA256: "offline"},
		CheckFile{Type: "application/pdf", BlobName: "long", SHA256: "long"},
	)
	want := map[string]string{
		"a":     "{1 3 [{3 sexual 0.9} {2 sexual 0.6}] 0}",
		"docx":  "{1 1 [{1 sexual 0.6}] 0}",
		"photo": "{1 1 [{0 sexual 0.6}] 0}",
		"long":  "{1 1 [{1 sexual 0.9}] 0}",
	}
	for sha256, expected := range want {
		if got := fmt.Sprint(store.saved[sha256]); got != expected {
			t.Errorf("%s = %s, want %s", sha256, got, expected)
		}
	}
	if len(store.saved) != len(want) || store.attempts["offline"] != 1 {
		t.Errorf("saved %d, attempts %v", len(store.saved), store.attempts)
	}
}

func TestCheckStopsEarly(t *testing.T) {
	files := []CheckFile{{Type: "application/pdf", BlobName: "pdf", SHA256: "a"}, {Type: "application/pdf", BlobName: "pdf", SHA256: "b"}}
	tests := map[string]struct {
		scorer      fakeScorer
		wantErr     error
		saved, a, b int
	}{
		"limit in a later file":       {scorer: fakeScorer{limit: 4, err: ErrLimitReached}, saved: 1, a: 1},
		"file larger than the limit":  {scorer: fakeScorer{limit: 1, err: ErrLimitReached}, a: 1},
		"service doesn't work at all": {scorer: fakeScorer{limit: 1, err: ErrUnavailable}, wantErr: ErrUnavailable},
	}
	for name, test := range tests {
		t.Run(name, func(t *testing.T) {
			store := runCheck(t, &test.scorer, test.wantErr, files...)
			if len(store.saved) != test.saved || store.attempts["a"] != test.a || store.attempts["b"] != test.b {
				t.Errorf("saved %v, attempts %v", store.saved, store.attempts)
			}
		})
	}
}
