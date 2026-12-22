package coursescan

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/osamashannak/uaeu-space/services/pkg/azure/blobstorage"
	"github.com/osamashannak/uaeu-space/services/pkg/virustotal"
)

type fakeFile struct {
	File
	hash     string
	status   string
	stats    *virustotal.Stats
	attempts int
}

type fakeStore struct{ files []*fakeFile }

func (s *fakeStore) list(awaiting bool) (files []File, _ error) {
	for _, file := range s.files {
		if file.status == StatusPending && (file.AnalysisID != "") == awaiting {
			files = append(files, file.File)
		}
	}
	return files, nil
}

func (s *fakeStore) get(id int64) *fakeFile {
	for _, file := range s.files {
		if file.ID == id {
			return file
		}
	}
	return nil
}

func (s *fakeStore) UnscannedFiles(context.Context) ([]File, error)   { return s.list(false) }
func (s *fakeStore) AwaitingAnalysis(context.Context) ([]File, error) { return s.list(true) }

func (s *fakeStore) FindCopy(_ context.Context, id int64, hash string) (*Copy, error) {
	for _, file := range s.files {
		if file.ID != id && file.hash == hash && (file.stats != nil || file.AnalysisID != "") {
			return &Copy{AnalysisID: file.AnalysisID, VirusTotal: file.stats}, nil
		}
	}
	return nil, nil
}

func (s *fakeStore) SaveHash(_ context.Context, id int64, hash string) error {
	s.get(id).hash = hash
	return nil
}

func (s *fakeStore) SaveAnalysis(_ context.Context, id int64, analysisID string, report Report) error {
	file := s.get(id)
	file.AnalysisID, file.Report = analysisID, report
	return nil
}

func (s *fakeStore) SaveResult(_ context.Context, id int64, result Result) error {
	file := s.get(id)
	file.AnalysisID, file.status, file.Report, file.stats = "", result.Status, result.Report, result.VirusTotal
	return nil
}

func (s *fakeStore) SaveFailure(_ context.Context, id int64, reason string, limit int) error {
	file := s.get(id)
	file.AnalysisID = ""
	file.attempts++
	if file.attempts >= limit {
		file.status = StatusError
	}
	return nil
}

type fakeStorage map[string]string

func (s fakeStorage) ReadObject(_ context.Context, name string, _ int64) ([]byte, error) {
	contents, ok := s[name]
	if !ok {
		return nil, blobstorage.ErrObjectNotFound
	}
	return []byte(contents), nil
}

type fakeAntivirus struct {
	signature string
	err       error
	age       time.Duration
}

func (a fakeAntivirus) Version(context.Context) (string, time.Time, error) {
	return "ClamAV test", time.Now().Add(-a.age), nil
}
func (a fakeAntivirus) Scan(context.Context, []byte) (string, error) { return a.signature, a.err }

type fakeVirusTotal struct {
	stats     virustotal.Stats
	uploadErr error
	remaining int
	running   int // polls that report a running analysis first
	uploads   int
}

func (v *fakeVirusTotal) Upload(context.Context, string, []byte) (string, error) {
	v.remaining--
	if v.uploadErr != nil {
		return "", v.uploadErr
	}
	v.uploads++
	return "analysis", nil
}

func (v *fakeVirusTotal) Analysis(context.Context, string) (virustotal.Stats, bool, error) {
	if v.remaining <= 0 {
		return virustotal.Stats{}, false, virustotal.ErrQuotaExceeded
	}
	v.remaining--
	if v.running > 0 {
		v.running--
		return virustotal.Stats{}, false, nil
	}
	return v.stats, true, nil
}

func (v *fakeVirusTotal) Remaining() int { return v.remaining }

func pendingFiles(names ...string) *fakeStore {
	store := &fakeStore{}
	for i, name := range names {
		store.files = append(store.files, &fakeFile{
			File:   File{ID: int64(i + 1), Name: name + ".txt", BlobName: name},
			status: StatusPending,
		})
	}
	return store
}

var cleanStats = virustotal.Stats{Undetected: 60}

