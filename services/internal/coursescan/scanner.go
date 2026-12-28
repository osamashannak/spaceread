// Package coursescan checks uploaded course files for malware and unsafe
// content. It runs as a scheduled job, and only files it marks clean can be
// approved in the admin service.
package coursescan

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"path/filepath"
	"strings"
	"time"

	"github.com/osamashannak/uaeu-space/services/pkg/azure/blobstorage"
	"github.com/osamashannak/uaeu-space/services/pkg/logging"
	"github.com/osamashannak/uaeu-space/services/pkg/virustotal"
)

const (
	StatusPending    = "pending"
	StatusClean      = "clean"
	StatusSuspicious = "suspicious"
	StatusMalicious  = "malicious"
	StatusError      = "error"

	SeveritySuspicious = "suspicious"
	SeverityMalicious  = "malicious"

	// New files can be up to 100 MB, and a few older ones 101 MB.
	maxFileSize = 110 << 20

	// One or two engines out of about 70 are often wrong. They still block
	// approval, but don't take down a file that is already public.
	maliciousEngineCount = 3
	// Fewer verdicts than this isn't a meaningful VirusTotal result.
	minimumVerdicts = 10

	maxAttempts            = 5
	maxConsecutiveFailures = 3
	maxSignatureAge        = 7 * 24 * time.Hour
)

type Finding struct {
	Code     string `json:"code"`
	Message  string `json:"message"`
	Severity string `json:"severity"`
}

// Report is stored in course.file.scan_report.
type Report struct {
	Findings []Finding `json:"findings"`
	Scanner  string    `json:"scanner,omitempty"`
	Error    string    `json:"error,omitempty"`
}

type File struct {
	ID         int64
	Name       string
	BlobName   string
	AnalysisID string
	Report     Report
}

type Result struct {
	Status     string
	Report     Report
	VirusTotal *virustotal.Stats
}

// Copy is the VirusTotal state of another upload with identical contents.
type Copy struct {
	AnalysisID string
	VirusTotal *virustotal.Stats
}

type Store interface {
	UnscannedFiles(ctx context.Context) ([]File, error)
	AwaitingAnalysis(ctx context.Context) ([]File, error)
	FindCopy(ctx context.Context, fileID int64, sha256 string) (*Copy, error)
	SaveHash(ctx context.Context, fileID int64, sha256 string) error
	SaveAnalysis(ctx context.Context, fileID int64, analysisID string, report Report) error
	SaveResult(ctx context.Context, fileID int64, result Result) error
	// SaveFailure keeps the file pending until it has failed maxAttempts times.
	SaveFailure(ctx context.Context, fileID int64, reason string, maxAttempts int) error
}

type Storage interface {
	ReadObject(ctx context.Context, name string, maxBytes int64) ([]byte, error)
}

type Antivirus interface {
	Version(ctx context.Context) (string, time.Time, error)
	Scan(ctx context.Context, contents []byte) (string, error)
}

type VirusTotal interface {
	Upload(ctx context.Context, extension string, contents []byte) (string, error)
	Analysis(ctx context.Context, id string) (virustotal.Stats, bool, error)
	Remaining() int
}

type Scanner struct {
	store      Store
	storage    Storage
	antivirus  Antivirus
	virusTotal VirusTotal

	antivirusVersion string
	awaiting         int
	failures         int
}

func New(store Store, storage Storage, antivirus Antivirus, virusTotal VirusTotal) *Scanner {
	return &Scanner{store: store, storage: storage, antivirus: antivirus, virusTotal: virusTotal}
}

// Run scans as many files as the time limit on ctx and the VirusTotal quota
// allow. Whatever is left stays pending for the next run.
func (s *Scanner) Run(ctx context.Context) error {
	version, signatures, err := s.antivirus.Version(ctx)
	if err != nil {
		return fmt.Errorf("check antivirus: %w", err)
	}
	if age := time.Since(signatures); age > maxSignatureAge {
		return fmt.Errorf("antivirus signatures are %d days old", int(age.Hours()/24))
	}
	s.antivirusVersion = version

	err = s.run(ctx)
	if errors.Is(err, virustotal.ErrQuotaExceeded) {
		logging.FromContext(ctx).Info("virustotal quota used up; remaining files will be scanned in the next run")
		return nil
	}
	if errors.Is(ctx.Err(), context.DeadlineExceeded) {
		logging.FromContext(ctx).Info("time limit reached; remaining files will be scanned in the next run")
		return nil
	}
	return err
}

func (s *Scanner) run(ctx context.Context) error {
	// Collect results left over from earlier runs first.
	if err := s.collectAnalyses(ctx, false); err != nil {
		return err
	}

	files, err := s.store.UnscannedFiles(ctx)
	if err != nil {
		return fmt.Errorf("list unscanned files: %w", err)
	}
	logging.FromContext(ctx).Infow("scanning course files", "unscanned", len(files))
	for _, file := range files {
		if ctx.Err() != nil {
			return ctx.Err()
		}
		// Keep enough quota to collect the results of files already uploaded.
		if s.virusTotal.Remaining() <= s.awaiting+virustotal.UploadCost(maxFileSize) {
			logging.FromContext(ctx).Info("reserving the remaining virustotal quota for results")
			break
		}
		if err := s.handleFailure(ctx, file, s.scan(ctx, file)); err != nil {
			return err
		}
	}
	return s.collectAnalyses(ctx, true)
}

