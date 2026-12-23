// Package filepreview prepares course files for review. It converts Office
// files to PDFs that only admins can open, and lists content that a reviewer
// wouldn't see by scrolling through the file.
package filepreview

import (
	"context"
	"errors"
	"fmt"
	"strings"

	"github.com/osamashannak/uaeu-space/services/pkg/azure/blobstorage"
	"github.com/osamashannak/uaeu-space/services/pkg/logging"
)

// Version is stored with each preview. Raise it to prepare every file again.
const Version = 1

const (
	StatusReady  = "ready"
	StatusFailed = "failed"

	maxFileSize            = 110 << 20
	maxItems               = 40
	maxItemLength          = 300
	maxConsecutiveFailures = 3
	// MaxAttempts stops a file that crashes the job from blocking the others.
	MaxAttempts = 3
)

// Kinds of hidden content. The admin site has a label for each.
const (
	KindInvisibleText = "invisible_text"
	KindTinyText      = "tiny_text"
	KindHiddenText    = "hidden_text"
	KindDeletedText   = "deleted_text"
	KindComment       = "comment"
	KindSpeakerNotes  = "speaker_notes"
	KindHiddenSlide   = "hidden_slide"
	KindHiddenSheet   = "hidden_sheet"
)

// Item is one piece of hidden content. Page is 0 when it isn't on a page.
type Item struct {
	Kind string `json:"kind"`
	Page int    `json:"page,omitempty"`
	Text string `json:"text,omitempty"`
}

type Preview struct {
	Version   int    `json:"version"`
	Status    string `json:"status"`
	Converted bool   `json:"converted"`
	Hidden    []Item `json:"hidden"`
	// MoreHidden counts items left out to keep the record small.
	MoreHidden int `json:"more_hidden,omitempty"`
}

type File struct {
	Type     string
	BlobName string
	SHA256   string
}

type Store interface {
	// PendingFiles lists files that passed the scan, need a decision and have
	// no current preview.
	PendingFiles(ctx context.Context) ([]File, error)
	// StartPreview counts an attempt. The preview counts as failed until it is saved.
	StartPreview(ctx context.Context, sha256 string) error
	// SavePreview applies to every file with the same contents.
	SavePreview(ctx context.Context, sha256 string, preview Preview) error
}

type Storage interface {
	ReadObject(ctx context.Context, name string, maxBytes int64) ([]byte, error)
}

type PreviewStorage interface {
	CreateObject(ctx context.Context, name string, contentType, cacheControl, encoding, disposition *string, contents []byte) error
}

type Converted struct {
	PDF []byte
	// OOXML is the file in its current Office format; doc and ppt files are upgraded.
	OOXML []byte
}

type Tools interface {
	Check(ctx context.Context) error
	Convert(ctx context.Context, contents []byte, format string) (*Converted, error)
	HiddenText(ctx context.Context, pdf []byte) ([]Item, error)
}

type Preparer struct {
	store    Store
	files    Storage
	previews PreviewStorage
	tools    Tools
}

func New(store Store, files Storage, previews PreviewStorage, tools Tools) *Preparer {
	return &Preparer{store: store, files: files, previews: previews, tools: tools}
}

// BlobName is where the converted PDF of a file is stored.
func BlobName(sha256 string) string { return sha256 + ".pdf" }

func (p *Preparer) Run(ctx context.Context) error {
	if err := p.tools.Check(ctx); err != nil {
		return err
	}
	files, err := p.store.PendingFiles(ctx)
	if err != nil {
		return fmt.Errorf("list files: %w", err)
	}
	logger := logging.FromContext(ctx)
	logger.Infow("preparing previews", "files", len(files))

	done := map[string]bool{}
	failures := 0
	for _, file := range files {
		if ctx.Err() != nil {
			logger.Info("time limit reached; remaining files will be prepared in the next run")
			return nil
		}
		if done[file.SHA256] {
			continue
		}
		done[file.SHA256] = true
		if err := p.prepareAndSave(ctx, file); err != nil {
			failures++
			logger.Errorw("failed to prepare a preview", "sha256", file.SHA256, "error", err)
			if failures >= maxConsecutiveFailures {
				return fmt.Errorf("stopped after %d failures in a row: %w", failures, err)
			}
			continue
		}
		failures = 0
	}
	return nil
}

