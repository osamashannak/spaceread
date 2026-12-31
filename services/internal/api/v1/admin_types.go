package v1

import (
	"encoding/json"
	"time"
)

type AdminSessionResponse struct {
	User AdminSessionUser `json:"user"`
}

type AdminSessionUser struct {
	ID       int64   `json:"id,string"`
	Username *string `json:"username,omitempty"`
	Email    *string `json:"email,omitempty"`
	Role     string  `json:"role"`
}

type AdminReason struct {
	Code            string  `json:"code"`
	Label           string  `json:"label"`
	PolicyArea      string  `json:"policy_area"`
	PolicyReference *string `json:"policy_reference,omitempty"`
	Active          bool    `json:"active"`
	SortOrder       int16   `json:"sort_order"`
}

type AdminReasonsResponse struct {
	Reasons []AdminReason `json:"reasons"`
}

type AdminReasonResponse struct {
	Reason AdminReason `json:"reason"`
}

type AdminReasonCreateRequest struct {
	Label      *string `json:"label" required:"true"`
	PolicyArea *string `json:"policy_area" required:"true"`
}

type AdminReasonUpdateRequest struct {
	Code            *string `json:"code" required:"true"`
	Label           *string `json:"label" required:"true"`
	PolicyArea      *string `json:"policy_area" required:"true"`
	PolicyReference *string `json:"policy_reference"`
	Active          *bool   `json:"active" required:"true"`
	SortOrder       *int16  `json:"sort_order" required:"true"`
}

type AdminReviewListResponse struct {
	Reviews []AdminReview `json:"reviews"`
	Limit   int           `json:"limit"`
	Offset  int           `json:"offset"`
	Total   int64         `json:"total"`
}

type AdminSuspiciousReviewPairListResponse struct {
	Pairs  []AdminSuspiciousReviewPair `json:"pairs"`
	Limit  int                         `json:"limit"`
	Offset int                         `json:"offset"`
}

type AdminSuspiciousReviewRatingPairListResponse struct {
	Pairs  []AdminSuspiciousReviewRatingPair `json:"pairs"`
	Limit  int                               `json:"limit"`
	Offset int                               `json:"offset"`
}

type AdminReviewRatingRef struct {
	ReviewID  *int64 `json:"review_id,string" required:"true"`
	SessionID *int64 `json:"session_id,string" required:"true"`
}

type AdminReviewRatingDeleteRequest struct {
	Ratings []AdminReviewRatingRef `json:"ratings"`
	Note    *string                `json:"note"`
}

type AdminReviewRatingDeleteResponse struct {
	Success           bool     `json:"success"`
	RequestedCount    int      `json:"requested_count"`
	DeletedCount      int64    `json:"deleted_count"`
	AffectedReviewIDs []string `json:"affected_review_ids"`
}

type AdminCourseFileListResponse struct {
	Files  []AdminCourseFileSummary `json:"files"`
	Limit  int                      `json:"limit"`
	Offset int                      `json:"offset"`
}

type AdminProfessorRequestListResponse struct {
	Requests             []AdminProfessorRequest              `json:"requests"`
	Limit                int                                  `json:"limit"`
	Offset               int                                  `json:"offset"`
	Total                int64                                `json:"total"`
	GroupTotal           int64                                `json:"group_total"`
	StatusCounts         AdminProfessorRequestStatusCounts    `json:"status_counts"`
	StatusGroupCounts    AdminProfessorRequestStatusCounts    `json:"status_group_counts"`
	DuplicateCounts      AdminProfessorRequestDuplicateCounts `json:"duplicate_counts"`
	DuplicateGroupCounts AdminProfessorRequestDuplicateCounts `json:"duplicate_group_counts"`
}

type AdminProfessorRequestResponse struct {
	Request AdminProfessorRequest `json:"request"`
}

type AdminProfessorRequestDecisionResponse struct {
	Success bool                  `json:"success"`
	Request AdminProfessorRequest `json:"request"`
	Action  string                `json:"action"`
}

type AdminProfessorRequestGroupDecisionResponse struct {
	Success       bool                  `json:"success"`
	Request       AdminProfessorRequest `json:"request"`
	Action        string                `json:"action"`
	AffectedCount int                   `json:"affected_count"`
}