func (s *Scanner) scan(ctx context.Context, file File) error {
	contents, err := s.storage.ReadObject(ctx, file.BlobName, maxFileSize)
	switch {
	case errors.Is(err, blobstorage.ErrObjectNotFound):
		return s.finishWithError(ctx, file, "The stored file is missing")
	case errors.Is(err, blobstorage.ErrObjectTooLarge):
		return s.finishWithError(ctx, file, "The file is too large to scan")
	case err != nil:
		return err
	}

	sum := sha256.Sum256(contents)
	hash := hex.EncodeToString(sum[:])
	if err := s.store.SaveHash(ctx, file.ID, hash); err != nil {
		return err
	}

	report := Report{Scanner: s.antivirusVersion, Findings: inspect(file.Name, contents)}
	signature, err := s.antivirus.Scan(ctx, contents)
	if err != nil {
		return err
	}
	if signature != "" {
		report.Findings = append(report.Findings, antivirusFinding(signature))
	}
	if verdict(report.Findings) == StatusMalicious {
		return s.finish(ctx, file, report, nil)
	}

	duplicate, err := s.store.FindCopy(ctx, file.ID, hash)
	if err != nil {
		return err
	}
	if duplicate != nil && duplicate.VirusTotal != nil {
		return s.finish(ctx, file, report, duplicate.VirusTotal)
	}
	analysisID := ""
	if duplicate != nil {
		analysisID = duplicate.AnalysisID
	}
	if analysisID == "" {
		analysisID, err = s.virusTotal.Upload(ctx, strings.ToLower(filepath.Ext(file.Name)), contents)
		if err != nil {
			return err
		}
	}
	if err := s.store.SaveAnalysis(ctx, file.ID, analysisID, report); err != nil {
		return err
	}
	s.awaiting++
	return nil
}

// collectAnalyses checks every outstanding VirusTotal analysis once or, with
// wait set, until all are done. The VirusTotal client spaces out the requests.
func (s *Scanner) collectAnalyses(ctx context.Context, wait bool) error {
	for {
		files, err := s.store.AwaitingAnalysis(ctx)
		if err != nil {
			return fmt.Errorf("list files awaiting analysis: %w", err)
		}
		s.awaiting = len(files)
		for _, file := range files {
			if err := s.handleFailure(ctx, file, s.collect(ctx, file)); err != nil {
				return err
			}
		}
		if !wait || s.awaiting == 0 {
			return nil
		}
	}
}

func (s *Scanner) collect(ctx context.Context, file File) error {
	stats, done, err := s.virusTotal.Analysis(ctx, file.AnalysisID)
	if err != nil {
		return err
	}
	if !done {
		return nil
	}
	if stats.Verdicts() < minimumVerdicts {
		return fmt.Errorf("virustotal returned only %d verdicts", stats.Verdicts())
	}
	s.awaiting--
	return s.finish(ctx, file, file.Report, &stats)
}

func (s *Scanner) finish(ctx context.Context, file File, report Report, stats *virustotal.Stats) error {
	if stats != nil {
		if finding, found := virusTotalFinding(*stats); found {
			report.Findings = append(report.Findings, finding)
		}
	}
	result := Result{Status: verdict(report.Findings), Report: report, VirusTotal: stats}
	if err := s.store.SaveResult(ctx, file.ID, result); err != nil {
		return err
	}
	logging.FromContext(ctx).Infow("scanned course file", "file_id", file.ID, "status", result.Status)
	return nil
}

func (s *Scanner) finishWithError(ctx context.Context, file File, reason string) error {
	return s.store.SaveResult(ctx, file.ID, Result{
		Status: StatusError,
		Report: Report{Scanner: s.antivirusVersion, Error: reason},
	})
}

// handleFailure records a problem with one file and moves on, but stops the run
// when several files in a row fail, since that points to an outage.
func (s *Scanner) handleFailure(ctx context.Context, file File, err error) error {
	if err == nil {
		s.failures = 0
		return nil
	}
	if ctx.Err() != nil || errors.Is(err, virustotal.ErrQuotaExceeded) {
		return err
	}
	logging.FromContext(ctx).Errorw("failed to scan course file", "file_id", file.ID, "error", err)
	if saveErr := s.store.SaveFailure(ctx, file.ID, err.Error(), maxAttempts); saveErr != nil {
		return errors.Join(err, saveErr)
	}
	s.failures++
	if s.failures >= maxConsecutiveFailures {
		return fmt.Errorf("stopping after %d failures in a row: %w", s.failures, err)
	}
	return nil
}

func antivirusFinding(signature string) Finding {
	// Heuristic matches cover things like macros, encryption and scan limits.
	severity := SeverityMalicious
	if strings.HasPrefix(signature, "Heuristics.") || strings.HasPrefix(signature, "PUA.") {
		severity = SeveritySuspicious
	}
	return Finding{Code: "clamav", Message: "ClamAV found " + signature, Severity: severity}
}

func virusTotalFinding(stats virustotal.Stats) (Finding, bool) {
	flagged := stats.Malicious + stats.Suspicious
	if flagged == 0 {
		return Finding{}, false
	}
	severity := SeveritySuspicious
	if stats.Malicious >= maliciousEngineCount {
		severity = SeverityMalicious
	}
	return Finding{
		Code:     "virustotal",
		Message:  fmt.Sprintf("%d of %d VirusTotal engines flagged this file", flagged, stats.Verdicts()),
		Severity: severity,
	}, true
}

func verdict(findings []Finding) string {
	status := StatusClean
	for _, finding := range findings {
		if finding.Severity == SeverityMalicious {
			return StatusMalicious
		}
		status = StatusSuspicious
	}
	return status
}
