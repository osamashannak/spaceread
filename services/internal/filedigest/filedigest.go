// Package filedigest builds the weekly email about course files that need a
// decision.
package filedigest

import (
	"bytes"
	"context"
	"fmt"
	"html/template"
	"strings"

	"github.com/osamashannak/uaeu-space/services/pkg/database"
)

const (
	reviewURL = "https://admin.spaceread.net/course-files/review"
	queueURL  = "https://admin.spaceread.net/course-files"
)

type Counts struct {
	Ready       int // passed the scan and need a decision
	Reported    int
	Blocked     int // unreviewed, and the scan flagged them or failed
	WaitingScan int
	AutoHidden  int // hidden by the scanner or by reports in the last week
	ScanStalled bool
}

type Email struct {
	Subject string
	HTML    string
	Text    string
}

func Load(ctx context.Context, db *database.DB) (Counts, error) {
	var counts Counts
	err := db.Pool.QueryRow(ctx, `
		SELECT
			count(*) FILTER (WHERE NOT reviewed AND scan_status = 'clean'),
			(SELECT count(DISTINCT file_id) FROM course.file_report WHERE resolved_at IS NULL),
			count(*) FILTER (WHERE NOT reviewed AND scan_status IN ('suspicious', 'malicious', 'error')),
			count(*) FILTER (WHERE scan_status = 'pending'),
			(SELECT count(DISTINCT target_id) FROM moderation.action_log
				WHERE target_type = 'course_file' AND action = 'hide' AND actor_user_id IS NULL
				  AND note LIKE 'Hidden automatically:%' AND created_at > now() - interval '7 days'),
			-- The scan runs daily, so files waiting this long mean it has stopped.
			COALESCE(bool_or(scan_status = 'pending' AND created_at < now() - interval '3 days'), false)
				AND COALESCE(max(scanned_at) < now() - interval '3 days', true)
		FROM course.file
		WHERE deleted_at IS NULL`).Scan(
		&counts.Ready, &counts.Reported, &counts.Blocked, &counts.WaitingScan, &counts.AutoHidden, &counts.ScanStalled)
	return counts, err
}

// Needed reports whether there is anything to act on.
func (c Counts) Needed() bool {
	return c.Ready > 0 || c.Reported > 0 || c.Blocked > 0 || c.AutoHidden > 0 || c.ScanStalled
}

func Build(counts Counts) (Email, error) {
	var lines []string
	add := func(count int, one, many string) {
		if count == 1 {
			lines = append(lines, "1 "+one)
		} else if count > 1 {
			lines = append(lines, fmt.Sprintf("%d %s", count, many))
		}
	}
	add(counts.Reported, "file was reported by students", "files were reported by students")
	add(counts.AutoHidden, "file was hidden automatically this week", "files were hidden automatically this week")
	add(counts.Ready, "file is ready to review", "files are ready to review")
	add(counts.Blocked, "file was blocked by the malware scan", "files were blocked by the malware scan")
	add(counts.WaitingScan, "file is waiting to be scanned", "files are waiting to be scanned")

	subject := "SpaceRead files need your attention"
	switch {
	case counts.ScanStalled:
		subject = "SpaceRead's file scanner has stopped"
	case counts.Ready == 1:
		subject = "1 SpaceRead file is ready to review"
	case counts.Ready > 1:
		subject = fmt.Sprintf("%d SpaceRead files are ready to review", counts.Ready)
	}

	warning := ""
	if counts.ScanStalled {
		warning = "No file has been scanned in the last 3 days, so new uploads can't be approved. Check the spaceread-coursescan job on Google Cloud."
	}

	var html bytes.Buffer
	if err := page.Execute(&html, map[string]any{
		"Lines": lines, "Warning": warning, "ReviewURL": reviewURL, "QueueURL": queueURL,
	}); err != nil {
		return Email{}, err
	}
	text := "SpaceRead course files\n\n"
	if warning != "" {
		text += warning + "\n\n"
	}
	for _, line := range lines {
		text += "- " + line + "\n"
	}
	text += "\nReview files: " + reviewURL + "\nFull queue: " + queueURL + "\n"
	return Email{Subject: subject, HTML: strings.TrimSpace(html.String()), Text: text}, nil
}

var page = template.Must(template.New("digest").Parse(`
<!doctype html>
<html lang="en">
<body style="margin:0;padding:24px;background:#f7f9f9;font-family:Arial,sans-serif;color:#16232b">
<div style="max-width:480px;margin:0 auto;padding:24px;background:#ffffff;border:1px solid #e0e0e0;border-radius:8px">
<h1 style="margin:0 0 16px;font-size:20px">SpaceRead course files</h1>
{{if .Warning}}<p style="margin:0 0 16px;font-size:15px;line-height:1.5;color:#a61b1b"><strong>{{.Warning}}</strong></p>{{end}}
<ul style="margin:0 0 24px;padding-left:20px;font-size:15px;line-height:1.8">
{{range .Lines}}<li>{{.}}</li>
{{end}}</ul>
<p style="margin:0 0 16px"><a href="{{.ReviewURL}}" style="display:inline-block;padding:12px 20px;background:#0478b3;border-radius:6px;color:#ffffff;font-size:15px;font-weight:bold;text-decoration:none">Review files</a></p>
<p style="margin:0;font-size:13px"><a href="{{.QueueURL}}" style="color:#0478b3">Open the full queue</a></p>
</div>
</body>
</html>`))
