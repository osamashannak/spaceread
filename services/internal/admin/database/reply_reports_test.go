package database

import (
	"context"
	"errors"
	"testing"
	"time"
)

func TestReplyReports(t *testing.T) {
	ctx := context.Background()
	db := testDB(t)
	admin := New(db)
	exec := testProfessors(t, db)
	clean := func() {
		exec(`DELETE FROM moderation.action_log WHERE target_id IN ('980031', '980032')`)
		exec(`DELETE FROM professor.review_reply WHERE id IN (980031, 980032)`)
		exec(`DELETE FROM account.session WHERE id = 980009`)
	}
	clean()
	t.Cleanup(clean)
	before, err := admin.GetQueueCounts(ctx)
	if err != nil {
		t.Fatal(err)
	}

	exec(`INSERT INTO account.session (id, ip_address) VALUES (980009, '192.0.2.9')`)
	exec(`INSERT INTO professor.review_reply (id, content, review_id, session_id, op, visible, created_at) VALUES
		(980031, 'Reported', 980001, 980000, false, true, '2100-01-01'), (980032, 'Fine', 980001, 980000, false, true, '2100-01-02')`)
	exec(`INSERT INTO professor.reply_report (id, reply_id, reason, session_id, resolved_at) VALUES
		(980071, 980031, 'Privacy concern', 980000, NULL), (980072, 980031, 'Spam or off-topic', 980009, NULL),
		(980073, 980031, 'Spam or off-topic', 980009, '2026-01-02T03:04:05.678901Z')`)

	// expect checks the reply, and that the queue and the list of reported replies agree with it.
	expect := func(what string, visible bool, openReports int, waiting bool) {
		t.Helper()
		detail, err := admin.GetReviewReplyDetail(ctx, 980031)
		if err != nil {
			t.Fatal(err)
		}
		open := 0
		for _, report := range detail.Reports {
			if !report.Resolved {
				open++
			}
		}
		if detail.Reply.Visible != visible || detail.Reply.OpenReportCount != openReports || open != openReports || len(detail.Reports) != 3 {
			t.Errorf("%s: got visible=%v, %d open, reports %+v", what, detail.Reply.Visible, detail.Reply.OpenReportCount, detail.Reports)
		}
		listed, _, err := admin.ListReviewReplies(ctx, FeedOptions{Limit: 50, Reported: true, Search: "Reported"})
		if err != nil {
			t.Fatal(err)
		}
		counts, err := admin.GetQueueCounts(ctx)
		if err != nil {
			t.Fatal(err)
		}
		want := 0
		if waiting {
			want = 1
		}
		if len(listed) != want || int(counts.ReportedReplies-before.ReportedReplies) != want || counts.ReportedReviews != before.ReportedReviews {
			t.Errorf("%s: got %d listed, queue %+v, before %+v", what, len(listed), counts, before)
		}
	}
	undo := func() {
		t.Helper()
		if _, err := admin.ReopenReviewReply(ctx, 980031, nil); err != nil {
			t.Fatal(err)
		}
	}

	expect("reported", true, 2, true)
	if _, err := admin.ReopenReviewReply(ctx, 980031, nil); !errors.Is(err, ErrNothingToUndo) {
		t.Errorf("undo without a decision: got %v", err)
	}
	for _, visible := range []bool{false, true} {
		result, err := admin.SetReviewReplyVisibility(ctx, ReviewReplyVisibilityDecision{ReplyID: 980031, Visible: visible})
		if err != nil {
			t.Fatal(err)
		}
		if result.ResolvedReportCount != 2 || result.Reply.Visible != visible {
			t.Errorf("decision %v: got %+v", visible, result)
		}
		expect("decided", visible, 0, false)
		entries, _, err := admin.ListActivity(ctx, ListActivityOptions{Limit: 1, TargetTypes: []string{"review_reply"}})
		if err != nil || len(entries) != 1 || entries[0].Targets[0].ID != "980031" || entries[0].ReportCount != 2 {
			t.Errorf("activity: got %+v, %v", entries, err)
		}
		undo()
		expect("undone", true, 2, true)
	}
	if _, err := admin.MarkReviewReplyReviewed(ctx, ReviewReplyReviewDecision{ReplyID: 980031}); err != nil {
		t.Fatal(err)
	}
	expect("marked as reviewed", true, 0, false)
	undo()
	expect("undone again", true, 2, true)
	if _, err := admin.SaveReviewReplyNote(ctx, ReviewReplyNoteDecision{ReplyID: 980031}); err != nil {
		t.Fatal(err)
	}
	expect("only a note", true, 2, true)

	// Whoever sent them is listed with the report, and the reply's review can't be seen when it's hidden.
	detail, err := admin.GetIPDetail(ctx, "192.0.2.9")
	if err != nil || detail == nil {
		t.Fatal(detail, err)
	}
	if reports := detail.Activity.Reports; len(reports) != 2 || reports[0].ReplyID == nil || *reports[0].ReplyID != 980031 || reports[0].ReviewText != "Reported" {
		t.Errorf("sent reports: got %+v", reports)
	}
	exec(`UPDATE professor.review SET visible = false WHERE id = 980001`)
	expect("under a hidden review", true, 2, false)

	// Both kinds of reports are counted together.
	overview, err := admin.GetOverview(ctx, time.Now())
	if err != nil {
		t.Fatal(err)
	}
	earliest := time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)
	stats, err := admin.GetStats(ctx, ResolveStatsWindow(StatsRangeAll, StatsBucketMonth, time.Now(), &earliest))
	if err != nil {
		t.Fatal(err)
	}
	if overview.LastWeek.Reports < 3 || stats.Backlog.OpenReports < 2 || stats.Turnaround.ReportsHours == nil {
		t.Errorf("got %d reports last week, %d open, usual wait %v", overview.LastWeek.Reports, stats.Backlog.OpenReports, stats.Turnaround.ReportsHours)
	}
}
