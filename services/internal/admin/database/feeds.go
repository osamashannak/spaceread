package database

import (
	"context"
	"fmt"
	"strings"

	v1 "github.com/osamashannak/uaeu-space/services/internal/api/v1"
)

type FeedOptions struct {
	Limit   int
	Offset  int
	Visible *bool
	Search  string
	// Reported only returns replies that people can still see and that have an open report.
	Reported bool
	// AllUploads also returns photos that aren't on a review, or are on a deleted one.
	AllUploads bool
}

// ListReviewReplies returns replies from newest to oldest, without the ones their
// author deleted. The second result is whether there are more.
func (db *AdminDB) ListReviewReplies(ctx context.Context, opts FeedOptions) ([]v1.AdminReviewReplySummary, bool, error) {
	conditions, args := []string{"rr.deleted_at IS NULL"}, []any{}
	if opts.Visible != nil {
		args = append(args, *opts.Visible)
		conditions = append(conditions, fmt.Sprintf("rr.visible = $%d", len(args)))
	}
	if opts.Search != "" {
		args = append(args, containsPattern(opts.Search))
		conditions = append(conditions, fmt.Sprintf("(rr.content ILIKE $%[1]d OR p.name ILIKE $%[1]d OR rn.name ILIKE $%[1]d)", len(args)))
	}
	if opts.Reported {
		conditions = append(conditions, publicReplySQL,
			"EXISTS (SELECT 1 FROM professor.reply_report rp WHERE rp.reply_id = rr.id AND rp.resolved_at IS NULL)")
	}
	replies, err := db.pageReplySummaries(ctx, strings.Join(conditions, " AND "), opts.Limit+1, opts.Offset, args...)
	if err != nil {
		return nil, false, fmt.Errorf("list review replies: %w", err)
	}
	if len(replies) > opts.Limit {
		return replies[:opts.Limit], true, nil
	}
	return replies, false, nil
}

// ListReviewAttachments returns the photos on reviews from newest to oldest, or every
// photo that was ever uploaded with AllUploads.
func (db *AdminDB) ListReviewAttachments(ctx context.Context, opts FeedOptions) ([]v1.AdminReviewAttachmentSummary, bool, error) {
	conditions, args := []string{"rv.id IS NOT NULL", "rv.deleted_at IS NULL"}, []any{}
	if opts.AllUploads {
		conditions = []string{"TRUE"}
	}
	if opts.Visible != nil {
		args = append(args, *opts.Visible)
		conditions = append(conditions, fmt.Sprintf("COALESCE(a.visible, false) = $%d", len(args)))
	}
	attachments, err := db.pageAttachmentSummaries(ctx, strings.Join(conditions, " AND "), opts.Limit+1, opts.Offset, args...)
	if err != nil {
		return nil, false, fmt.Errorf("list review attachments: %w", err)
	}
	if len(attachments) > opts.Limit {
		return attachments[:opts.Limit], true, nil
	}
	return attachments, false, nil
}