type AdminProfessorRequestStatusCounts struct {
	Pending   int64 `json:"pending"`
	Approved  int64 `json:"approved"`
	Rejected  int64 `json:"rejected"`
	Dismissed int64 `json:"dismissed"`
	All       int64 `json:"all"`
}

type AdminProfessorRequestDuplicateCounts struct {
	All       int64 `json:"all"`
	Likely    int64 `json:"likely"`
	NotLikely int64 `json:"not_likely"`
}

type AdminReviewResponse struct {
	Review AdminReview `json:"review"`
}

type AdminCourseFileResponse struct {
	File AdminCourseFileSummary `json:"file"`
}

type AdminSuspiciousReviewPair struct {
	Review1             AdminReview `json:"review_1"`
	Review2             AdminReview `json:"review_2"`
	SuspicionScore      int         `json:"suspicion_score"`
	ContentSimilarity   float64     `json:"content_similarity"`
	CreatedDeltaSeconds int64       `json:"created_delta_seconds"`
	SameIP              bool        `json:"same_ip"`
	SameUaeuIP          bool        `json:"same_uaeu_ip"`
	SameSession         bool        `json:"same_session"`
	SameUser            bool        `json:"same_user"`
	SameUserAgent       bool        `json:"same_user_agent"`
	SameThumbmark       bool        `json:"same_thumbmark"`
	SameCreep           bool        `json:"same_creep"`
	SimilarContent      bool        `json:"similar_content"`
	SameLanguage        bool        `json:"same_language"`
	SameScore           bool        `json:"same_score"`
	SameRecommendation  bool        `json:"same_recommendation"`
	CloseTiming         bool        `json:"close_timing"`
}

type AdminSuspiciousReviewRatingPair struct {
	Review              AdminSuspiciousReviewRatingReview `json:"review"`
	Rating1             AdminReviewRating                 `json:"rating_1"`
	Rating2             AdminReviewRating                 `json:"rating_2"`
	SuspicionScore      int                               `json:"suspicion_score"`
	CreatedDeltaSeconds int64                             `json:"created_delta_seconds"`
	SameIP              bool                              `json:"same_ip"`
	SameUserAgent       bool                              `json:"same_user_agent"`
	SameThumbmark       bool                              `json:"same_thumbmark"`
	SameCreep           bool                              `json:"same_creep"`
	SameValue           bool                              `json:"same_value"`
	CloseTiming         bool                              `json:"close_timing"`
}

type AdminSuspiciousReviewRatingReview struct {
	ID             int64     `json:"id,string"`
	ProfessorEmail string    `json:"professor_email"`
	ProfessorName  string    `json:"professor_name"`
	Text           string    `json:"text"`
	Score          int       `json:"score"`
	Positive       bool      `json:"positive"`
	CreatedAt      time.Time `json:"created_at"`
	Visible        bool      `json:"visible"`
	LikeCount      int       `json:"like_count"`
	DislikeCount   int       `json:"dislike_count"`
}

type AdminReview struct {
	SortIndex            int64                   `json:"sort_index,string"`
	ID                   int64                   `json:"id,string"`
	ProfessorEmail       string                  `json:"professor_email"`
	ProfessorName        string                  `json:"professor_name"`
	ProfessorCollege     *string                 `json:"professor_college,omitempty"`
	ProfessorUniversity  *string                 `json:"professor_university,omitempty"`
	Score                int                     `json:"score"`
	Positive             bool                    `json:"positive"`
	Text                 string                  `json:"text"`
	CreatedAt            time.Time               `json:"created_at"`
	Language             string                  `json:"language"`
	LikeCount            int                     `json:"like_count"`
	DislikeCount         int                     `json:"dislike_count"`
	ReplyCount           int64                   `json:"reply_count"`
	GradeReceived        *string                 `json:"grade_received,omitempty"`
	CourseTaken          *string                 `json:"course_taken,omitempty"`
	Attachment           *AdminReviewAttachment  `json:"attachment,omitempty"`
	Gif                  *string                 `json:"gif,omitempty"`
	Visible              bool                    `json:"visible"`
	Reviewed             bool                    `json:"reviewed"`
	Unchecked            bool                    `json:"unchecked"`
	ReviewedAt           *time.Time              `json:"reviewed_at,omitempty"`
	ReviewerUserID       *int64                  `json:"reviewer_user_id,string,omitempty"`
	DeletedAt            *time.Time              `json:"deleted_at,omitempty"`
	UaeuOrigin           bool                    `json:"uaeu_origin"`
	StudentVerified      bool                    `json:"student_verified"`
	SessionID            *int64                  `json:"session_id,string,omitempty"`
	UserID               *int64                  `json:"user_id,string,omitempty"`
	BrowserFingerprint   *json.RawMessage        `json:"browser_fingerprint,omitempty"`
	ThumbmarkFingerprint *string                 `json:"thumbmark_fingerprint,omitempty"`
	CreepFingerprint     *string                 `json:"creep_fingerprint,omitempty"`
	ModerationReasonCode *string                 `json:"moderation_reason_code,omitempty"`
	ModerationNote       *string                 `json:"moderation_note,omitempty"`
	Pinned               bool                    `json:"pinned"`
	Reports              []AdminReviewReport     `json:"reports"`
	Replies              []AdminReviewReply      `json:"replies"`
	Ratings              []AdminReviewRating     `json:"ratings"`
	ActionHistory        []AdminModerationAction `json:"action_history"`
	AdminSender
}

