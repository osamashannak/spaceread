package v1

import "time"

// AdminQueueCounts are the numbers beside each queue in the sidebar. They count
// decisions that can be made now, so a file still waiting for its malware scan is
// left out, and requests for the same professor count once.
type AdminQueueCounts struct {
	// ReportedReviews have an open report and were not already hidden by an admin.
	ReportedReviews int64 `json:"reported_reviews"`
	// ReportedReplies have an open report and are still public.
	ReportedReplies int64 `json:"reported_replies"`
	// HeldReviews were hidden automatically when they were posted, or published
	// unchecked because the check failed.
	HeldReviews       int64 `json:"held_reviews"`
	CourseFiles       int64 `json:"course_files"`
	ProfessorRequests int64 `json:"professor_requests"`
}

type AdminOverviewResponse struct {
	Queues    AdminQueueCounts        `json:"queues"`
	Oldest    AdminOverviewOldest     `json:"oldest"`
	LastWeek  AdminOverviewActivity   `json:"last_week"`
	WeekPrior AdminOverviewActivity   `json:"week_prior"`
	Files     AdminOverviewFiles      `json:"files"`
	Schedules []AdminOverviewSchedule `json:"schedules"`
}

// AdminOverviewOldest is how long the first item in each queue has waited.
type AdminOverviewOldest struct {
	ReportedReviews   *time.Time `json:"reported_reviews,omitempty"`
	ReportedReplies   *time.Time `json:"reported_replies,omitempty"`
	HeldReviews       *time.Time `json:"held_reviews,omitempty"`
	CourseFiles       *time.Time `json:"course_files,omitempty"`
	ProfessorRequests *time.Time `json:"professor_requests,omitempty"`
}

type AdminOverviewActivity struct {
	Reviews           int64 `json:"reviews"`
	Replies           int64 `json:"replies"`
	Reports           int64 `json:"reports"`
	CourseFiles       int64 `json:"course_files"`
	ProfessorRequests int64 `json:"professor_requests"`
}

type AdminOverviewFiles struct {
	WaitingForScan int64      `json:"waiting_for_scan"`
	LastScanAt     *time.Time `json:"last_scan_at,omitempty"`
	// Blocked files failed the scan or could not be scanned, and need a decision.
	Blocked int64 `json:"blocked"`
	// PublicBlocked are the ones students can still download.
	PublicBlocked  int64 `json:"public_blocked"`
	FailedPreviews int64 `json:"failed_previews"`
}

type AdminOverviewSchedule struct {
	Term     string    `json:"term"`
	SyncedAt time.Time `json:"synced_at"`
}

// AdminActivityEntry is one decision. A decision that changed several things at
// once, such as identical copies of a file, is one entry with a count.
type AdminActivityEntry struct {
	ID          int64                 `json:"id,string"`
	CreatedAt   time.Time             `json:"created_at"`
	Actor       *string               `json:"actor,omitempty"`
	TargetType  string                `json:"target_type"`
	Action      string                `json:"action"`
	ReasonCode  *string               `json:"reason_code,omitempty"`
	ReasonLabel *string               `json:"reason_label,omitempty"`
	Note        *string               `json:"note,omitempty"`
	Count       int64                 `json:"count"`
	ReportCount int64                 `json:"report_count"`
	Targets     []AdminActivityTarget `json:"targets"`
}

type AdminActivityTarget struct {
	ID string `json:"id"`
	// Title is empty when the target no longer exists.
	Title string `json:"title"`
	Text  string `json:"text,omitempty"`
}

type AdminActivityResponse struct {
	Entries []AdminActivityEntry `json:"entries"`
	HasMore bool                 `json:"has_more"`
}

type AdminReviewReplyListResponse struct {
	Replies []AdminReviewReplySummary `json:"replies"`
	HasMore bool                      `json:"has_more"`
}

type AdminReviewAttachmentListResponse struct {
	Attachments []AdminReviewAttachmentSummary `json:"attachments"`
	HasMore     bool                           `json:"has_more"`
}

type AdminSearchResult struct {
	// Kind is professor, course, course_file, professor_request, review, reply,
	// session, user or ip.
	Kind     string `json:"kind"`
	ID       string `json:"id"`
	Title    string `json:"title"`
	Subtitle string `json:"subtitle"`
	Hidden   bool   `json:"hidden"`
}

type AdminSearchResponse struct {
	Results []AdminSearchResult `json:"results"`
}
