package filepreview

import (
	"context"
	"errors"
	"fmt"
	"sort"
	"time"

	"github.com/osamashannak/uaeu-space/services/pkg/azure/blobstorage"
	"github.com/osamashannak/uaeu-space/services/pkg/logging"
)

// CheckVersion is stored with each check. Raise it to check every waiting file again.
const CheckVersion = 1

const (
	maxWarnings = 40
	// maxTextLength keeps one page from using up the limit for a whole minute.
	maxTextLength = 6000
)

// ErrLimitReached means no more pages can be scored in this run.
var ErrLimitReached = errors.New("the limit for this run is reached")

// ErrUnavailable means scoring doesn't work at all, whichever file it is.
var ErrUnavailable = errors.New("the scoring service is unavailable")

// Warning points a reviewer at a page. It never decides anything by itself.
type Warning struct {
	Page     int     `json:"page,omitempty"`
	Category string  `json:"category"`
	Score    float64 `json:"score"`
}

type Check struct {
	Version  int       `json:"version"`
	Pages    int       `json:"pages"`
	Warnings []Warning `json:"warnings"`
	// MoreWarnings counts warnings left out to keep the record small.
	MoreWarnings int `json:"more_warnings,omitempty"`
}

// Page is one page, or a whole picture, to score.
type Page struct {
	Number    int
	Text      string
	Image     []byte
	ImageType string
}

// CheckFile is a file to check. Converted files are read from their PDF copy.
type CheckFile struct {
	Type      string
	BlobName  string
	SHA256    string
	Converted bool
}

type CheckStore interface {
	UncheckedFiles(ctx context.Context) ([]CheckFile, error)
	// CountAttempt adds to a file's attempts. Files with MaxAttempts are left out.
	CountAttempt(ctx context.Context, sha256 string, change int) error
	SaveCheck(ctx context.Context, sha256 string, check Check) error
}

// Scorer rates a page from 0 to 1 for each category.
type Scorer interface {
	Score(ctx context.Context, page Page) (map[string]float64, error)
}

type PageReader interface {
	// Pages calls visit for each page of a PDF, in order.
	Pages(ctx context.Context, pdf []byte, visit func(Page) error) error
	// ImageText reads the text in a picture.
	ImageText(ctx context.Context, image []byte) (string, error)
}

type Checker struct {
	store      CheckStore
	files      Storage
	previews   Storage
	reader     PageReader
	scorer     Scorer
	thresholds map[string]float64
}

func NewChecker(store CheckStore, files, previews Storage, reader PageReader, scorer Scorer, thresholds map[string]float64) *Checker {
	return &Checker{store: store, files: files, previews: previews, reader: reader, scorer: scorer, thresholds: thresholds}
}

// Run checks waiting files until all are done or the limit is reached. A file
// is saved only when every page was scored, so a partial check never looks finished.
func (c *Checker) Run(ctx context.Context) error {
	files, err := c.store.UncheckedFiles(ctx)
	if err != nil {
		return fmt.Errorf("list unchecked files: %w", err)
	}
	logger := logging.FromContext(ctx)
	logger.Infow("checking files", "files", len(files))
	done := map[string]bool{}
	failures := 0
	for _, file := range files {
		if done[file.SHA256] {
			continue
		}
		done[file.SHA256] = true
		// Count the attempt first, so a file that crashes the job can't block the others.
		if err := c.store.CountAttempt(ctx, file.SHA256, 1); err != nil {
			return err
		}
		check, err := c.check(ctx, file)
		stopped := errors.Is(err, ErrLimitReached) || ctx.Err() != nil
		unavailable := errors.Is(err, ErrUnavailable)
		if stopped && len(done) > 1 || unavailable {
			// Not the file's fault. The first file had the whole limit to
			// itself, so if even that wasn't enough the attempt does count.
			undo, cancel := context.WithTimeout(context.WithoutCancel(ctx), 10*time.Second)
			err := c.store.CountAttempt(undo, file.SHA256, -1)
			cancel()
			if err != nil {
				return err
			}
		}
		if stopped {
			logger.Info("limit reached; remaining files will be checked in the next run")
			return nil
		}
		if unavailable {
			return err
		}
		if err == nil {
			err = c.store.SaveCheck(ctx, file.SHA256, check)
		}
		if err != nil {
			failures++
			logger.Errorw("failed to check a file", "sha256", file.SHA256, "error", err)
			if failures >= maxConsecutiveFailures {
				return fmt.Errorf("stopped after %d failures in a row: %w", failures, err)
			}
			continue
		}
		failures = 0
		logger.Infow("checked file", "sha256", file.SHA256, "pages", check.Pages, "warnings", len(check.Warnings)+check.MoreWarnings)
	}
	return nil
}

func (c *Checker) check(ctx context.Context, file CheckFile) (Check, error) {
	check := Check{Version: CheckVersion, Warnings: []Warning{}}
	storage, name := c.files, file.BlobName
	if file.Converted {
		storage, name = c.previews, BlobName(file.SHA256)
	}
	contents, err := storage.ReadObject(ctx, name, maxFileSize)
	if errors.Is(err, blobstorage.ErrObjectNotFound) {
		return check, fmt.Errorf("the file is missing: %w", err)
	}
	if err != nil {
		return check, err
	}

	visit := func(page Page) error {
		if runes := []rune(page.Text); len(runes) > maxTextLength {
			// Score long pages in parts so that no text is left out.
			for start := maxTextLength; start < len(runes); start += maxTextLength {
				part := Page{Number: page.Number, Text: string(runes[start:min(start+maxTextLength, len(runes))])}
				if err := c.score(ctx, part, &check); err != nil {
					return err
				}
			}
			page.Text = string(runes[:maxTextLength])
		}
		check.Pages++
		return c.score(ctx, page, &check)
	}
	if imageType := mediaType(file.Type); imageTypes[imageType] {
		text, textErr := c.reader.ImageText(ctx, contents)
		if textErr != nil {
			return check, textErr
		}
		err = visit(Page{Text: text, Image: contents, ImageType: imageType})
	} else {
		err = c.reader.Pages(ctx, contents, visit)
	}
	if err != nil {
		return check, err
	}

	// The most likely problems come first.
	sort.SliceStable(check.Warnings, func(i, j int) bool { return check.Warnings[i].Score > check.Warnings[j].Score })
	if extra := len(check.Warnings) - maxWarnings; extra > 0 {
		check.Warnings, check.MoreWarnings = check.Warnings[:maxWarnings], extra
	}
	return check, nil
}

// score adds at most one warning per page and category.
func (c *Checker) score(ctx context.Context, page Page, check *Check) error {
	scores, err := c.scorer.Score(ctx, page)
	if err != nil {
		return err
	}
	for category, score := range scores {
		threshold, known := c.thresholds[category]
		if !known || score < threshold {
			continue
		}
		found := false
		for i := range check.Warnings {
			if w := &check.Warnings[i]; w.Page == page.Number && w.Category == category {
				w.Score, found = max(w.Score, score), true
			}
		}
		if !found {
			check.Warnings = append(check.Warnings, Warning{Page: page.Number, Category: category, Score: score})
		}
	}
	return nil
}

var imageTypes = map[string]bool{"image/jpeg": true, "image/png": true, "image/webp": true}