func (p *Preparer) prepareAndSave(ctx context.Context, file File) error {
	if err := p.store.StartPreview(ctx, file.SHA256); err != nil {
		return err
	}
	preview, err := p.prepare(ctx, file)
	if err != nil {
		return err
	}
	if err := p.store.SavePreview(ctx, file.SHA256, preview); err != nil {
		return err
	}
	logging.FromContext(ctx).Infow("prepared preview", "sha256", file.SHA256, "status", preview.Status, "hidden", len(preview.Hidden)+preview.MoreHidden)
	return nil
}

// prepare returns an error only for problems worth retrying. A file that can't
// be converted or read gets a failed preview.
func (p *Preparer) prepare(ctx context.Context, file File) (Preview, error) {
	failed := Preview{Version: Version, Status: StatusFailed, Hidden: []Item{}}
	contents, err := p.files.ReadObject(ctx, file.BlobName, maxFileSize)
	if errors.Is(err, blobstorage.ErrObjectNotFound) || errors.Is(err, blobstorage.ErrObjectTooLarge) {
		return failed, nil
	}
	if err != nil {
		return failed, err
	}

	var items []Item
	pdf, format := contents, officeFormats[mediaType(file.Type)]
	if format != "" {
		converted, err := p.tools.Convert(ctx, contents, format)
		if err != nil {
			if ctx.Err() != nil {
				return failed, ctx.Err()
			}
			logging.FromContext(ctx).Warnw("could not convert a file", "sha256", file.SHA256, "format", format, "error", err)
			return failed, nil
		}
		pdf = converted.PDF
		if items, err = officeHiddenContent(converted.OOXML); err != nil {
			return failed, nil
		}
	}

	hiddenText, err := p.tools.HiddenText(ctx, pdf)
	if err != nil {
		if ctx.Err() != nil {
			return failed, ctx.Err()
		}
		logging.FromContext(ctx).Warnw("could not read a pdf", "sha256", file.SHA256, "error", err)
		return failed, nil
	}
	if format != "" {
		contentType, cacheControl := "application/pdf", "private, no-store"
		if err := p.previews.CreateObject(ctx, BlobName(file.SHA256), &contentType, &cacheControl, nil, nil, pdf); err != nil {
			return failed, fmt.Errorf("store preview: %w", err)
		}
	}

	preview := Preview{Version: Version, Status: StatusReady, Converted: format != "", Hidden: []Item{}}
	for _, item := range append(items, hiddenText...) {
		item.Text = cleanText(item.Text)
		if item.Text == "" && item.Kind != KindHiddenSlide || formMarkers[item.Text] {
			continue
		}
		if len(preview.Hidden) == maxItems {
			preview.MoreHidden++
			continue
		}
		preview.Hidden = append(preview.Hidden, item)
	}
	return preview, nil
}

// formMarkers are hidden labels Word adds to text copied from a web page.
var formMarkers = map[string]bool{
	"Top of Form": true, "Bottom of Form": true, "أعلى النموذج": true, "أسفل النموذج": true,
}

// officeFormats maps the stored type to the extension LibreOffice expects.
var officeFormats = map[string]string{
	"application/msword":            "doc",
	"application/vnd.ms-powerpoint": "ppt",
	"application/vnd.openxmlformats-officedocument.wordprocessingml.document":   "docx",
	"application/vnd.openxmlformats-officedocument.presentationml.presentation": "pptx",
	"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet":         "xlsx",
}

func mediaType(value string) string {
	value, _, _ = strings.Cut(value, ";")
	return strings.ToLower(strings.TrimSpace(value))
}

// cleanText collapses spaces, drops characters Postgres can't store and limits the length.
func cleanText(text string) string {
	text = strings.ReplaceAll(strings.ToValidUTF8(text, ""), "\x00", "")
	text = strings.Join(strings.Fields(text), " ")
	if runes := []rune(text); len(runes) > maxItemLength {
		return string(runes[:maxItemLength]) + "…"
	}
	return text
}