// AdminSender is where a submission came from. Older ones have no address or browser of their own, so
// those of the visitor's first visit are used. Someone else may have been using the browser then.
type AdminSender struct {
	IPAddress *string `json:"ip_address,omitempty"`
	// IPFrom is "submission" or "first_visit".
	IPFrom *string `json:"ip_from,omitempty"`
	// IPChecked is false when the address was saved while the sender could still choose it.
	IPChecked bool    `json:"ip_checked"`
	UserAgent *string `json:"user_agent,omitempty"`
	// UserAgentFrom is "submission" or "first_visit".
	UserAgentFrom *string `json:"user_agent_from,omitempty"`
}

type AdminReviewAttachment struct {
	ID                   int64      `json:"id,string"`
	MimeType             string     `json:"mime_type"`
	Size                 int        `json:"size"`
	Width                int        `json:"width"`
	Height               int        `json:"height"`
	Visible              bool       `json:"visible"`
	Reviewed             bool       `json:"reviewed"`
	ReviewedAt           *time.Time `json:"reviewed_at,omitempty"`
	ReviewerUserID       *int64     `json:"reviewer_user_id,string,omitempty"`
	ModerationReasonCode *string    `json:"moderation_reason_code,omitempty"`
	ModerationNote       *string    `json:"moderation_note,omitempty"`
	CreatedAt            time.Time  `json:"created_at"`
	URL                  string     `json:"url"`
	BlobName             string     `json:"blob_name"`
	AdminSender
}

type AdminReviewReport struct {
	ID                   int64      `json:"id,string"`
	ReviewID             int64      `json:"review_id,string"`
	Reason               string     `json:"reason"`
	SessionID            int64      `json:"session_id,string"`
	UserID               *int64     `json:"user_id,string,omitempty"`
	CreatedAt            time.Time  `json:"created_at"`
	Resolved             bool       `json:"resolved"`
	ResolvedAt           *time.Time `json:"resolved_at,omitempty"`
	ResolverUserID       *int64     `json:"resolver_user_id,string,omitempty"`
	ResolutionAction     *string    `json:"resolution_action,omitempty"`
	ResolutionReasonCode *string    `json:"resolution_reason_code,omitempty"`
	ResolutionNote       *string    `json:"resolution_note,omitempty"`
	AdminSender
}

// AdminReplyReport is closed by any decision on the reply.
type AdminReplyReport struct {
	ID         int64      `json:"id,string"`
	ReplyID    int64      `json:"reply_id,string"`
	Reason     string     `json:"reason"`
	SessionID  *int64     `json:"session_id,string,omitempty"`
	UserID     *int64     `json:"user_id,string,omitempty"`
	CreatedAt  time.Time  `json:"created_at"`
	Resolved   bool       `json:"resolved"`
	ResolvedAt *time.Time `json:"resolved_at,omitempty"`
	AdminSender
}

