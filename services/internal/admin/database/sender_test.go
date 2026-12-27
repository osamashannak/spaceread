package database

import (
	"context"
	"testing"

	v1 "github.com/osamashannak/uaeu-space/services/internal/api/v1"
)

func TestSendersShowTheirOwnAddressOrTheFirstVisit(t *testing.T) {
	ctx := context.Background()
	db := testDB(t)
	admin := New(db)
	exec := testProfessors(t, db)
	clean := func() {
		exec(`DELETE FROM professor.review_reply WHERE id IN (980031, 980032)`)
		exec(`DELETE FROM professor.review_rating WHERE review_id = 980001`)
		exec(`DELETE FROM professor.professor_request WHERE id IN (980041, 980042)`)
		exec(`DELETE FROM course.file WHERE course_tag = 'SENDER1'`)
		exec(`DELETE FROM course.course WHERE tag = 'SENDER1'`)
	}
	clean()
	t.Cleanup(clean)

	const own = "'203.0.113.5', 'Own browser', true"
	exec(`UPDATE account.session SET user_agent = 'First browser' WHERE id = 980000`)
	exec(`UPDATE professor.review SET ip_address = '203.0.113.4' WHERE id = 980001`) // from before the fix
	exec(`INSERT INTO professor.review_attachment (id, mime_type, size, width, height, visible, blob_name, ip_address, user_agent, ip_checked)
		VALUES (980021, 'image/png', 1, 1, 1, true, 'x.png', ` + own + `)`)
	exec(`UPDATE professor.review SET attachment = 980021 WHERE id = 980001`)
	exec(`INSERT INTO professor.review_reply (id, content, review_id, session_id, op, visible, ip_address, user_agent, ip_checked)
		VALUES (980031, 'Old', 980001, 980000, false, true, NULL, NULL, false), (980032, 'New', 980001, 980000, false, true, ` + own + `)`)
	exec(`INSERT INTO professor.review_rating (value, review_id, session_id, ip_address, user_agent, ip_checked) VALUES (true, 980001, 980000, ` + own + `)`)
	exec(`INSERT INTO professor.review_report (id, review_id, reason, session_id, ip_address, user_agent, ip_checked) VALUES (980011, 980001, 'spam', 980000, ` + own + `)`)
	exec(`INSERT INTO professor.professor_request (id, professor_name, university, session_id, ip_address, user_agent, ip_checked)
		VALUES (980041, 'Old', 'U', 980000, NULL, NULL, false), (980042, 'New', 'U', 980000, ` + own + `)`)
	exec(`INSERT INTO course.course (tag, name) VALUES ('SENDER1', 'Sender')`)
	exec(`INSERT INTO course.file (id, blob_name, name, type, size, course_tag, session_id, ip_address, user_agent, ip_checked)
		VALUES (980051, 'f', 'f.pdf', 'application/pdf', 1, 'SENDER1', 980000, ` + own + `), (980052, 'g', 'g.pdf', 'application/pdf', 1, 'SENDER1', NULL, NULL, NULL, false)`)
	exec(`INSERT INTO course.file_report (file_id, reason, session_id, ip_address, user_agent, ip_checked) VALUES (980051, 'other', 980000, ` + own + `)`)

	check := func(what string, sender v1.AdminSender, address, from string, checked bool, browser, browserFrom string) {
		t.Helper()
		text := func(value *string) string {
			if value == nil {
				return ""
			}
			return *value
		}
		got := [...]any{text(sender.IPAddress), text(sender.IPFrom), sender.IPChecked, text(sender.UserAgent), text(sender.UserAgentFrom)}
		if want := [...]any{address, from, checked, browser, browserFrom}; got != want {
			t.Errorf("%s: got %v, want %v", what, got, want)
		}
	}
	isOwn := func(what string, sender v1.AdminSender) {
		t.Helper()
		check(what, sender, "203.0.113.5/32", "submission", true, "Own browser", "submission")
	}
	isFirstVisit := func(what string, sender v1.AdminSender) {
		t.Helper()
		check(what, sender, "192.0.2.1/32", "first_visit", false, "First browser", "first_visit")
	}

	review, err := admin.GetReview(ctx, 980001)
	if err != nil {
		t.Fatal(err)
	}
	check("old review", review.AdminSender, "203.0.113.4/32", "submission", false, "First browser", "first_visit")
	isOwn("photo", review.Attachment.AdminSender)
	isOwn("vote", review.Ratings[0].AdminSender)
	isOwn("report", review.Reports[0].AdminSender)
	isFirstVisit("old reply on the review", review.Replies[0].AdminSender)
	isOwn("reply on the review", review.Replies[1].AdminSender)
	for id, is := range map[int64]func(string, v1.AdminSender){980031: isFirstVisit, 980032: isOwn} {
		reply, err := admin.getReviewReply(ctx, id)
		if err != nil {
			t.Fatal(err)
		}
		is("reply", reply.AdminSender)
	}
	requests, err := admin.loadProfessorRequests(ctx, []int64{980041, 980042}, false, nil)
	if err != nil || len(requests) != 2 {
		t.Fatalf("requests: %v, %v", requests, err)
	}
	isFirstVisit("old request", requests[0].AdminSender)
	isOwn("request", requests[1].AdminSender)
	files, err := admin.loadCourseFiles(ctx, []int64{980051, 980052})
	if err != nil || len(files) != 2 {
		t.Fatalf("files: %v, %v", files, err)
	}
	isOwn("file", files[0].AdminSender)
	isOwn("file report", files[0].OpenReports[0].AdminSender)
	check("file without a visitor", files[1].AdminSender, "", "", false, "", "")

	// Things with an address of their own are listed under it, and not under the first visit's.
	count := func(address string) [7]int {
		t.Helper()
		detail, err := admin.GetIPDetail(ctx, address)
		if err != nil || detail == nil {
			t.Fatalf("%s: %v, %v", address, detail, err)
		}
		a := detail.Activity
		return [7]int{len(a.Reviews), len(a.Replies), len(a.Reports), len(a.Ratings), len(a.ProfessorRequests), len(a.CourseFiles), len(a.Attachments)}
	}
	if got, want := count("203.0.113.5"), [7]int{0, 1, 1, 1, 1, 1, 1}; got != want {
		t.Errorf("own address: got %v, want %v", got, want)
	}
	if got, want := count("192.0.2.1"), [7]int{1, 1, 0, 0, 1, 0, 0}; got != want {
		t.Errorf("first visit: got %v, want %v", got, want)
	}
	if detail, err := admin.GetIPDetail(ctx, "203.0.113.250"); err != nil || detail != nil {
		t.Errorf("unknown address: %v, %v", detail, err)
	}
}