func TestVerdicts(t *testing.T) {
	tests := []struct {
		name      string
		contents  string
		signature string
		stats     virustotal.Stats
		want      string
	}{
		{"clean", "notes", "", cleanStats, StatusClean},
		{"clamav match", "notes", "Win.Test.EICAR_HDB-1", cleanStats, StatusMalicious},
		{"clamav heuristic", "notes", "Heuristics.Encrypted.Doc", cleanStats, StatusSuspicious},
		{"one engine", "notes", "", virustotal.Stats{Malicious: 1, Undetected: 60}, StatusSuspicious},
		{"several engines", "notes", "", virustotal.Stats{Malicious: 3, Undetected: 60}, StatusMalicious},
		{"unsafe contents", "\x00\x01\x02", "", cleanStats, StatusSuspicious},
		{"too few verdicts", "notes", "", virustotal.Stats{Undetected: 2}, StatusPending},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			store := pendingFiles("a")
			scanner := New(store, fakeStorage{"a": test.contents}, fakeAntivirus{signature: test.signature},
				&fakeVirusTotal{stats: test.stats, remaining: 100, running: 2})
			if err := scanner.Run(context.Background()); err != nil {
				t.Fatal(err)
			}
			if got := store.files[0].status; got != test.want {
				t.Fatalf("status = %q, want %q", got, test.want)
			}
		})
	}
}

func TestIdenticalFilesAreUploadedOnce(t *testing.T) {
	store := pendingFiles("a", "b")
	virusTotal := &fakeVirusTotal{stats: cleanStats, remaining: 100}
	scanner := New(store, fakeStorage{"a": "same", "b": "same"}, fakeAntivirus{}, virusTotal)
	if err := scanner.Run(context.Background()); err != nil {
		t.Fatal(err)
	}
	if virusTotal.uploads != 1 {
		t.Fatalf("uploads = %d, want 1", virusTotal.uploads)
	}
	for _, file := range store.files {
		if file.status != StatusClean {
			t.Fatalf("file %d status = %q", file.ID, file.status)
		}
	}
}

func TestQuotaLeavesFilesPending(t *testing.T) {
	store := pendingFiles("a", "b", "c")
	storage := fakeStorage{"a": "1", "b": "2", "c": "3"}
	scanner := New(store, storage, fakeAntivirus{}, &fakeVirusTotal{stats: cleanStats, remaining: 4})
	if err := scanner.Run(context.Background()); err != nil {
		t.Fatal(err)
	}
	if store.files[0].status != StatusClean || store.files[2].status != StatusPending {
		t.Fatalf("statuses = %q, %q", store.files[0].status, store.files[2].status)
	}
}

func TestOutageStopsRunWithoutCleaningFiles(t *testing.T) {
	outage := errors.New("unavailable")
	for name, scanner := range map[string]func(Store, Storage) *Scanner{
		"clamav": func(store Store, storage Storage) *Scanner {
			return New(store, storage, fakeAntivirus{err: outage}, &fakeVirusTotal{remaining: 100})
		},
		"virustotal": func(store Store, storage Storage) *Scanner {
			return New(store, storage, fakeAntivirus{}, &fakeVirusTotal{uploadErr: outage, remaining: 100})
		},
	} {
		t.Run(name, func(t *testing.T) {
			store := pendingFiles("a", "b", "c", "d")
			err := scanner(store, fakeStorage{"a": "1", "b": "2", "c": "3", "d": "4"}).Run(context.Background())
			if !errors.Is(err, outage) {
				t.Fatalf("error = %v", err)
			}
			for _, file := range store.files {
				if file.status != StatusPending {
					t.Fatalf("file %d status = %q", file.ID, file.status)
				}
			}
			if store.files[3].attempts != 0 {
				t.Fatal("run continued after repeated failures")
			}
		})
	}
}

func TestMissingFileAndOldSignatures(t *testing.T) {
	store := pendingFiles("gone")
	if err := New(store, fakeStorage{}, fakeAntivirus{}, &fakeVirusTotal{remaining: 100}).Run(context.Background()); err != nil {
		t.Fatal(err)
	}
	if store.files[0].status != StatusError {
		t.Fatalf("status = %q", store.files[0].status)
	}

	old := New(pendingFiles("a"), fakeStorage{"a": "x"}, fakeAntivirus{age: 8 * 24 * time.Hour}, &fakeVirusTotal{remaining: 100})
	if err := old.Run(context.Background()); err == nil {
		t.Fatal("expected old signatures to be refused")
	}
}