type AdminReviewReply struct {
	ID                   int64      `json:"id,string"`
	ReviewID             int64      `json:"review_id,string"`
	Text                 string     `json:"text"`
	Gif                  *string    `json:"gif,omitempty"`
	Visible              bool       `json:"visible"`
	Reviewed             bool       `json:"reviewed"`
	ReviewedAt           *time.Time `json:"reviewed_at,omitempty"`
	ReviewerUserID       *int64     `json:"reviewer_user_id,string,omitempty"`
	ModerationReasonCode *string    `json:"moderation_reason_code,omitempty"`
	ModerationNote       *string    `json:"moderation_note,omitempty"`
	DeletedAt            *time.Time `json:"deleted_at,omitempty"`
	CreatedAt            time.Time  `json:"created_at"`
	Author               *string    `json:"author,omitempty"`
	Mention              *string    `json:"mention,omitempty"`
	Op                   bool       `json:"op"`
	LikeCount            int16      `json:"like_count"`
	SessionID            int64      `json:"session_id,string"`
	UserID               *int64     `json:"user_id,string,omitempty"`
	OpenReportCount      int        `json:"open_report_count"`
	AdminSender
}

type AdminReviewRating struct {
	ReviewID             int64     `json:"review_id,string"`
	Value                string    `json:"value"`
	SessionID            int64     `json:"session_id,string"`
	UserID               *int64    `json:"user_id,string,omitempty"`
	ThumbmarkFingerprint *string   `json:"thumbmark_fingerprint,omitempty"`
	CreepFingerprint     *string   `json:"creep_fingerprint,omitempty"`
	CreatedAt            time.Time `json:"created_at"`
	AdminSender
}

type AdminModerationAction struct {
	ID            int64            `json:"id,string"`
	ActorUserID   *int64           `json:"actor_user_id,string,omitempty"`
	TargetType    string           `json:"target_type"`
	TargetID      string           `json:"target_id"`
	Action        string           `json:"action"`
	ReasonCode    *string          `json:"reason_code,omitempty"`
	Note          *string          `json:"note,omitempty"`
	PreviousState *json.RawMessage `json:"previous_state,omitempty"`
	NextState     *json.RawMessage `json:"next_state,omitempty"`
	CreatedAt     time.Time        `json:"created_at"`
}

type AdminReviewVisibilityRequest struct {
	Visible        *bool   `json:"visible" required:"true"`
	ReasonCode     *string `json:"reason_code"`
	Note           *string `json:"note"`
	ResolveReports *bool   `json:"resolve_reports"`
}

type AdminReviewPairVisibilityRequest struct {
	Review1ID      *int64  `json:"review_1_id,string" required:"true"`
	Review2ID      *int64  `json:"review_2_id,string" required:"true"`
	KeepReviewID   *int64  `json:"keep_review_id,string"`
	HideAll        *bool   `json:"hide_all"`
	Note           *string `json:"note"`
	ResolveReports *bool   `json:"resolve_reports"`
}

type AdminReviewPairRef struct {
	Review1ID *int64 `json:"review_1_id,string" required:"true"`
	Review2ID *int64 `json:"review_2_id,string" required:"true"`
}

type AdminReviewKeepRef struct {
	ReviewID *int64 `json:"review_id,string" required:"true"`
}

type AdminReviewPairBulkVisibilityRequest struct {
	Pairs          []AdminReviewPairRef `json:"pairs" required:"true"`
	KeepReviews    []AdminReviewKeepRef `json:"keep_reviews"`
	HideAll        *bool                `json:"hide_all"`
	Note           *string              `json:"note"`
	ResolveReports *bool                `json:"resolve_reports"`
}

type AdminAttachmentVisibilityRequest struct {
	Visible    *bool   `json:"visible" required:"true"`
	ReasonCode *string `json:"reason_code"`
	Note       *string `json:"note"`
}

type AdminReviewPinRequest struct {
	Pinned *bool `json:"pinned" required:"true"`
}

type AdminReviewNoteRequest struct {
	Note *string `json:"note" required:"true"`
}

type AdminReviewReplyVisibilityRequest struct {
	Visible    *bool   `json:"visible" required:"true"`
	ReasonCode *string `json:"reason_code"`
	Note       *string `json:"note"`
}

type AdminReviewReplyReviewRequest struct {
	ReasonCode *string `json:"reason_code"`
	Note       *string `json:"note"`
}

type AdminReviewReplyNoteRequest struct {
	Note *string `json:"note" required:"true"`
}

type AdminCourseFileVisibilityRequest struct {
	Visible       *bool   `json:"visible" required:"true"`
	ReasonCode    *string `json:"reason_code"`
	Note          *string `json:"note"`
	IncludeCopies bool    `json:"include_copies"`
}

type AdminCourseFileReopenRequest struct {
	Visible *bool `json:"visible" required:"true"`
}

type AdminCourseFileNoteRequest struct {
	Note *string `json:"note" required:"true"`
}

type AdminDecisionResponse struct {
	Success             bool        `json:"success"`
	Review              AdminReview `json:"review"`
	ResolvedReportCount int64       `json:"resolved_report_count"`
	Action              string      `json:"action"`
}

type AdminPairDecisionResponse struct {
	Success             bool        `json:"success"`
	Review1             AdminReview `json:"review_1"`
	Review2             AdminReview `json:"review_2"`
	ResolvedReportCount int64       `json:"resolved_report_count"`
	Action              string      `json:"action"`
}

type AdminReviewPairDecision struct {
	Review1 AdminReview `json:"review_1"`
	Review2 AdminReview `json:"review_2"`
	Action  string      `json:"action"`
}

type AdminBulkPairDecisionResponse struct {
	Success             bool                      `json:"success"`
	Pairs               []AdminReviewPairDecision `json:"pairs"`
	ResolvedReportCount int64                     `json:"resolved_report_count"`
	Action              string                    `json:"action"`
}

type AdminReplyDecisionResponse struct {
	Success bool             `json:"success"`
	Review  AdminReview      `json:"review"`
	Reply   AdminReviewReply `json:"reply"`
	Action  string           `json:"action"`
	// ResolvedReportCount is how many reports this decision closed.
	ResolvedReportCount int64 `json:"resolved_report_count"`
}

type AdminCourseFileDecisionResponse struct {
	Success bool                   `json:"success"`
	File    AdminCourseFileSummary `json:"file"`
	Action  string                 `json:"action"`
}

type AdminReviewReplyResponse struct {
	Reply         AdminReviewReply        `json:"reply"`
	ParentReview  AdminReview             `json:"parent_review"`
	Reports       []AdminReplyReport      `json:"reports"`
	Likes         []AdminReplyLike        `json:"likes"`
	ActionHistory []AdminModerationAction `json:"action_history"`
}

type AdminReplyLike struct {
	ReplyID   int64     `json:"reply_id,string"`
	SessionID int64     `json:"session_id,string"`
	UserID    *int64    `json:"user_id,string,omitempty"`
	IPAddress *string   `json:"ip_address,omitempty"`
	CreatedAt time.Time `json:"created_at"`
}

type AdminEntitySession struct {
	ID        int64      `json:"id,string"`
	UserID    *int64     `json:"user_id,string,omitempty"`
	UserAgent *string    `json:"user_agent,omitempty"`
	IPAddress string     `json:"ip_address"`
	IPChecked bool       `json:"ip_checked"`
	CreatedAt *time.Time `json:"created_at,omitempty"`
}

type AdminUserAccount struct {
	ID          int64      `json:"id,string"`
	Username    string     `json:"username"`
	Email       string     `json:"email"`
	Role        string     `json:"role"`
	Status      string     `json:"status"`
	CreatedAt   time.Time  `json:"created_at"`
	LastLoginAt *time.Time `json:"last_login_at,omitempty"`
}

type AdminUserIdentity struct {
	ID            int64     `json:"id,string"`
	Provider      string    `json:"provider"`
	Email         string    `json:"email"`
	EmailVerified bool      `json:"email_verified"`
	CreatedAt     time.Time `json:"created_at"`
}

type AdminLoginSession struct {
	ID         int64      `json:"id,string"`
	UserID     int64      `json:"user_id,string"`
	SessionID  int64      `json:"session_id,string"`
	CreatedAt  time.Time  `json:"created_at"`
	LastSeenAt *time.Time `json:"last_seen_at,omitempty"`
	ExpiresAt  time.Time  `json:"expires_at"`
	RevokedAt  *time.Time `json:"revoked_at,omitempty"`
	UserAgent  *string    `json:"user_agent,omitempty"`
	IPAddress  *string    `json:"ip_address,omitempty"`
}

type AdminEntityStats struct {
	HiddenContentCount   int        `json:"hidden_content_count"`
	OpenReportCount      int        `json:"open_report_count"`
	RecentActivityCount  int        `json:"recent_activity_count"`
	DistinctSessionCount int        `json:"distinct_session_count,omitempty"`
	DistinctUserCount    int        `json:"distinct_user_count,omitempty"`
	FirstSeen            *time.Time `json:"first_seen,omitempty"`
	LastSeen             *time.Time `json:"last_seen,omitempty"`
}

type AdminEntityActivity struct {
	Reviews           []AdminReviewSummary           `json:"reviews"`
	Replies           []AdminReviewReplySummary      `json:"replies"`
	Reports           []AdminReviewReportSummary     `json:"reports"`
	Ratings           []AdminReviewRatingSummary     `json:"ratings"`
	ReplyLikes        []AdminReplyLike               `json:"reply_likes"`
	ProfessorRequests []AdminProfessorRequestSummary `json:"professor_requests"`
	CourseFiles       []AdminCourseFileSummary       `json:"course_files"`
	Attachments       []AdminReviewAttachmentSummary `json:"attachments"`
	Actions           []AdminModerationAction        `json:"actions"`
}

type AdminReviewSummary struct {
	ID              int64      `json:"id,string"`
	ProfessorEmail  string     `json:"professor_email"`
	ProfessorName   string     `json:"professor_name"`
	Score           int        `json:"score"`
	Positive        bool       `json:"positive"`
	Text            string     `json:"text"`
	CreatedAt       time.Time  `json:"created_at"`
	Visible         bool       `json:"visible"`
	Reviewed        bool       `json:"reviewed"`
	DeletedAt       *time.Time `json:"deleted_at,omitempty"`
	LikeCount       int        `json:"like_count"`
	DislikeCount    int        `json:"dislike_count"`
	ReplyCount      int64      `json:"reply_count"`
	SessionID       *int64     `json:"session_id,string,omitempty"`
	UserID          *int64     `json:"user_id,string,omitempty"`
	IPAddress       *string    `json:"ip_address,omitempty"`
	OpenReportCount int        `json:"open_report_count"`
	MediaKind       *string    `json:"media_kind,omitempty"`
}

type AdminReviewReplySummary struct {
	ID             int64      `json:"id,string"`
	ReviewID       int64      `json:"review_id,string"`
	ProfessorEmail string     `json:"professor_email"`
	ProfessorName  string     `json:"professor_name"`
	Text           string     `json:"text"`
	CreatedAt      time.Time  `json:"created_at"`
	Visible        bool       `json:"visible"`
	Reviewed       bool       `json:"reviewed"`
	DeletedAt      *time.Time `json:"deleted_at,omitempty"`
	Author         *string    `json:"author,omitempty"`
	Mention        *string    `json:"mention,omitempty"`
	Op             bool       `json:"op"`
	LikeCount      int16      `json:"like_count"`
	SessionID      int64      `json:"session_id,string"`
	UserID         *int64     `json:"user_id,string,omitempty"`
	IPAddress      *string    `json:"ip_address,omitempty"`
	Gif            *string    `json:"gif,omitempty"`
	// ReviewText is the start of the review this replies to.
	ReviewText      string `json:"review_text"`
	OpenReportCount int    `json:"open_report_count"`
}

// AdminReviewReportSummary is a report on a review, or on a reply when it has a ReplyID.
type AdminReviewReportSummary struct {
	ID            int64      `json:"id,string"`
	ReviewID      int64      `json:"review_id,string"`
	ReplyID       *int64     `json:"reply_id,string,omitempty"`
	Reason        string     `json:"reason"`
	SessionID     *int64     `json:"session_id,string,omitempty"`
	UserID        *int64     `json:"user_id,string,omitempty"`
	CreatedAt     time.Time  `json:"created_at"`
	Resolved      bool       `json:"resolved"`
	ResolvedAt    *time.Time `json:"resolved_at,omitempty"`
	ReviewText    string     `json:"review_text"`
	ProfessorName string     `json:"professor_name"`
}

type AdminReviewRatingSummary struct {
	ReviewID      int64     `json:"review_id,string"`
	ProfessorName string    `json:"professor_name"`
	Value         string    `json:"value"`
	SessionID     int64     `json:"session_id,string"`
	UserID        *int64    `json:"user_id,string,omitempty"`
	IPAddress     string    `json:"ip_address"`
	CreatedAt     time.Time `json:"created_at"`
}

type AdminReviewAttachmentSummary struct {
	ID        int64     `json:"id,string"`
	ReviewID  *int64    `json:"review_id,string,omitempty"`
	MimeType  string    `json:"mime_type"`
	Size      int       `json:"size"`
	Width     int       `json:"width"`
	Height    int       `json:"height"`
	Visible   bool      `json:"visible"`
	Reviewed  bool      `json:"reviewed"`
	BlobName  string    `json:"blob_name"`
	CreatedAt time.Time `json:"created_at"`
	URL       string    `json:"url"`
	// Set when the photo is attached to a review.
	ProfessorName *string `json:"professor_name,omitempty"`
	ReviewText    *string `json:"review_text,omitempty"`
	ReviewDeleted bool    `json:"review_deleted"`
	ReviewHidden  bool    `json:"review_hidden"`
	AdminSender
}

type AdminReviewAttachmentsDeleteRequest struct {
	IDs []string `json:"ids"`
}

type AdminReviewAttachmentsDeleteResponse struct {
	DeletedIDs []string `json:"deleted_ids"`
	// InUseIDs are photos shown on a review, which have to be hidden first.
	InUseIDs []string `json:"in_use_ids"`
	// FailedIDs are photos whose stored file couldn't be deleted. They are kept.
	FailedIDs []string `json:"failed_ids"`
}

type AdminProfessorRequestSummary struct {
	ID                     int64      `json:"id,string"`
	ProfessorName          string     `json:"professor_name"`
	ProfessorEmail         *string    `json:"professor_email,omitempty"`
	University             string     `json:"university"`
	College                *string    `json:"college,omitempty"`
	Status                 string     `json:"status"`
	SessionID              int64      `json:"session_id,string"`
	UserID                 *int64     `json:"user_id,string,omitempty"`
	CreatedAt              time.Time  `json:"created_at"`
	ReviewedAt             *time.Time `json:"reviewed_at,omitempty"`
	ReviewerUserID         *int64     `json:"reviewer_user_id,string,omitempty"`
	ModerationReasonCode   *string    `json:"moderation_reason_code,omitempty"`
	ModerationNote         *string    `json:"moderation_note,omitempty"`
	ResolvedProfessorEmail *string    `json:"resolved_professor_email,omitempty"`
	AdminSender
}

type AdminProfessorRequest struct {
	AdminProfessorRequestSummary
	RelatedGroupID             int64                 `json:"related_group_id,string"`
	RelatedRequestCount        int                   `json:"related_request_count"`
	RelatedPendingRequestCount int                   `json:"related_pending_request_count"`
	LikelyDuplicate            bool                  `json:"likely_duplicate"`
	Matches                    []AdminProfessorMatch `json:"matches"`
	// Check is missing until the daily check has seen the request.
	Check         *AdminProfessorRequestCheck `json:"check,omitempty"`
	ActionHistory []AdminModerationAction     `json:"action_history,omitempty"`
}

// AdminProfessorRequestCheck is what the universities' own staff lists say about a request. The
// professor's details are empty when they weren't found.
type AdminProfessorRequestCheck struct {
	Note       string `json:"note"`
	Name       string `json:"name"`
	Email      string `json:"email"`
	University string `json:"university"`
	College    string `json:"college"`
	URL        string `json:"url"`
}

type AdminProfessorMatch struct {
	Email          string  `json:"email"`
	Name           string  `json:"name"`
	University     string  `json:"university"`
	College        string  `json:"college"`
	Visible        bool    `json:"visible"`
	MatchType      string  `json:"match_type"`
	NameSimilarity float64 `json:"name_similarity"`
}

type AdminProfessorRequestDecisionRequest struct {
	Decision               *string `json:"decision" required:"true"`
	ProfessorName          *string `json:"professor_name"`
	ProfessorEmail         *string `json:"professor_email"`
	University             *string `json:"university"`
	College                *string `json:"college"`
	ResolvedProfessorEmail *string `json:"resolved_professor_email"`
	ReasonCode             *string `json:"reason_code"`
	Note                   *string `json:"note"`
}

type AdminCourseFileSummary struct {
	ID                   int64                   `json:"id,string"`
	Name                 string                  `json:"name"`
	Type                 string                  `json:"type"`
	Size                 int                     `json:"size"`
	Visible              bool                    `json:"visible"`
	Reviewed             bool                    `json:"reviewed"`
	CourseTag            string                  `json:"course_tag"`
	CourseName           string                  `json:"course_name"`
	DownloadCount        int                     `json:"download_count"`
	CreatedAt            time.Time               `json:"created_at"`
	UserID               *int64                  `json:"user_id,string,omitempty"`
	SessionID            *int64                  `json:"session_id,string,omitempty"`
	ReviewedAt           *time.Time              `json:"reviewed_at,omitempty"`
	ReviewerUserID       *int64                  `json:"reviewer_user_id,string,omitempty"`
	ModerationReasonCode *string                 `json:"moderation_reason_code,omitempty"`
	ModerationNote       *string                 `json:"moderation_note,omitempty"`
	DeletedAt            *time.Time              `json:"deleted_at,omitempty"`
	ErasedAt             *time.Time              `json:"erased_at,omitempty"`
	BlobName             string                  `json:"blob_name"`
	URL                  string                  `json:"url,omitempty"`
	Scan                 AdminCourseFileScan     `json:"scan"`
	OpenReports          []AdminCourseFileReport `json:"open_reports,omitempty"`
	ActionHistory        []AdminModerationAction `json:"action_history,omitempty"`
	AdminSender
}

type AdminCourseFileReport struct {
	SessionID int64     `json:"session_id,string"`
	Reason    string    `json:"reason"`
	Details   *string   `json:"details,omitempty"`
	CreatedAt time.Time `json:"created_at"`
	AdminSender
}

// AdminCourseFileScan is the result of the malware scan. Only files with
// status "clean" can be approved.
type AdminCourseFileScan struct {
	Status         string                       `json:"status"`
	ScannedAt      *time.Time                   `json:"scanned_at,omitempty"`
	Findings       []AdminCourseFileScanFinding `json:"findings"`
	Error          string                       `json:"error,omitempty"`
	SHA256         *string                      `json:"sha256,omitempty"`
	DuplicateCount int                          `json:"duplicate_count"`
	// CopyCount is how many identical uploads in the same course are public or
	// waiting for review.
	CopyCount       int `json:"copy_count"`
	PublicCopyCount int `json:"public_copy_count"`
	// Preview is missing until the preview job has handled the file.
	Preview *AdminCourseFilePreview `json:"preview,omitempty"`
	// Check is missing until the file's pages have been scored. A version of 0
	// means the last attempt failed.
	Check *AdminCourseFileCheck `json:"check,omitempty"`
}

type AdminCourseFileCheck struct {
	Version      int                      `json:"version"`
	Pages        int                      `json:"pages"`
	Warnings     []AdminCourseFileWarning `json:"warnings"`
	MoreWarnings int                      `json:"more_warnings,omitempty"`
}

// AdminCourseFileWarning points the reviewer at a page. Nothing is decided automatically.
type AdminCourseFileWarning struct {
	Page     int     `json:"page,omitempty"`
	Category string  `json:"category"`
	Score    float64 `json:"score"`
}

type AdminCourseFilePreview struct {
	Status string `json:"status"`
	// Converted means a PDF copy is available from the preview endpoint.
	Converted  bool                           `json:"converted"`
	Hidden     []AdminCourseFileHiddenContent `json:"hidden"`
	MoreHidden int                            `json:"more_hidden,omitempty"`
}

type AdminCourseFileHiddenContent struct {
	Kind string `json:"kind"`
	Page int    `json:"page,omitempty"`
	Text string `json:"text,omitempty"`
}

type AdminCourseFileScanFinding struct {
	Code     string `json:"code"`
	Message  string `json:"message"`
	Severity string `json:"severity"`
}

type AdminSessionDetailResponse struct {
	Session       AdminEntitySession  `json:"session"`
	Stats         AdminEntityStats    `json:"stats"`
	Activity      AdminEntityActivity `json:"activity"`
	LoginSessions []AdminLoginSession `json:"login_sessions"`
}

type AdminUserDetailResponse struct {
	User          AdminUserAccount     `json:"user"`
	Identities    []AdminUserIdentity  `json:"identities"`
	Sessions      []AdminEntitySession `json:"sessions"`
	LoginSessions []AdminLoginSession  `json:"login_sessions"`
	Stats         AdminEntityStats     `json:"stats"`
	Activity      AdminEntityActivity  `json:"activity"`
}

type AdminIPDetailResponse struct {
	IPAddress     string               `json:"ip_address"`
	Stats         AdminEntityStats     `json:"stats"`
	Sessions      []AdminEntitySession `json:"sessions"`
	LoginSessions []AdminLoginSession  `json:"login_sessions"`
	Activity      AdminEntityActivity  `json:"activity"`
}
